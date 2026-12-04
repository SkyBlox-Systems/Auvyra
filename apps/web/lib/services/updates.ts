import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { decryptSecret, encryptSecret } from "@auvyra/config";
import type { DatabaseAdapter, User } from "@auvyra/database";
import { z } from "zod";
import { version as installedVersion } from "@/package.json";
import { buildChannel } from "../build-channel";
import { getEnv } from "../env";
import { fieldErrors, type FormResult } from "../forms";

/**
 * Updates. The station asks auvyra.org what's new, and with automatic updates on, downloads it and
 * hands it to the updater: a small container next to this one, with access to Docker, which backs up
 * the database, rebuilds, restarts, and rolls back if the new version doesn't start. This app never
 * gets access to Docker itself. The two talk through two folders in UPDATES_DIR: the station writes its
 * `request`, the zip and the release's signed description into `inbox`, and reads the updater's
 * `status` and `update.log` from `outbox`, which it can't write to. The updater installs a release
 * only if Auvyra's release key signed it.
 *
 * A station follows either every change pushed to GitHub (main), or releases only, and installs
 * either as soon as something new is found, or overnight.
 */
const SCOPE = "system";
const CONFIG_KEY = "updates.config";
const STATE_KEY = "updates.state";
/** Overnight updates start in this hour, in the station's time zone, when listeners are fewest. */
export const UPDATE_HOUR = 3;
/** The updater writes its heartbeat every 30 seconds. Older than this, it counts as not running. */
const HEARTBEAT_MS = 3 * 60 * 1000;
/** During an update it only writes between steps, and building can take a while. */
const WORKING_HEARTBEAT_MS = 30 * 60 * 1000;
const MAX_ZIP_BYTES = 200 * 1024 * 1024;
/** How often auvyra.org is asked: often when installing as soon as something is out. */
const CHECK_SOON_MS = 15 * 60 * 1000;
const CHECK_OVERNIGHT_MS = 6 * 60 * 60 * 1000;

export const currentVersion = installedVersion;

/**
 * Launch day. Private testers run a testing build that follows every change pushed to GitHub. On
 * 30 November they move to the public testing build: by hand from midnight UTC, from the Updates
 * page, and by themselves from noon UTC, if automatic updates are on.
 */
export const PUBLIC_MOVE_OPENS = new Date("2026-11-30T00:00:00Z");
export const PUBLIC_MOVE_AUTOMATIC = new Date("2026-11-30T12:00:00Z");
const MOVE_KEY = "updates.public-move";

export type PublicMove = "not-needed" | "before" | "open" | "automatic";

/** Where this station stands. "not-needed" for a public build, or once it has moved. */
export async function publicMoveStatus(db: DatabaseAdapter, now = new Date()): Promise<PublicMove> {
  if (buildChannel() === "public") return "not-needed";
  if ((await db.settings.get(SCOPE, MOVE_KEY))?.value) return "not-needed";
  if (now < PUBLIC_MOVE_OPENS) return "before";
  return now < PUBLIC_MOVE_AUTOMATIC ? "open" : "automatic";
}

export type Follow = "main" | "releases";
export type When = "soon" | "overnight";

/** Something to install: a release, or the newest commit on main. */
export interface Update {
  channel: Follow;
  /** The release's version. Empty for a commit. */
  version: string;
  /** The full commit hash, for a commit. */
  commit: string;
  /** v0.2.0, or the short commit hash. */
  tag: string;
  publishedAt: string;
  notes: string;
  /** A release's description, signed with Auvyra's release key, which the updater checks. Commits have none. */
  signed?: { manifest: string; signature: string };
}

export interface UpdateConfig {
  automatic: boolean;
  /** False when AUVYRA_AUTO_UPDATES=false on the server, which overrides the page. */
  allowedByServer: boolean;
  follow: Follow;
  when: When;
  testerEmail: string;
  hasInviteCode: boolean;
}

export interface UpdateState {
  checkedAt: string | null;
  /** What was followed at that check, so changing it checks again straight away. */
  checkedFollow: Follow | null;
  latest: Update | null;
  checkError: string | null;
  /** The last update handed to the updater. */
  requested: { label: string; at: string; by: string } | null;
}

export interface UpdaterStatus {
  running: boolean;
  state: string;
  step: string;
  version: string;
  from: string;
  message: string;
  finishedAt: string;
  heartbeat: string;
  /** The commit this station's code came from, as far as the updater knows. */
  installedCommit: string;
}

/** 1.10.0 is newer than 1.9.3: compared number by number. */
export function compareVersions(a: string, b: string): number {
  const parts = (version: string) => version.split(".").map((part) => Number.parseInt(part, 10) || 0);
  const [left, right] = [parts(a), parts(b)];
  for (let index = 0; index < 3; index += 1) {
    const difference = (left[index] ?? 0) - (right[index] ?? 0);
    if (difference !== 0) return Math.sign(difference);
  }
  return 0;
}

/** How an update is named on screen: Auvyra 0.2.0, or the change a1b2c3d. */
export const updateLabel = (update: Pick<Update, "channel" | "version" | "tag">) => (update.channel === "main" ? `the change ${update.tag}` : `Auvyra ${update.version}`);

const secretContext = "system:updates:invite-code";

interface StoredConfig {
  automatic?: boolean;
  follow?: Follow;
  when?: When;
  testerEmail?: string;
  inviteCode?: string;
}

async function storedConfig(db: DatabaseAdapter): Promise<StoredConfig> {
  return ((await db.settings.get(SCOPE, CONFIG_KEY))?.value as StoredConfig | undefined) ?? {};
}

export async function loadUpdateConfig(db: DatabaseAdapter): Promise<UpdateConfig> {
  const stored = await storedConfig(db);
  return {
    automatic: stored.automatic ?? true,
    allowedByServer: getEnv().AUVYRA_AUTO_UPDATES,
    // A public build follows signed releases only: the updater installs nothing else.
    follow: buildChannel() === "public" ? "releases" : (stored.follow ?? "releases"),
    when: stored.when ?? "soon",
    testerEmail: stored.testerEmail ?? "",
    hasInviteCode: Boolean(stored.inviteCode),
  };
}

async function testerDetails(db: DatabaseAdapter): Promise<{ email: string; code: string } | null> {
  const stored = await storedConfig(db);
  if (!stored.testerEmail) return null;
  let code = "";
  try {
    code = stored.inviteCode ? decryptSecret(stored.inviteCode, getEnv().ENCRYPTION_KEY, secretContext) : "";
  } catch {
    // ENCRYPTION_KEY changed: the code has to be entered again.
  }
  return { email: stored.testerEmail, code };
}

const configSchema = z.object({
  automatic: z.boolean(),
  follow: z.enum(["main", "releases"]).default("releases"),
  when: z.enum(["soon", "overnight"]).default("soon"),
  testerEmail: z.union([z.literal(""), z.string().trim().toLowerCase().max(254).email("Enter the email you signed up to test Auvyra with.")]),
  /** Empty keeps the saved code. */
  inviteCode: z.string().trim().max(20).default(""),
  forgetInviteCode: z.boolean().default(false),
});

export async function saveUpdateConfig({ db, user, stationId }: { db: DatabaseAdapter; user: User; stationId: string }, input: unknown): Promise<FormResult> {
  const parsed = configSchema.safeParse(input);
  if (!parsed.success) return fieldErrors(parsed.error);
  const { automatic, follow, when, testerEmail, inviteCode, forgetInviteCode } = parsed.data;
  const stored = await storedConfig(db);
  const next: StoredConfig = {
    automatic,
    follow,
    when,
    testerEmail,
    inviteCode: forgetInviteCode ? undefined : inviteCode ? encryptSecret(inviteCode, getEnv().ENCRYPTION_KEY, secretContext) : stored.inviteCode,
  };
  await db.settings.set(SCOPE, CONFIG_KEY, JSON.parse(JSON.stringify(next)) as Parameters<DatabaseAdapter["settings"]["set"]>[2]);
  if ((stored.automatic ?? true) !== automatic) {
    await db.activityLogs.record({ stationId, actorId: user.id, action: "updates.automatic", summary: automatic ? "Turned automatic updates on" : "Turned automatic updates off" });
  }
  return { ok: true, message: "Update settings saved." };
}

export async function loadUpdateState(db: DatabaseAdapter): Promise<UpdateState> {
  const saved = (await db.settings.get(SCOPE, STATE_KEY))?.value as Partial<UpdateState> | undefined;
  return {
    checkedAt: saved?.checkedAt ?? null,
    checkedFollow: saved?.checkedFollow ?? null,
    latest: saved?.latest?.channel ? saved.latest : null,
    checkError: saved?.checkError ?? null,
    requested: saved?.requested?.label ? saved.requested : null,
  };
}

async function saveUpdateState(db: DatabaseAdapter, patch: Partial<UpdateState>): Promise<UpdateState> {
  const next = { ...(await loadUpdateState(db)), ...patch };
  await db.settings.set(SCOPE, STATE_KEY, JSON.parse(JSON.stringify(next)) as Parameters<DatabaseAdapter["settings"]["set"]>[2]);
  return next;
}

const updateSchema = z.object({
  version: z.string().max(20).default(""),
  commit: z
    .string()
    .regex(/^[0-9a-f]{40}$/)
    .optional(),
  tag: z.string().max(40),
  publishedAt: z.string().max(40).default(""),
  notes: z.string().max(10_000).default(""),
  signed: z.object({ manifest: z.string().max(4000), signature: z.string().regex(/^[A-Za-z0-9+/=]{40,200}$/) }).optional(),
});

export type Fetcher = (url: string, init?: RequestInit) => Promise<Response>;

const updatesUrl = (suffix = "") => `${getEnv().AUVYRA_UPDATES_URL.replace(/\/+$/, "")}${suffix}`;

/** Asks auvyra.org what's newest, for what this station follows, and remembers the answer. */
export async function checkForUpdate(db: DatabaseAdapter, fetcher: Fetcher = fetch, now = new Date()): Promise<UpdateState> {
  const { follow } = await loadUpdateConfig(db);
  const checked = { checkedAt: now.toISOString(), checkedFollow: follow };
  try {
    const response = await fetcher(follow === "main" ? updatesUrl("?channel=main") : updatesUrl(), {
      headers: { "User-Agent": `Auvyra/${currentVersion}` },
      redirect: "error",
      signal: AbortSignal.timeout(15_000),
    });
    if (response.status === 404) return saveUpdateState(db, { ...checked, latest: null, checkError: null });
    const parsed = updateSchema.safeParse(await response.json().catch(() => null));
    const valid = parsed.success && (follow === "main" ? Boolean(parsed.data.commit) : /^\d+\.\d+\.\d+$/.test(parsed.data.version));
    if (!response.ok || !parsed.success || !valid) return saveUpdateState(db, { ...checked, checkError: `auvyra.org answered ${response.status}.` });
    const latest: Update = {
      channel: follow,
      version: parsed.data.version,
      commit: parsed.data.commit ?? "",
      tag: parsed.data.tag,
      publishedAt: parsed.data.publishedAt,
      notes: parsed.data.notes,
      ...(parsed.data.signed ? { signed: parsed.data.signed } : {}),
    };
    return saveUpdateState(db, { ...checked, latest, checkError: null });
  } catch {
    return saveUpdateState(db, { ...checked, checkError: "Couldn't reach auvyra.org." });
  }
}

/** Whether the latest found is new to this station. A commit counts as new unless the updater knows it's the one installed. */
export function updateAvailable(state: UpdateState, installedCommit = ""): Update | null {
  const latest = state.latest;
  if (!latest) return null;
  if (latest.channel === "main") {
    const installed = installedCommit.toLowerCase();
    return installed.length >= 7 && latest.commit.startsWith(installed) ? null : latest;
  }
  return compareVersions(latest.version, currentVersion) > 0 ? latest : null;
}

/** The updater's own report, from UPDATES_DIR/status. Null when there's no updater at all. */
export async function readUpdaterStatus(directory = getEnv().UPDATES_DIR, now = Date.now()): Promise<UpdaterStatus | null> {
  if (!directory) return null;
  let text: string;
  try {
    text = await readFile(path.join(directory, "outbox", "status"), "utf8");
  } catch {
    return { running: false, state: "", step: "", version: "", from: "", message: "", finishedAt: "", heartbeat: "", installedCommit: "" };
  }
  const values = Object.fromEntries(
    text
      .split(/\r?\n/)
      .map((line) => /^([A-Z_]+)=(.*)$/.exec(line))
      .filter((match): match is RegExpExecArray => match !== null)
      .map((match) => [match[1], match[2]!.slice(0, 500)]),
  ) as Record<string, string | undefined>;
  const heartbeat = values.HEARTBEAT ?? "";
  return {
    running: heartbeat !== "" && now - Date.parse(heartbeat) < (values.STATE === "working" ? WORKING_HEARTBEAT_MS : HEARTBEAT_MS),
    state: values.STATE ?? "",
    step: values.STEP ?? "",
    version: values.VERSION ?? "",
    from: values.FROM ?? "",
    message: values.MESSAGE ?? "",
    finishedAt: values.FINISHED_AT ?? "",
    heartbeat,
    installedCommit: /^[0-9a-f]{7,40}$/.test(values.INSTALLED_COMMIT ?? "") ? values.INSTALLED_COMMIT! : "",
  };
}

/** The end of the updater's log, for the Updates page. It never holds secrets: the updater only writes steps. */
export async function readUpdaterLog(directory = getEnv().UPDATES_DIR): Promise<string> {
  if (!directory) return "";
  try {
    return (await readFile(path.join(directory, "outbox", "update.log"), "utf8")).split(/\r?\n/).slice(-60).join("\n");
  } catch {
    return "";
  }
}

interface UpdateContext {
  db: DatabaseAdapter;
  stationId: string;
  /** Null for an automatic update. */
  user: User | null;
}

/**
 * Downloads the newest update and asks the updater to install it. The zip is checked against the
 * SHA-256 auvyra.org sent before the request is written, so the updater never sees half a download.
 */
export async function requestUpdate({ db, stationId, user }: UpdateContext, fetcher: Fetcher = fetch, now = new Date(), chosen?: Update): Promise<FormResult> {
  const directory = getEnv().UPDATES_DIR;
  const updater = await readUpdaterStatus(directory, now.getTime());
  if (!directory || !updater) return { ok: false, message: "This installation has no updater. Docker Compose installs have one; see the Updates docs." };
  if (!updater.running) return { ok: false, message: "The updater isn't running. Start it with: docker compose up -d updater" };
  if (updater.state === "working") return { ok: false, message: "An update is already being installed." };
  // "chosen" is the move to the public build, which may be the same version number as this testing build.
  const update = chosen ?? updateAvailable(await loadUpdateState(db), updater.installedCommit);
  if (!update) return { ok: false, message: "You're up to date." };
  // The updater installs a release only with its signature, so there's no point downloading one without it.
  if (update.channel === "releases" && !update.signed) return { ok: false, message: `${updateLabel(update)} isn't signed yet. It will be offered once it is.` };
  // Sent when the station has them. Whether they are needed is auvyra.org's call: while Auvyra is in
  // testing it asks for them, and once Auvyra is released it gives the update to any station.
  const tester = await testerDetails(db);

  let response: Response;
  try {
    response = await fetcher(updatesUrl("/download"), {
      method: "POST",
      headers: { "Content-Type": "application/json", "User-Agent": `Auvyra/${currentVersion}` },
      body: JSON.stringify({ ...(tester ? { tester } : {}), ...(update.channel === "main" ? { commit: update.commit } : { version: update.version }) }),
      redirect: "error",
      signal: AbortSignal.timeout(180_000),
    });
  } catch {
    return { ok: false, message: "Couldn't reach auvyra.org to download the update." };
  }
  if (!response.ok) {
    const message = ((await response.json().catch(() => null)) as { message?: unknown } | null)?.message;
    return { ok: false, message: typeof message === "string" && message.length <= 300 ? message : `auvyra.org refused the download (${response.status}).` };
  }
  const bytes = Buffer.from(await response.arrayBuffer());
  const expected = response.headers.get("x-auvyra-sha256") ?? "";
  const actual = createHash("sha256").update(bytes).digest("hex");
  if (bytes.byteLength > MAX_ZIP_BYTES || !/^[0-9a-f]{64}$/.test(expected) || expected !== actual) {
    return { ok: false, message: "The download didn't arrive whole. Try again." };
  }

  const name = update.channel === "main" ? update.commit.slice(0, 7) : update.version;
  const inbox = path.join(directory, "inbox");
  const incoming = path.join(inbox, "incoming");
  // Only one zip is kept: an older one waiting here is no longer wanted.
  await rm(incoming, { recursive: true, force: true });
  await mkdir(incoming, { recursive: true });
  const file = path.join(incoming, `auvyra-${name}.zip`);
  await writeFile(`${file}.part`, bytes);
  await rename(`${file}.part`, file);
  if (update.signed) {
    await writeFile(path.join(incoming, "release.json"), update.signed.manifest);
    await writeFile(path.join(incoming, "release.json.sig"), update.signed.signature);
  }
  const request = [
    `ID=${randomUUID()}`,
    `CHANNEL=${update.channel}`,
    `VERSION=${update.version}`,
    `COMMIT=${update.commit}`,
    `FROM=${currentVersion}`,
    `FILE=incoming/auvyra-${name}.zip`,
    `SHA256=${actual}`,
    `REQUESTED_AT=${now.toISOString()}`,
    "",
  ].join("\n");
  await writeFile(path.join(inbox, "request.part"), request);
  await rename(path.join(inbox, "request.part"), path.join(inbox, "request"));

  const label = updateLabel(update);
  await saveUpdateState(db, { requested: { label, at: now.toISOString(), by: user ? user.name : "automatic update" } });
  await db.activityLogs.record({
    stationId,
    actorId: user?.id ?? null,
    action: "updates.requested",
    summary: user ? `Started the update to ${label}` : `Automatic update to ${label} started`,
  });
  return { ok: true, message: `${label[0]!.toUpperCase()}${label.slice(1)} is downloaded. The updater is installing it now; the site restarts in a few minutes.` };
}

/**
 * Moves this station from the testing build to the public one: it follows releases from now on,
 * and installs the newest, even when that has the same version number as the testing build it
 * replaces. Done once; after that the station updates like any other.
 */
export async function moveToPublic(context: UpdateContext, fetcher: Fetcher = fetch, now = new Date()): Promise<FormResult> {
  const { db } = context;
  const status = await publicMoveStatus(db, now);
  if (status === "not-needed") return { ok: false, message: "This station is already on the public build." };
  if (status === "before") return { ok: false, message: "The public testing build comes out on 30 November. You can move to it from midnight UTC that day." };
  const stored = await storedConfig(db);
  if (stored.follow !== "releases") await db.settings.set(SCOPE, CONFIG_KEY, JSON.parse(JSON.stringify({ ...stored, follow: "releases" })) as Parameters<DatabaseAdapter["settings"]["set"]>[2]);
  const state = await checkForUpdate(db, fetcher, now);
  const release = state.latest?.channel === "releases" ? state.latest : null;
  if (!release) return { ok: false, message: state.checkError ?? "The public testing build isn't on auvyra.org yet. Try again in a little while." };
  if (compareVersions(release.version, currentVersion) < 0) return { ok: false, message: `The newest public build, ${release.version}, is older than this station's ${currentVersion}, so it was not installed.` };
  const result = await requestUpdate(context, fetcher, now, release);
  if (result.ok) {
    await db.settings.set(SCOPE, MOVE_KEY, { at: now.toISOString(), version: release.version, by: context.user ? context.user.name : "automatic update" });
    return { ok: true, message: `Moving to the public testing build, Auvyra ${release.version}. The updater is installing it now; the site restarts in a few minutes.` };
  }
  return result;
}

/** The hour it is at the station, from its time zone. */
function stationHour(timezone: string, now: Date): number {
  try {
    return Number(new Intl.DateTimeFormat("en-GB", { hour: "numeric", hourCycle: "h23", timeZone: timezone }).format(now));
  } catch {
    return now.getUTCHours();
  }
}

/**
 * Run by the worker every few minutes. Checks auvyra.org (every 15 minutes when installing as soon as
 * something's out, otherwise every six hours) and, with automatic updates on, installs what's new:
 * straight away, or during UPDATE_HOUR. Something the updater couldn't install isn't tried again by
 * itself; an admin can still press Update now.
 */
export async function runUpdateSchedule(db: DatabaseAdapter, fetcher: Fetcher = fetch, now = new Date()): Promise<"checked" | "requested" | "idle"> {
  const config = await loadUpdateConfig(db);
  // From noon UTC on launch day, a testing build moves itself to the public one, if it may update itself.
  if (config.automatic && config.allowedByServer && (await publicMoveStatus(db, now)) === "automatic") {
    const updater = await readUpdaterStatus(undefined, now.getTime());
    if (updater?.running && updater.state !== "working") {
      const { items } = await db.stations.list({ perPage: 1 });
      if (items[0] && (await moveToPublic({ db, stationId: items[0].id, user: null }, fetcher, now)).ok) return "requested";
    }
  }
  let state = await loadUpdateState(db);
  let checked = false;
  const every = config.when === "soon" ? CHECK_SOON_MS : CHECK_OVERNIGHT_MS;
  if (!state.checkedAt || state.checkedFollow !== config.follow || now.getTime() - Date.parse(state.checkedAt) >= every) {
    state = await checkForUpdate(db, fetcher, now);
    checked = true;
  }
  const quiet = checked ? "checked" : "idle";
  if (!config.automatic || !config.allowedByServer) return quiet;
  const { items: stations } = await db.stations.list({ perPage: 1 });
  const station = stations[0];
  if (!station || (config.when === "overnight" && stationHour(station.timezone, now) !== UPDATE_HOUR)) return quiet;
  const updater = await readUpdaterStatus(undefined, now.getTime());
  if (!updater?.running || updater.state === "working") return quiet;
  const update = updateAvailable(state, updater.installedCommit);
  if (!update) return quiet;
  const label = updateLabel(update);
  // Already handed over recently, or it failed: don't loop on it.
  if (state.requested?.label === label && now.getTime() - Date.parse(state.requested.at) < 20 * 60 * 60 * 1000) return quiet;
  const failedBefore = updater.state === "failed" || updater.state === "rolled-back";
  if (failedBefore && updater.version !== "" && (updater.version === update.version || updater.version === update.tag)) return quiet;
  const result = await requestUpdate({ db, stationId: station.id, user: null }, fetcher, now);
  return result.ok ? "requested" : quiet;
}

/**
 * A commit message as testers should read it: without trailer lines such as Co-Authored-By or
 * Signed-off-by, which are for Git, not for people.
 */
export function readableMessage(message: string): string {
  return message
    .split(/\r?\n/)
    .filter((line) => !/^\s*[A-Za-z][A-Za-z-]*-by:\s/i.test(line))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

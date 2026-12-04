import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createDatabase, type DatabaseAdapter, type Station, type User } from "@auvyra/database";
import { MongoMemoryServer } from "mongodb-memory-server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { pauseEmailQueue } from "./email";
import {
  checkForUpdate,
  compareVersions,
  currentVersion,
  loadUpdateConfig,
  loadUpdateState,
  moveToPublic,
  publicMoveStatus,
  readUpdaterStatus,
  requestUpdate,
  runUpdateSchedule,
  saveUpdateConfig,
  type Fetcher,
} from "./updates";

let server: MongoMemoryServer;
let db: DatabaseAdapter;
let station: Station;
let owner: User;
const directory = mkdtempSync(path.join(tmpdir(), "auvyra-updates-"));
const ENCRYPTION_KEY = "9a".repeat(32);

/** One minor version on from whatever this build is. */
const next = currentVersion.replace(/^(\d+)\.(\d+)\.\d+$/, (_whole, major: string, minor: string) => `${major}.${Number(minor) + 1}.0`);
const zip = Buffer.from("PK a stand-in for the release zip");
const sha = createHash("sha256").update(zip).digest("hex");
const COMMIT = "c0ffee".padEnd(40, "1");
/** Following releases, overnight, as most of these tests do. */
const releases = { follow: "releases", when: "overnight" } as const;

/** A release's signed description, as auvyra.org passes it on. The updater checks the signature; the station only hands it over. */
const SIGNED = { manifest: '{"name":"auvyra"}', signature: "A".repeat(86) + "==" };

/** auvyra.org, as the station sees it. */
function website({
  downloadStatus = 200,
  checksum = sha,
  released = false,
  releaseVersion = next,
  signed = true,
}: { downloadStatus?: number; checksum?: string; released?: boolean; releaseVersion?: string; signed?: boolean } = {}) {
  const calls: { url: string; body: unknown }[] = [];
  const fetcher: Fetcher = async (url, init) => {
    calls.push({ url, body: init?.body ? JSON.parse(String(init.body)) : null });
    if (url.endsWith("/download")) {
      // While Auvyra is in testing, auvyra.org wants a tester. Once it is released, it does not.
      if (!released && !(calls.at(-1)!.body as { tester?: unknown }).tester) return Response.json({ message: "Enter your testing email and invite code below first. Updates are for testers until Auvyra is released." }, { status: 403 });
      if (downloadStatus !== 200) return Response.json({ message: "That email and invite code don't match a tester." }, { status: downloadStatus });
      return new Response(zip, { headers: { "X-Auvyra-Sha256": checksum } });
    }
    if (url.endsWith("?channel=main")) {
      return Response.json({ channel: "main", version: "", commit: COMMIT, tag: COMMIT.slice(0, 7), publishedAt: "2026-11-07T18:00:00Z", notes: "Fix the schedule", sha256: sha });
    }
    return Response.json({ channel: "releases", version: releaseVersion, tag: `v${releaseVersion}`, publishedAt: "2026-11-07T10:00:00Z", notes: "Fixes the schedule.", sha256: sha, ...(signed ? { signed: SIGNED } : {}) });
  };
  return { fetcher, calls };
}

/** The updater's status, in the outbox the station can only read. */
const heartbeat = (state = "idle", at = new Date(), installed = "") => {
  mkdirSync(path.join(directory, "outbox"), { recursive: true });
  writeFileSync(path.join(directory, "outbox", "status"), `STATE=${state}\nSTEP=\nVERSION=\nFROM=\nMESSAGE=\nFINISHED_AT=\nINSTALLED_COMMIT=${installed}\nHEARTBEAT=${at.toISOString()}\n`);
};

const settings = (input: Record<string, unknown>) => saveUpdateConfig({ db, user: owner, stationId: station.id }, input);

beforeAll(async () => {
  server = await MongoMemoryServer.create();
  vi.stubEnv("DATABASE_PROVIDER", "mongodb");
  vi.stubEnv("DATABASE_URL", server.getUri("auvyra-updates"));
  vi.stubEnv("ENCRYPTION_KEY", ENCRYPTION_KEY);
  vi.stubEnv("SETUP_TOKEN", "a-setup-token-of-a-sensible-length");
  vi.stubEnv("AUVYRA_UPDATES_URL", "https://updates.example.com/api/updates");
  vi.stubEnv("UPDATES_DIR", directory);
  pauseEmailQueue(true);
  db = await createDatabase({ provider: "mongodb", url: server.getUri("auvyra-updates") });
  await db.connect();
  await db.initialize();
  station = await db.stations.create({ name: "Test FM", slug: "test-fm", timezone: "Europe/London" });
  owner = await db.users.create({ email: "owner@example.com", name: "Olu", passwordHash: "x", role: "owner" });
});

afterAll(async () => {
  vi.unstubAllEnvs();
  pauseEmailQueue(false);
  await db.disconnect();
  await server.stop();
  rmSync(directory, { recursive: true, force: true });
});

beforeEach(async () => {
  for (const name of ["outbox", "inbox"]) rmSync(path.join(directory, name), { recursive: true, force: true });
  await db.settings.delete("system", "updates.state");
  await db.settings.delete("system", "updates.config");
  await db.settings.delete("system", "updates.public-move");
});

describe("versions", () => {
  it("compare number by number", () => {
    expect(compareVersions("1.10.0", "1.9.3")).toBe(1);
    expect(compareVersions("0.1.0", "0.1.0")).toBe(0);
    expect(compareVersions("0.1.0", "0.2.0")).toBe(-1);
  });
});

describe("checking", () => {
  it("remembers the newest release, and says when auvyra.org can't be reached", async () => {
    await settings({ automatic: true, ...releases, testerEmail: "" });
    const { fetcher, calls } = website();
    const state = await checkForUpdate(db, fetcher);
    expect(calls[0]?.url).toBe("https://updates.example.com/api/updates");
    expect(state.latest).toMatchObject({ channel: "releases", version: next, notes: "Fixes the schedule." });
    expect(state.checkError).toBeNull();
    const down = await checkForUpdate(db, async () => {
      throw new Error("offline");
    });
    expect(down).toMatchObject({ checkError: "Couldn't reach auvyra.org.", latest: { version: next } });
  });
});

describe("the updater's status", () => {
  it("is missing without an updates folder, and stale without a recent heartbeat", async () => {
    expect(await readUpdaterStatus("")).toBeNull();
    expect(await readUpdaterStatus(directory)).toMatchObject({ running: false });
    heartbeat("idle", new Date(), COMMIT);
    expect(await readUpdaterStatus(directory)).toMatchObject({ running: true, state: "idle", installedCommit: COMMIT });
    heartbeat("idle", new Date(Date.now() - 10 * 60 * 1000));
    expect(await readUpdaterStatus(directory)).toMatchObject({ running: false });
    // While installing, it only writes between steps.
    heartbeat("working", new Date(Date.now() - 10 * 60 * 1000));
    expect(await readUpdaterStatus(directory)).toMatchObject({ running: true, state: "working" });
  });
});

describe("installing a release", () => {
  const context = () => ({ db, stationId: station.id, user: owner });

  it("needs a running updater, something new and tester details", async () => {
    await settings({ automatic: true, ...releases, testerEmail: "" });
    const { fetcher } = website();
    expect(await requestUpdate(context(), fetcher)).toMatchObject({ ok: false, message: expect.stringContaining("isn't running") });
    heartbeat();
    expect(await requestUpdate(context(), fetcher)).toMatchObject({ ok: false, message: "You're up to date." });
    await checkForUpdate(db, fetcher);
    expect(await requestUpdate(context(), fetcher)).toMatchObject({ ok: false, message: expect.stringContaining("testing email") });
  });

  it("needs no tester details once Auvyra is released", async () => {
    heartbeat();
    await settings({ automatic: true, ...releases, testerEmail: "", forgetInviteCode: true });
    const { fetcher, calls } = website({ released: true });
    await checkForUpdate(db, fetcher);
    expect(await requestUpdate(context(), fetcher)).toMatchObject({ ok: true });
    expect(calls.at(-1)).toEqual({ url: "https://updates.example.com/api/updates/download", body: { version: next } });
    expect(readFileSync(path.join(directory, "inbox", "incoming", `auvyra-${next}.zip`))).toEqual(zip);
  });

  it("downloads it, checks it, and hands it to the updater", async () => {
    heartbeat();
    const { fetcher, calls } = website();
    await settings({ automatic: true, ...releases, testerEmail: "Olu@Example.com", inviteCode: "ABCD-2345" });
    await checkForUpdate(db, fetcher);
    expect(JSON.stringify((await db.settings.get("system", "updates.config"))?.value)).not.toContain("ABCD-2345");
    expect(await loadUpdateConfig(db)).toEqual({ automatic: true, allowedByServer: true, ...releases, testerEmail: "olu@example.com", hasInviteCode: true });

    expect(await requestUpdate(context(), fetcher)).toMatchObject({ ok: true });
    expect(calls.at(-1)).toEqual({ url: "https://updates.example.com/api/updates/download", body: { tester: { email: "olu@example.com", code: "ABCD-2345" }, version: next } });
    expect(readFileSync(path.join(directory, "inbox", "incoming", `auvyra-${next}.zip`))).toEqual(zip);
    const request = readFileSync(path.join(directory, "inbox", "request"), "utf8");
    expect(request).toContain("CHANNEL=releases\n");
    expect(request).toContain(`VERSION=${next}\n`);
    expect(request).toContain(`FILE=incoming/auvyra-${next}.zip\n`);
    expect(request).toContain(`SHA256=${sha}\n`);
    // The signed description goes with it, for the updater to check.
    expect(readFileSync(path.join(directory, "inbox", "incoming", "release.json"), "utf8")).toBe(SIGNED.manifest);
    expect(readFileSync(path.join(directory, "inbox", "incoming", "release.json.sig"), "utf8")).toBe(SIGNED.signature);
    expect((await loadUpdateState(db)).requested).toMatchObject({ label: `Auvyra ${next}`, by: "Olu" });
  });

  it("doesn't download a release that isn't signed yet", async () => {
    heartbeat();
    await settings({ automatic: true, ...releases, testerEmail: "" });
    const { fetcher, calls } = website({ released: true, signed: false });
    await checkForUpdate(db, fetcher);
    expect(await requestUpdate(context(), fetcher)).toMatchObject({ ok: false, message: expect.stringContaining("isn't signed yet") });
    expect(calls.some((call) => call.url.endsWith("/download"))).toBe(false);
    expect(existsSync(path.join(directory, "inbox", "request"))).toBe(false);
  });

  it("refuses a download that didn't arrive whole, or wasn't allowed", async () => {
    heartbeat();
    await settings({ automatic: true, ...releases, testerEmail: "olu@example.com", inviteCode: "WRNG-CODE" });
    await checkForUpdate(db, website().fetcher);
    expect(await requestUpdate(context(), website({ checksum: "0".repeat(64) }).fetcher)).toMatchObject({ ok: false, message: "The download didn't arrive whole. Try again." });
    expect(await requestUpdate(context(), website({ downloadStatus: 403 }).fetcher)).toMatchObject({ ok: false, message: "That email and invite code don't match a tester." });
    expect(existsSync(path.join(directory, "inbox", "request"))).toBe(false);
  });
});

describe("installing overnight", () => {
  // 03:30 in London in November is 03:30 UTC.
  const night = new Date("2026-11-10T03:30:00Z");
  const afternoon = new Date("2026-11-10T15:30:00Z");

  it("waits for the night, asks once, and does nothing when turned off", async () => {
    heartbeat("idle", night);
    await settings({ automatic: true, ...releases, testerEmail: "olu@example.com", inviteCode: "ABCD-2345" });
    const { fetcher } = website();
    expect(await runUpdateSchedule(db, fetcher, afternoon)).toBe("checked");
    expect(existsSync(path.join(directory, "inbox", "request"))).toBe(false);
    expect(await runUpdateSchedule(db, fetcher, night)).toBe("requested");
    expect(existsSync(path.join(directory, "inbox", "request"))).toBe(true);

    // The updater takes the request; the same night it isn't asked again.
    rmSync(path.join(directory, "inbox", "request"));
    expect(await runUpdateSchedule(db, fetcher, new Date(night.getTime() + 10 * 60 * 1000))).toBe("idle");

    await db.settings.delete("system", "updates.state");
    await settings({ automatic: false, ...releases, testerEmail: "olu@example.com" });
    expect(await runUpdateSchedule(db, fetcher, night)).toBe("checked");
    expect(existsSync(path.join(directory, "inbox", "request"))).toBe(false);
  });
});

describe("following every change on main", () => {
  const afternoon = new Date("2026-11-10T15:30:00Z");

  it("is for development copies, checks every 15 minutes, and installs a new commit straight away", async () => {
    // Signed releases are the default: commits on main can't be signed.
    await settings({ automatic: true, testerEmail: "olu@example.com", inviteCode: "ABCD-2345" });
    expect(await loadUpdateConfig(db)).toMatchObject({ follow: "releases", when: "soon" });
    await settings({ automatic: true, follow: "main", when: "soon", testerEmail: "olu@example.com", inviteCode: "ABCD-2345" });
    expect(await loadUpdateConfig(db)).toMatchObject({ follow: "main", when: "soon" });
    heartbeat("idle", afternoon);
    const { fetcher, calls } = website();
    expect(await runUpdateSchedule(db, fetcher, afternoon)).toBe("requested");
    expect(calls[0]?.url).toBe("https://updates.example.com/api/updates?channel=main");
    expect(calls.at(-1)?.body).toEqual({ tester: { email: "olu@example.com", code: "ABCD-2345" }, commit: COMMIT });
    const request = readFileSync(path.join(directory, "inbox", "request"), "utf8");
    expect(request).toContain("CHANNEL=main\n");
    expect(request).toContain(`COMMIT=${COMMIT}\n`);
    expect(request).toContain(`FILE=incoming/auvyra-${COMMIT.slice(0, 7)}.zip\n`);

    // Once the updater says that commit is installed, there's nothing to do until the next push.
    rmSync(path.join(directory, "inbox", "request"));
    await db.settings.delete("system", "updates.state");
    heartbeat("done", afternoon, COMMIT);
    expect(await runUpdateSchedule(db, fetcher, afternoon)).toBe("checked");
    expect(existsSync(path.join(directory, "inbox", "request"))).toBe(false);
    // Ten minutes on, it hasn't asked again; sixteen minutes on, it has.
    const before = calls.length;
    await runUpdateSchedule(db, fetcher, new Date(afternoon.getTime() + 10 * 60 * 1000));
    expect(calls.length).toBe(before);
    expect(await runUpdateSchedule(db, fetcher, new Date(afternoon.getTime() + 16 * 60 * 1000))).toBe("checked");
  });

  it("is turned off for the whole server by AUVYRA_AUTO_UPDATES=false, though Update now still works", async () => {
    vi.stubEnv("AUVYRA_AUTO_UPDATES", "false");
    vi.resetModules();
    const fresh = await import("./updates");
    try {
      await fresh.saveUpdateConfig({ db, user: owner, stationId: station.id }, { automatic: true, testerEmail: "olu@example.com", inviteCode: "ABCD-2345" });
      expect(await fresh.loadUpdateConfig(db)).toMatchObject({ automatic: true, allowedByServer: false });
      heartbeat();
      expect(await fresh.runUpdateSchedule(db, website().fetcher)).toBe("checked");
      expect(existsSync(path.join(directory, "inbox", "request"))).toBe(false);
      expect(await fresh.requestUpdate({ db, stationId: station.id, user: owner }, website().fetcher)).toMatchObject({ ok: true });
    } finally {
      vi.stubEnv("AUVYRA_AUTO_UPDATES", "true");
    }
  });
});

describe("moving a private testing station to the public build", () => {
  const before = new Date("2026-11-29T23:59:00Z");
  const morning = new Date("2026-11-30T06:00:00Z");
  const noon = new Date("2026-11-30T12:00:00Z");
  const context = () => ({ db, stationId: station.id, user: owner });
  // Launch day's release has the same version number as the testing build it replaces.
  const launch = () => website({ released: true, releaseVersion: currentVersion });
  const request = () => readFileSync(path.join(directory, "inbox", "request"), "utf8");

  it("opens at midnight UTC on 30 November, and moves by itself from noon", async () => {
    expect(await publicMoveStatus(db, before)).toBe("before");
    expect(await publicMoveStatus(db, morning)).toBe("open");
    expect(await publicMoveStatus(db, new Date("2026-11-30T11:59:59Z"))).toBe("open");
    expect(await publicMoveStatus(db, noon)).toBe("automatic");
  });

  it("can't be done early, then installs the release by hand, even at the same version, and only once", async () => {
    heartbeat("idle", morning);
    await settings({ automatic: false, follow: "main", when: "soon", testerEmail: "" });
    expect(await moveToPublic(context(), launch().fetcher, before)).toMatchObject({ ok: false, message: expect.stringContaining("from midnight UTC") });
    expect(existsSync(path.join(directory, "inbox", "request"))).toBe(false);

    expect(await moveToPublic(context(), launch().fetcher, morning)).toMatchObject({ ok: true, message: expect.stringContaining(`Auvyra ${currentVersion}`) });
    expect(request()).toContain("CHANNEL=releases");
    expect(request()).toContain(`VERSION=${currentVersion}`);
    expect(await loadUpdateConfig(db)).toMatchObject({ follow: "releases" });
    expect(await publicMoveStatus(db, morning)).toBe("not-needed");
    expect(await moveToPublic(context(), launch().fetcher, morning)).toMatchObject({ ok: false, message: expect.stringContaining("already") });
  });

  it("waits for the release if it isn't out, and never goes back to an older version", async () => {
    heartbeat("idle", morning);
    await settings({ automatic: false, follow: "main", when: "soon", testerEmail: "" });
    const nothing: Fetcher = async () => Response.json({ error: "none" }, { status: 404 });
    expect(await moveToPublic(context(), nothing, morning)).toMatchObject({ ok: false, message: expect.stringContaining("isn't on auvyra.org yet") });
    expect(await publicMoveStatus(db, morning)).toBe("open");
    expect(await moveToPublic(context(), website({ released: true, releaseVersion: "0.0.1" }).fetcher, morning)).toMatchObject({ ok: false, message: expect.stringContaining("older") });
    expect(existsSync(path.join(directory, "inbox", "request"))).toBe(false);
  });

  it("moves by itself from noon when automatic updates are on, and leaves a station alone when they're off", async () => {
    heartbeat("idle", morning);
    await settings({ automatic: true, follow: "main", when: "soon", testerEmail: "" });
    // In the morning the station carries on as before: nothing is moved without someone pressing the button.
    await runUpdateSchedule(db, launch().fetcher, morning);
    expect(await publicMoveStatus(db, morning)).toBe("open");

    rmSync(path.join(directory, "inbox", "request"), { force: true });
    await db.settings.delete("system", "updates.state");
    heartbeat("idle", noon);
    expect(await runUpdateSchedule(db, launch().fetcher, noon)).toBe("requested");
    expect(request()).toContain("CHANNEL=releases");
    expect(await publicMoveStatus(db, noon)).toBe("not-needed");

    await db.settings.delete("system", "updates.public-move");
    rmSync(path.join(directory, "inbox", "request"), { force: true });
    await settings({ automatic: false, follow: "main", when: "soon", testerEmail: "" });
    heartbeat("idle", noon);
    await runUpdateSchedule(db, launch().fetcher, noon);
    expect(existsSync(path.join(directory, "inbox", "request"))).toBe(false);
    expect(await loadUpdateConfig(db)).toMatchObject({ follow: "main" });
  });
});

import { randomBytes } from "node:crypto";
import { decryptSecret, encryptSecret } from "@auvyra/config";
import type { DatabaseAdapter, Station, User } from "@auvyra/database";
import { z } from "zod";
import { AzuraCastError } from "@auvyra/azuracast";
import { can } from "../auth/permissions";
import { connectStation, errorMessage } from "../azuracast";
import { getEnv } from "../env";
import { fieldErrors, type FormResult } from "../forms";
import { deskOptionsSchema } from "../live/options";

import { clearLiveHosts, STREAMERS_KEY } from "./live-host";

const CONFIG_KEY = "live.config";

const hostname = z.union([z.literal(""), z.string().trim().max(253).regex(/^[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?$/, "Enter an address such as radio.example.com, without http://")]);

export const liveConfigSchema = z.object({
  enabled: z.boolean().default(false),
  /** Where DJs connect. Empty means the same address as AzuraCast. */
  host: hostname.default(""),
  port: z.number().int().min(1).max(65535).default(8005),
  mount: z.string().trim().max(100).regex(/^\/[A-Za-z0-9._\-/]*$/, "Start with a slash, such as /").default("/"),
  /** Presenters may see their DJ account's details, to use BUTT, Mixxx or another program. */
  otherSoftware: z.boolean().default(true),
  desk: deskOptionsSchema.prefault({}),
});

export type LiveConfig = z.infer<typeof liveConfigSchema>;

const streamerSchema = z.object({
  streamerId: z.number().int(),
  username: z.string(),
  secret: z.string(),
  name: z.string().default(""),
  /** The AzuraCast station the account is on. Missing on accounts made before stations could be switched. */
  azuraStationId: z.number().int().optional(),
});
type SavedStreamer = z.infer<typeof streamerSchema>;

/** What the desktop app needs to broadcast as one presenter. It is fetched each time and never shown. */
export interface LiveConnection {
  host: string;
  port: number;
  mount: string;
  username: string;
  password: string;
  name: string;
}

const secretContext = (stationId: string, userId: string) => `live:${stationId}:${userId}`;

export async function loadLiveConfig(db: DatabaseAdapter, stationId: string): Promise<LiveConfig> {
  const saved = await db.settings.get(stationId, CONFIG_KEY);
  const parsed = liveConfigSchema.safeParse(saved?.value ?? {});
  return parsed.success ? parsed.data : liveConfigSchema.parse({});
}

async function loadStreamers(db: DatabaseAdapter, stationId: string): Promise<Record<string, SavedStreamer>> {
  const saved = await db.settings.get(stationId, STREAMERS_KEY);
  const parsed = z.record(z.string(), streamerSchema).safeParse(saved?.value ?? {});
  return parsed.success ? parsed.data : {};
}

export type LiveDetected = { state: "ok"; enabled: boolean; port: number | null; mount: string | null } | { state: "unknown" } | { state: "error"; message: string };

/** Asks AzuraCast whether DJs may connect, and where. "unknown" when the API key may not read it. */
export async function detectLive(stationId: string): Promise<LiveDetected> {
  try {
    const connection = await connectStation(stationId);
    if (!connection?.hasApiKey) return { state: "unknown" };
    const setup = await connection.client.getLiveSetup(connection.config.stationId);
    if (!setup) return { state: "unknown" };
    return { state: "ok", enabled: setup.enable_streamers, port: setup.backend_config?.dj_port ?? null, mount: setup.backend_config?.dj_mount_point ?? null };
  } catch (error) {
    return { state: "error", message: errorMessage(error) };
  }
}

interface Context {
  db: DatabaseAdapter;
  user: User;
  station: Station;
}

export async function saveLiveConfig({ db, user, station }: Context, input: unknown): Promise<FormResult> {
  if (!can(user.role, "integrations.manage")) return { ok: false, message: "You do not have permission to change integrations." };
  const parsed = liveConfigSchema.safeParse(input);
  if (!parsed.success) return fieldErrors(parsed.error);
  await db.settings.set(station.id, CONFIG_KEY, parsed.data);
  await db.activityLogs.record({
    stationId: station.id,
    actorId: user.id,
    action: "live.settings_updated",
    summary: `${user.name} switched broadcasting from the Auvyra Live app ${parsed.data.enabled ? "on" : "off"}`,
  });
  return { ok: true, message: parsed.data.enabled ? "Presenters can now go live from the app." : "Going live from the app is switched off." };
}

/** What to tell a presenter when AzuraCast has live DJs switched off for the station. */
const djsOff = (stationName: string) =>
  `Live DJs are switched off for ${stationName} in AzuraCast. An owner can switch them on in AzuraCast: open the station, Edit Profile, then Streamers/DJs, and tick "Allow Streamers / DJs". Then try again.`;

/** AzuraCast answers this way when it is asked about DJ accounts on a station that has live DJs off. */
const isDjsOff = (error: unknown) => error instanceof AzuraCastError && /StationUnsupported|does not currently support/i.test(error.detail ?? "");

export type LiveResult = { ok: true; connection: LiveConnection } | { ok: false; message: string };

const slug = (name: string) =>
  name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 24) || "presenter";

/**
 * The presenter's own DJ account on AzuraCast, made the first time they go live. Its password is
 * random, kept encrypted, and only ever handed to the app of the person it belongs to.
 */
export async function liveConnection({ db, user, station }: Context): Promise<LiveResult> {
  if (!can(user.role, "onair.view")) return { ok: false, message: "Your role cannot broadcast. Ask an owner to make you a presenter." };
  const config = await loadLiveConfig(db, station.id);
  if (!config.enabled) return { ok: false, message: "Going live from the app is switched off. An owner can switch it on under Integrations." };
  const connection = await connectStation(station.id);
  if (!connection) return { ok: false, message: "AzuraCast is not connected yet." };
  if (!connection.hasApiKey) return { ok: false, message: "AzuraCast needs an API key under Integrations before anyone can go live from the app." };

  const host = config.host || new URL(connection.config.baseUrl).hostname;
  const place = { host, port: config.port, mount: config.mount };
  const streamers = await loadStreamers(db, station.id);
  const key = getEnv().ENCRYPTION_KEY;
  const azuraStation = connection.config.stationId;
  try {
    // Checked first, so the reason is plain. A key that can't read the setting just carries on.
    const setup = await connection.client.getLiveSetup(azuraStation).catch(() => null);
    if (setup && !setup.enable_streamers) return { ok: false, message: djsOff(connection.config.stationName) };

    let saved = streamers[user.id];
    // The owner has switched to another AzuraCast station since this account was made: the old one
    // is removed from the station it was on, and a new one is made below.
    if (saved && saved.azuraStationId !== undefined && saved.azuraStationId !== azuraStation) {
      await connection.client.deleteStreamer(saved.azuraStationId, saved.streamerId).catch(() => undefined);
      saved = undefined;
    }
    if (saved) {
      const existing = await connection.client.listStreamers(connection.config.stationId);
      const account = existing.find((streamer) => streamer.id === saved.streamerId && streamer.streamer_username === saved.username);
      if (account?.is_active) {
        try {
          return { ok: true, connection: { ...place, username: saved.username, password: decryptSecret(saved.secret, key, secretContext(station.id, user.id)), name: saved.name } };
        } catch {
          // ENCRYPTION_KEY changed: the old account can no longer be used, so it is replaced below.
        }
      }
      if (account && !account.is_active) return { ok: false, message: "Your DJ account has been switched off in AzuraCast. Ask an owner to switch it back on." };
      if (account) await connection.client.deleteStreamer(connection.config.stationId, account.id).catch(() => undefined);
    }

    const username = `auvyra-${slug(user.name)}-${randomBytes(3).toString("hex")}`;
    const password = randomBytes(24).toString("base64url");
    const created = await connection.client.createStreamer(connection.config.stationId, {
      username,
      password,
      displayName: user.name,
      comments: "Made by Auvyra for the Auvyra Live app. Remove it from Auvyra's Integrations page, not here.",
    });
    await db.settings.set(station.id, STREAMERS_KEY, {
      ...streamers,
      [user.id]: { streamerId: created.id, username, secret: encryptSecret(password, key, secretContext(station.id, user.id)), name: user.name, azuraStationId: azuraStation },
    });
    clearLiveHosts();
    await db.activityLogs.record({ stationId: station.id, actorId: user.id, action: "live.account_made", summary: `${user.name} was given a DJ account for the Auvyra Live app` });
    return { ok: true, connection: { ...place, username, password, name: user.name } };
  } catch (error) {
    if (isDjsOff(error)) return { ok: false, message: djsOff(connection.config.stationName) };
    return { ok: false, message: `AzuraCast would not set up your DJ account: ${errorMessage(error)}` };
  }
}

/**
 * A new DJ password for this presenter: the old account is removed and another made. For someone who
 * typed their details into another program on a computer they no longer trust.
 */
export async function resetLiveConnection(context: Context): Promise<LiveResult> {
  if (!can(context.user.role, "onair.view")) return { ok: false, message: "Your role cannot broadcast." };
  try {
    await revokeLiveAccount(context.db, context.station.id, context.user.id);
  } catch (error) {
    return { ok: false, message: `AzuraCast would not remove your old DJ account: ${errorMessage(error)}` };
  }
  return liveConnection(context);
}

export interface LiveAccount {
  userId: string;
  name: string;
  username: string;
}

/** Everyone the app has made a DJ account for, without their passwords. */
export async function listLiveAccounts(db: DatabaseAdapter, stationId: string): Promise<LiveAccount[]> {
  return Object.entries(await loadStreamers(db, stationId)).map(([userId, saved]) => ({ userId, name: saved.name, username: saved.username }));
}

/** Takes one person's DJ account away, in AzuraCast too. Used when they leave, lose the role, or an owner asks. */
export async function revokeLiveAccount(db: DatabaseAdapter, stationId: string, userId: string): Promise<boolean> {
  const streamers = await loadStreamers(db, stationId);
  const saved = streamers[userId];
  if (!saved) return false;
  const connection = await connectStation(stationId).catch(() => null);
  // Removed from AzuraCast first: if that fails the record stays, so it can be tried again.
  if (connection?.hasApiKey) {
    try {
      // From the station the account is on, which may not be the one connected now.
      await connection.client.deleteStreamer(saved.azuraStationId ?? connection.config.stationId, saved.streamerId);
    } catch (error) {
      if (!(error instanceof Error) || !/could not find/i.test(error.message)) throw error;
    }
  }
  const rest = { ...streamers };
  delete rest[userId];
  await db.settings.set(stationId, STREAMERS_KEY, rest);
  clearLiveHosts();
  return true;
}

export async function removeLiveAccount({ db, user, station }: Context, userId: string): Promise<FormResult> {
  if (!can(user.role, "integrations.manage")) return { ok: false, message: "You do not have permission to change integrations." };
  try {
    if (!(await revokeLiveAccount(db, station.id, userId))) return { ok: false, message: "That account no longer exists." };
  } catch (error) {
    return { ok: false, message: `AzuraCast would not remove it: ${errorMessage(error)}` };
  }
  await db.activityLogs.record({ stationId: station.id, actorId: user.id, action: "live.account_removed", summary: `${user.name} removed a DJ account made for the Auvyra Live app` });
  return { ok: true, message: "DJ account removed." };
}

/** Called when someone can no longer broadcast. Every station they had an account on forgets it. */
export async function revokeLiveEverywhere(db: DatabaseAdapter, userId: string): Promise<void> {
  const { items } = await db.stations.list({ perPage: 100 });
  for (const station of items) await revokeLiveAccount(db, station.id, userId).catch(() => undefined);
}

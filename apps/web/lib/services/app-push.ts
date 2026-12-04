import { createHash } from "node:crypto";
import { isConflictError, type DatabaseAdapter, type StationRecord } from "@auvyra/database";
import { z } from "zod";

/**
 * Notifications in the Auvyra app: a show the listener follows starting, and a DJ going live.
 *
 * Each phone sends its Expo push token and what it follows. It's kept as an `app_device` record,
 * keyed by the token's digest, and never leaves in a station export. Notifications go out through
 * Expo's push service, which hands them to Apple and Google. A phone that has removed the app is
 * forgotten the first time Expo says so.
 */

const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";
/** Expo takes at most 100 notifications in one request. */
const BATCH = 100;
const TOKEN = /^Expo(nent)?PushToken\[[A-Za-z0-9_-]{8,200}\]$/;

export const appDeviceInputSchema = z.object({
  token: z.string().regex(TOKEN, "That isn't an Expo push token."),
  /** Off removes the phone. */
  enabled: z.boolean().default(true),
  /** A DJ going live on the station. */
  live: z.boolean().default(false),
  /** Every show as it starts. */
  allShows: z.boolean().default(false),
  /** The IDs of shows to hear about. */
  shows: z.array(z.string().trim().min(1).max(64)).max(100).default([]),
});

const deviceDataSchema = z.object({
  token: z.string(),
  live: z.boolean(),
  allShows: z.boolean(),
  shows: z.array(z.string()),
});
export type AppDevice = z.infer<typeof deviceDataSchema>;

const keyFor = (token: string) => createHash("sha256").update(token).digest("hex");

/** Saves what a phone wants, or forgets the phone. */
export async function saveAppDevice(db: DatabaseAdapter, stationId: string, input: unknown): Promise<{ ok: boolean; message?: string }> {
  const parsed = appDeviceInputSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Those settings weren't understood." };
  const { token, enabled, live, allShows, shows } = parsed.data;
  const uniqueKey = keyFor(token);
  const existing = await db.records.findByUniqueKey(stationId, "app_device", uniqueKey);
  const wantsNothing = !live && !allShows && shows.length === 0;
  if (!enabled || wantsNothing) {
    if (existing) await db.records.delete(existing.id);
    return { ok: true };
  }
  const data: AppDevice = { token, live, allShows, shows: [...new Set(shows)] };
  if (existing) {
    await db.records.update(existing.id, { data });
    return { ok: true };
  }
  try {
    await db.records.create({ stationId, kind: "app_device", uniqueKey, status: "active", data });
  } catch (error) {
    // Two saves at once from the same phone: the other one won, and it said the same.
    if (!isConflictError(error)) throw error;
  }
  return { ok: true };
}

function toDevice(record: StationRecord): (AppDevice & { id: string }) | null {
  const parsed = deviceDataSchema.safeParse(record.data);
  return parsed.success ? { ...parsed.data, id: record.id } : null;
}

/** Every phone that wants this, a page at a time. */
export async function appDevicesFor(db: DatabaseAdapter, stationId: string, wants: (device: AppDevice) => boolean): Promise<(AppDevice & { id: string })[]> {
  const found: (AppDevice & { id: string })[] = [];
  for (let page = 1, totalPages = 1; page <= totalPages; page += 1) {
    const result = await db.records.list({ stationId, kind: "app_device" }, { page, perPage: 100 });
    totalPages = result.totalPages;
    for (const record of result.items) {
      const device = toDevice(record);
      if (device && wants(device)) found.push(device);
    }
  }
  return found;
}

export async function hasAppDevices(db: DatabaseAdapter, stationId: string): Promise<boolean> {
  return (await db.records.count({ stationId, kind: "app_device" })) > 0;
}

export interface AppNotification {
  title: string;
  body: string;
  /** Read by the app when the notification is tapped. */
  data: Record<string, string>;
}

export type PushFetch = (url: string, init: RequestInit) => Promise<Response>;

/**
 * Sends one notification to each phone, and forgets phones Expo says have removed the app.
 * Never throws: a notification that can't go out mustn't stop the rest of the minute's work.
 */
export async function notifyAppDevices(
  db: DatabaseAdapter,
  devices: (AppDevice & { id: string })[],
  notification: AppNotification,
  fetcher: PushFetch = fetch,
): Promise<{ sent: number; forgotten: number }> {
  let sent = 0;
  let forgotten = 0;
  for (let start = 0; start < devices.length; start += BATCH) {
    const batch = devices.slice(start, start + BATCH);
    try {
      const response = await fetcher(EXPO_PUSH_URL, {
        method: "POST",
        headers: { Accept: "application/json", "Content-Type": "application/json" },
        body: JSON.stringify(batch.map((device) => ({ to: device.token, title: notification.title, body: notification.body, data: notification.data, sound: "default", channelId: "on-air" }))),
        signal: AbortSignal.timeout(15_000),
      });
      if (!response.ok) continue;
      const tickets = ((await response.json()) as { data?: { status?: string; details?: { error?: string } }[] }).data ?? [];
      for (const [index, ticket] of tickets.entries()) {
        if (ticket?.status === "ok") sent += 1;
        else if (ticket?.details?.error === "DeviceNotRegistered" && batch[index]) {
          await db.records.delete(batch[index].id).catch(() => false);
          forgotten += 1;
        }
      }
    } catch {
      // Expo couldn't be reached. These phones miss this one; the next will try again.
    }
  }
  return { sent, forgotten };
}

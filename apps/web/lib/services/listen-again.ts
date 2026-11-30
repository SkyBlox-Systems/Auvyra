import { AzuraCastError, type Broadcast } from "@auvyra/azuracast";
import { expandShows, type DatabaseAdapter, type Show, type ShowOccurrence, type User } from "@auvyra/database";
import { z } from "zod";
import { connectStation, errorMessage } from "../azuracast";
import { can } from "../auth/permissions";
import type { FormResult } from "../forms";
import { createTtlCache } from "../ttl-cache";
import { findLiveHost, type LiveHost } from "./live-host";

/**
 * Listen again: recordings of live shows, for listeners to catch up on. They come from AzuraCast,
 * which records each live broadcast when "Record Live Broadcasts" is on in the station's profile.
 * Auvyra names each one after the show that was on at the time (or the DJ), lets staff hide any
 * they don't want public, and passes the audio through, so AzuraCast's key is never shown.
 */

const SETTINGS_KEY = "listenAgain";
const settingsSchema = z.object({ hidden: z.array(z.number().int()).max(5000).default([]) });

export interface Recording {
  id: number;
  streamerId: number;
  startedAt: string;
  endedAt: string;
  seconds: number;
  bytes: number;
  /** The show that was on, or "Live with" the DJ when no show was scheduled. */
  title: string;
  show: { id: string; slug: string; name: string } | null;
  host: { name: string; slug: string | null } | null;
  /** The file's type, from its name, for players that need to know it before asking. */
  mimeType: string;
  hidden: boolean;
}

export type RecordingsResult =
  | { state: "ok"; recordings: Recording[] }
  | { state: "not_configured" }
  /** The key can't read broadcasts: it needs permission to manage streamers. */
  | { state: "no_access"; message: string }
  | { state: "error"; message: string };

const typeOf = (path: string) => {
  const extension = path.toLowerCase().split(".").pop() ?? "";
  return { mp3: "audio/mpeg", aac: "audio/aac", m4a: "audio/mp4", ogg: "audio/ogg", oga: "audio/ogg", opus: "audio/ogg", flac: "audio/flac" }[extension] ?? "audio/mpeg";
};

/**
 * Turns AzuraCast's broadcasts into recordings. A broadcast still on air, or with no recording,
 * is left out. Each is named after the show it overlaps most, kept apart from the database so it
 * can be tested on its own.
 */
export function toRecordings(
  broadcasts: Broadcast[],
  context: { shows: Pick<Show, "id" | "slug" | "name">[]; occurrences: ShowOccurrence[]; hosts: Map<string, LiveHost | null>; hidden: Set<number> },
): Recording[] {
  return broadcasts.flatMap((broadcast) => {
    if (!broadcast.recording || !broadcast.timestampEnd || !broadcast.streamer) return [];
    const start = new Date(broadcast.timestampStart);
    const end = new Date(broadcast.timestampEnd);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) return [];
    let best: { occurrence: ShowOccurrence; overlap: number } | null = null;
    for (const occurrence of context.occurrences) {
      const overlap = Math.min(end.getTime(), occurrence.endsAt.getTime()) - Math.max(start.getTime(), occurrence.startsAt.getTime());
      if (overlap > 0 && (!best || overlap > best.overlap)) best = { occurrence, overlap };
    }
    const show = best ? context.shows.find((candidate) => candidate.id === best.occurrence.showId) : undefined;
    const djName = broadcast.streamer.display_name || broadcast.streamer.streamer_username;
    const host = context.hosts.get(djName) ?? null;
    const hostName = host?.name ?? djName;
    return [
      {
        id: broadcast.id,
        streamerId: broadcast.streamer.id,
        startedAt: start.toISOString(),
        endedAt: end.toISOString(),
        seconds: Math.round((end.getTime() - start.getTime()) / 1000),
        bytes: broadcast.recording.size,
        title: show?.name ?? `Live with ${hostName}`,
        show: show ? { id: show.id, slug: show.slug, name: show.name } : null,
        host: hostName ? { name: hostName, slug: host?.slug ?? null } : null,
        mimeType: typeOf(broadcast.recording.path),
        hidden: context.hidden.has(broadcast.id),
      },
    ];
  });
}

async function loadHidden(db: DatabaseAdapter, stationId: string): Promise<Set<number>> {
  const parsed = settingsSchema.safeParse((await db.settings.get(stationId, SETTINGS_KEY))?.value ?? {});
  return new Set(parsed.success ? parsed.data.hidden : []);
}

// AzuraCast is asked at most once a minute, whoever is listening. On globalThis, so hiding one from
// a server action clears it for the pages and routes too: each has its own copy of this module.
const shared = globalThis as typeof globalThis & { __auvyraRecordings?: ReturnType<typeof createTtlCache<RecordingsResult>> };
const cache = (shared.__auvyraRecordings ??= createTtlCache<RecordingsResult>(60_000));

/** Every recording AzuraCast has for the station, newest first, hidden ones included and marked. */
export function loadRecordings(db: DatabaseAdapter, stationId: string): Promise<RecordingsResult> {
  return cache.get(stationId, async () => {
    const connection = await connectStation(stationId).catch(() => null);
    if (!connection) return { state: "not_configured" };
    if (!connection.hasApiKey) return { state: "no_access", message: "Add an AzuraCast API key under Integrations that may manage streamers." };
    let broadcasts: Broadcast[];
    try {
      broadcasts = await connection.client.listBroadcasts(connection.config.stationId);
    } catch (error) {
      if (error instanceof AzuraCastError && (error.code === "unauthorized" || error.code === "not_found")) {
        return { state: "no_access", message: "The AzuraCast API key can't read the station's broadcasts. Give it permission to manage streamers." };
      }
      return { state: "error", message: errorMessage(error) };
    }
    const finished = broadcasts.filter((broadcast) => broadcast.recording && broadcast.timestampEnd);
    if (finished.length === 0) return { state: "ok", recordings: [] };
    const times = finished.flatMap((broadcast) => [new Date(broadcast.timestampStart).getTime(), new Date(broadcast.timestampEnd ?? broadcast.timestampStart).getTime()]).filter(Number.isFinite);
    const day = 24 * 60 * 60 * 1000;
    const [shows, hidden] = await Promise.all([db.shows.listActive(stationId), loadHidden(db, stationId)]);
    const occurrences = expandShows(shows, new Date(Math.min(...times) - day), new Date(Math.max(...times) + day));
    const names = [...new Set(finished.map((broadcast) => broadcast.streamer?.display_name || broadcast.streamer?.streamer_username || ""))].filter(Boolean);
    const hosts = new Map(await Promise.all(names.map(async (name) => [name, await findLiveHost(stationId, name, null).catch(() => null)] as const)));
    return { state: "ok", recordings: toRecordings(finished, { shows, occurrences, hosts, hidden }) };
  });
}

export function forgetRecordings(): void {
  cache.clear();
}

/** What listeners may see: the recordings nobody has hidden. Empty when the feature can't work. */
export async function publicRecordings(db: DatabaseAdapter, stationId: string): Promise<Recording[]> {
  const result = await loadRecordings(db, stationId);
  return result.state === "ok" ? result.recordings.filter((recording) => !recording.hidden) : [];
}

/** Hides a recording from listeners, or shows it again. */
export async function setRecordingHidden({ db, user, stationId }: { db: DatabaseAdapter; user: User; stationId: string }, id: unknown, hide: boolean): Promise<FormResult> {
  if (!can(user.role, "content.publish")) return { ok: false, message: "You don't have permission to choose which recordings are public." };
  const recordingId = Number(id);
  if (!Number.isSafeInteger(recordingId) || recordingId <= 0) return { ok: false, message: "That recording doesn't exist." };
  const hidden = await loadHidden(db, stationId);
  if (hide) hidden.add(recordingId);
  else hidden.delete(recordingId);
  await db.settings.set(stationId, SETTINGS_KEY, { hidden: [...hidden].slice(-5000) });
  forgetRecordings();
  return { ok: true, message: hide ? "Hidden from listeners." : "Listeners can play it again." };
}

/** Opens a public recording's audio from AzuraCast, for the audio route. Null if it isn't public. */
export async function openPublicRecording(db: DatabaseAdapter, stationId: string, id: number, options: { range: string | null; signal: AbortSignal }) {
  const recording = (await publicRecordings(db, stationId)).find((candidate) => candidate.id === id);
  if (!recording) return null;
  const connection = await connectStation(stationId);
  if (!connection) return null;
  try {
    return { recording, audio: await connection.client.openRecording(connection.config.stationId, recording.streamerId, recording.id, options) };
  } catch (error) {
    if (error instanceof AzuraCastError && error.code === "not_found") forgetRecordings();
    throw error;
  }
}

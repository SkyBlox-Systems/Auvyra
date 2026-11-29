import "server-only";
import http from "node:http";
import https from "node:https";
import type { DatabaseAdapter, User } from "@auvyra/database";
import { z } from "zod";
import { connectStation } from "../azuracast";
import { fieldErrors, type FormResult } from "../forms";

/**
 * Keeping lyrics in step with what listeners hear. Lyrics are timed from when AzuraCast says the song
 * started, but AzuraCast records that a few seconds after the song has actually begun in the stream,
 * and listeners' players hold a little sound back before playing it. The offset is how many seconds
 * to move the words: negative shows them earlier.
 *
 * It can be measured: the station listens to its own stream, notes when the next song's title
 * arrives in it, and compares that with the start time AzuraCast then reports.
 */
const SCOPE = "system";
const KEY = "lyrics.timing";
/** What was measured on a typical AzuraCast station, for a station that hasn't measured its own. */
export const DEFAULT_OFFSET_S = -2.5;
/** How long a listener's player holds sound back before playing it, roughly, in a browser. */
const PLAYER_BUFFER_S = 1.5;
const MEASURE_FOR_MS = 7 * 60 * 1000;

export interface LyricsTiming {
  offset: number;
  /** When it was measured. Null for the default, or one typed in. */
  measuredAt: string | null;
  measuring: boolean;
  /** Why the last measurement didn't work, if it didn't. */
  problem: string | null;
}

interface Stored {
  offset?: number;
  measuredAt?: string | null;
  problem?: string | null;
}

// Kept on globalThis: a measurement outlives the request that started it.
const running = () => {
  const shared = globalThis as typeof globalThis & { __auvyraLyricsMeasuring?: boolean };
  return shared;
};

export async function loadLyricsTiming(db: DatabaseAdapter): Promise<LyricsTiming> {
  const saved = ((await db.settings.get(SCOPE, KEY))?.value as Stored | undefined) ?? {};
  return {
    offset: typeof saved.offset === "number" && Number.isFinite(saved.offset) ? saved.offset : DEFAULT_OFFSET_S,
    measuredAt: saved.measuredAt ?? null,
    measuring: running().__auvyraLyricsMeasuring === true,
    problem: saved.problem ?? null,
  };
}

const offsetSchema = z.object({ offset: z.coerce.number().min(-15, "Between -15 and 15 seconds").max(15, "Between -15 and 15 seconds") });

export async function saveLyricsOffset({ db, user, stationId }: { db: DatabaseAdapter; user: User; stationId: string }, input: unknown): Promise<FormResult> {
  const parsed = offsetSchema.safeParse(input);
  if (!parsed.success) return fieldErrors(parsed.error);
  const offset = Math.round(parsed.data.offset * 10) / 10;
  await db.settings.set(SCOPE, KEY, { offset, measuredAt: null, problem: null });
  await db.activityLogs.record({ stationId, actorId: user.id, action: "lyrics.timing", summary: `${user.name} set the lyrics timing to ${offset} seconds` });
  return { ok: true, message: "Lyrics timing saved." };
}

/**
 * Listens to a stream with in-stream titles switched on, and resolves with the time the title first
 * changes: the moment the next song begins, as listeners' connections receive it.
 */
export function nextTitleChange(streamUrl: string, timeoutMs: number): Promise<{ at: number; title: string }> {
  return new Promise((resolve, reject) => {
    const url = new URL(streamUrl);
    const client = url.protocol === "https:" ? https : http;
    let first: string | null = null;
    let done = false;
    const finish = (error: Error | null, value?: { at: number; title: string }) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      request.destroy();
      if (error) reject(error);
      else resolve(value!);
    };
    const timer = setTimeout(() => finish(new Error("No new song started while listening. Try again during a shorter song.")), timeoutMs);
    const request = client.get(url, { headers: { "Icy-MetaData": "1", "User-Agent": "Auvyra lyrics timing" } }, (response) => {
      const metaint = Number(response.headers["icy-metaint"]);
      if (response.statusCode !== 200 || !metaint) return finish(new Error("The stream doesn't send song titles inside it, so it can't be measured. Set the timing by hand."));
      let audioLeft = metaint;
      let metaLength = -1;
      let meta: Buffer[] = [];
      response.on("data", (chunk: Buffer) => {
        let offset = 0;
        while (offset < chunk.length && !done) {
          if (metaLength === -1) {
            const take = Math.min(audioLeft, chunk.length - offset);
            audioLeft -= take;
            offset += take;
            if (audioLeft === 0) metaLength = -2;
          } else if (metaLength === -2) {
            metaLength = chunk[offset]! * 16;
            offset += 1;
            meta = [];
            if (metaLength === 0) {
              metaLength = -1;
              audioLeft = metaint;
            }
          } else {
            const take = Math.min(metaLength, chunk.length - offset);
            meta.push(chunk.subarray(offset, offset + take));
            metaLength -= take;
            offset += take;
            if (metaLength === 0) {
              const title = /StreamTitle='([^']*)'/.exec(Buffer.concat(meta).toString("utf8"))?.[1];
              if (title !== undefined) {
                if (first === null) first = title;
                else if (title !== first) finish(null, { at: Date.now(), title });
              }
              metaLength = -1;
              audioLeft = metaint;
            }
          }
        }
      });
      response.on("error", () => finish(new Error("The stream stopped while listening.")));
    });
    request.on("error", () => finish(new Error("The stream couldn't be reached from this server.")));
  });
}

/**
 * How many seconds after the song arrived in the stream AzuraCast says it started. Positive is usual.
 * `startedAt` asks AzuraCast for the current song's start time, in milliseconds.
 */
export async function measureLead(streamUrl: string, startedAt: () => Promise<number | null>, timeoutMs = MEASURE_FOR_MS): Promise<number> {
  const before = await startedAt();
  const change = await nextTitleChange(streamUrl, timeoutMs);
  // AzuraCast can take a few seconds to report the new song.
  for (let tries = 0; tries < 40; tries += 1) {
    const started = await startedAt();
    if (started !== null && started !== before && started > change.at - 60_000) {
      const lead = (started - change.at) / 1000;
      // Anything outside this would give a timing the form itself refuses (-15 to 15 seconds).
      if (lead < PLAYER_BUFFER_S - 15 || lead > PLAYER_BUFFER_S + 15) throw new Error("The measurement came out implausible. Set the timing by hand.");
      return lead;
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error("AzuraCast didn't report the new song in time.");
}

/** Starts a measurement in the background. It saves its result, or why it failed, when it finishes. */
export async function startMeasuringLyricsTiming({ db, user, stationId }: { db: DatabaseAdapter; user: User; stationId: string }): Promise<FormResult> {
  if (running().__auvyraLyricsMeasuring) return { ok: false, message: "Already measuring. It finishes with the next song." };
  const connection = await connectStation(stationId);
  if (!connection) return { ok: false, message: "Connect AzuraCast first." };
  const streamUrl = connection.config.streamUrl;
  if (!streamUrl) return { ok: false, message: "No stream address is saved for this station. Save the AzuraCast connection again under Integrations." };
  // Only the station's own stream, on its own AzuraCast server, is listened to.
  if (new URL(streamUrl).hostname !== new URL(connection.config.baseUrl).hostname) return { ok: false, message: "The stream is on a different server from AzuraCast, so it can't be measured. Set the timing by hand." };

  running().__auvyraLyricsMeasuring = true;
  const startedAt = async () => {
    const data = await connection.client.getNowPlaying(connection.config.stationId).catch(() => null);
    return data?.now_playing ? data.now_playing.played_at * 1000 : null;
  };
  void measureLead(streamUrl, startedAt)
    .then(async (lead) => {
      const offset = Math.round((PLAYER_BUFFER_S - lead) * 10) / 10;
      await db.settings.set(SCOPE, KEY, { offset, measuredAt: new Date().toISOString(), problem: null });
      await db.activityLogs.record({ stationId, actorId: user.id, action: "lyrics.timing", summary: `Measured the lyrics timing: ${offset} seconds` });
    })
    .catch(async (error: unknown) => {
      const saved = ((await db.settings.get(SCOPE, KEY))?.value as Stored | undefined) ?? {};
      await db.settings.set(SCOPE, KEY, { ...saved, problem: error instanceof Error ? error.message : "The measurement didn't work." });
    })
    .finally(() => {
      running().__auvyraLyricsMeasuring = false;
    });
  return { ok: true, message: "Measuring. It listens to your stream until the next song starts, so it can take a few minutes. Reload this page to see the result." };
}

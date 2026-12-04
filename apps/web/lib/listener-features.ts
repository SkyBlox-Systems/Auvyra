import "server-only";
import { getEnv } from "./env";
import { createHash, randomUUID } from "node:crypto";
import { AzuraCastError } from "@auvyra/azuracast";
import { cookies } from "next/headers";
import { connectStation, getNowPlayingView, secureArt } from "./azuracast";
import { getDb } from "./db";
import { getCurrentListener } from "./listener-session";
import { saveFavorite } from "./services/accounts";
import { botRuntime } from "./services/discord-bot";
import { trackKey } from "./track-key";
import { createTtlCache } from "./ttl-cache";

const LISTENER_COOKIE = "auvyra_listener";
const YEAR_SECONDS = 365 * 24 * 60 * 60;
const SONGS_TTL_MS = 5 * 60 * 1000;

export interface RequestableTrack {
  requestId: string;
  title: string;
  artist: string;
  album: string;
  art: string | null;
}

export type SongCatalog = { state: "ok"; songs: RequestableTrack[] } | { state: "closed" };

const catalogCache = createTtlCache<SongCatalog>(SONGS_TTL_MS);

/** Closed covers every reason requests are off, and visitors only need to know that they are. */
export function getSongCatalog(stationId: string): Promise<SongCatalog> {
  return catalogCache.get(stationId, async () => {
    try {
      const connection = await connectStation(stationId);
      if (!connection) return { state: "closed" };
      const songs = await connection.client.listRequestableSongs(connection.config.stationId);
      return {
        state: "ok",
        songs: songs.map(({ request_id, song }) => ({
          requestId: request_id,
          title: song.title || song.text || "Unknown track",
          artist: song.artist ?? "",
          album: song.album ?? "",
          art: secureArt(song.art),
        })),
      };
    } catch {
      return { state: "closed" };
    }
  });
}

export function searchCatalog(songs: RequestableTrack[], query: string): RequestableTrack[] {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length === 0) return songs;
  return songs.filter((song) => {
    const text = `${song.title} ${song.artist} ${song.album}`.toLowerCase();
    return terms.every((term) => text.includes(term));
  });
}

/** Only these fixed wordings reach visitors, because AzuraCast's replies can include server paths. */
function refusalMessage(error: unknown): string {
  const detail = error instanceof AzuraCastError ? (error.detail ?? "").toLowerCase() : "";
  if (detail.includes("played too recently")) return "This song or artist played recently. Try again a bit later.";
  if (detail.includes("duplicate") || detail.includes("already")) return "That song has already been requested.";
  if (detail.includes("too recently")) return "You requested a song recently. Try again soon.";
  return "That song cannot be requested right now. Try another.";
}

export async function submitSongRequest(stationId: string, requestId: string): Promise<{ ok: boolean; message: string }> {
  try {
    const connection = await connectStation(stationId);
    if (!connection) return { ok: false, message: "Requests are not available right now." };
    await connection.client.requestSong(connection.config.stationId, requestId);
    // The team's Discord channel hears about it, if the station's bot has one.
    const catalog = await getSongCatalog(stationId).catch(() => null);
    const song = catalog?.state === "ok" ? catalog.songs.find((item) => item.requestId === requestId) : undefined;
    if (song) void botRuntime()?.songRequested({ title: song.title, artist: song.artist });
    return { ok: true, message: "Requested. Listen out for it." };
  } catch (error) {
    // The song list goes stale, so a song AzuraCast no longer knows means it needs reloading.
    if (error instanceof AzuraCastError && error.code === "not_found") catalogCache.delete(stationId);
    return { ok: false, message: refusalMessage(error) };
  }
}

const digest = (value: string) => createHash("sha256").update(value).digest("hex");

/**
 * Identifies a browser, not a person. It is random, and only its digest is stored.
 * With an account the same digest follows someone between their devices.
 */
export async function listenerId(create: boolean): Promise<string | null> {
  const account = await getCurrentListener();
  if (account) return digest(`account:${account.id}`);
  const store = await cookies();
  const existing = store.get(LISTENER_COOKIE)?.value;
  if (existing || !create) return existing ? digest(existing) : null;
  const id = randomUUID();
  store.set(LISTENER_COOKIE, id, { httpOnly: true, secure: getEnv().APP_URL.startsWith("https://"), sameSite: "lax", path: "/", maxAge: YEAR_SECONDS });
  return digest(id);
}

export interface LikeState {
  available: boolean;
  count: number;
  liked: boolean;
}

const UNAVAILABLE: LikeState = { available: false, count: 0, liked: false };

export async function getCurrentTrackLikes(stationId: string): Promise<LikeState> {
  const view = await getNowPlayingView(stationId);
  if (view.state !== "ok" || !view.song) return UNAVAILABLE;
  const key = trackKey(view.song.artist, view.song.title);
  const db = await getDb();
  const voter = await listenerId(false);
  const [count, liked] = await Promise.all([db.trackLikes.count(stationId, key), voter ? db.trackLikes.hasLiked(stationId, key, voter) : false]);
  return { available: true, count, liked };
}

/** A like from somewhere other than a browser, such as the Discord bot: one per person per track. */
export async function likeCurrentTrackAs(stationId: string, who: string): Promise<LikeState & { title: string; artist: string }> {
  const view = await getNowPlayingView(stationId);
  if (view.state !== "ok" || !view.song) return { ...UNAVAILABLE, title: "", artist: "" };
  const { title, artist, art } = view.song;
  const key = trackKey(artist, title);
  const db = await getDb();
  const voter = digest(who);
  const already = await db.trackLikes.hasLiked(stationId, key, voter);
  if (!already) await db.trackLikes.like({ stationId, trackKey: key, voter, title: title.slice(0, 300), artist: artist.slice(0, 300), art: art && art.length <= 2048 ? art : null });
  return { available: true, count: await db.trackLikes.count(stationId, key), liked: already, title, artist };
}

/** Only ever the track on air, read on the server, so a browser cannot vote up anything else. */
export async function likeCurrentTrack(stationId: string): Promise<LikeState> {
  const view = await getNowPlayingView(stationId);
  if (view.state !== "ok" || !view.song) return UNAVAILABLE;
  const { title, artist, art } = view.song;
  const key = trackKey(artist, title);
  const db = await getDb();
  const voter = await listenerId(true);
  await db.trackLikes.like({ stationId, trackKey: key, voter: voter!, title: title.slice(0, 300), artist: artist.slice(0, 300), art: art && art.length <= 2048 ? art : null });
  const account = await getCurrentListener();
  if (account) await saveFavorite(db, stationId, account.id, "track", key, { title: title.slice(0, 300), note: artist.slice(0, 300), art: art && art.length <= 2048 ? art : null });
  return { available: true, count: await db.trackLikes.count(stationId, key), liked: true };
}

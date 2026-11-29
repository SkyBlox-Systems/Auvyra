import "server-only";
import { AzuraCastClient, AzuraCastError, getStreamOptions, type AzuraStation, type NowPlaying, type Podcast, type PodcastEpisode, type StreamOption } from "@auvyra/azuracast";
import { decryptSecret, encryptSecret } from "@auvyra/config";
import type { Integration } from "@auvyra/database";
import { z } from "zod";
import { getDb } from "./db";
import { getEnv } from "./env";
import { summarizeConnected, type ListenerInsights } from "./listener-insights";
import { findLiveHost, type LiveHost } from "./services/live-host";
import { improveSong, songDetailsConfig } from "./services/song-details";
import { createTtlCache } from "./ttl-cache";

export const azuraCastConfigSchema = z.object({
  baseUrl: z.string(),
  stationId: z.number().int(),
  stationName: z.string(),
  stationShortcode: z.string(),
  streamUrl: z.string().nullable(),
});

export type AzuraCastConfig = z.infer<typeof azuraCastConfigSchema>;

/** Binds ciphertext to its record, so it cannot be replayed onto another station. */
const secretContext = (stationId: string) => `integration:${stationId}:azuracast`;

export function sealApiKey(apiKey: string, stationId: string): string {
  return encryptSecret(apiKey, getEnv().ENCRYPTION_KEY, secretContext(stationId));
}

export function openApiKey(integration: Pick<Integration, "secret" | "stationId">): string | null {
  if (!integration.secret) return null;
  return decryptSecret(integration.secret, getEnv().ENCRYPTION_KEY, secretContext(integration.stationId));
}

export function createClient(baseUrl: string, apiKey: string | null): AzuraCastClient {
  return new AzuraCastClient({
    baseUrl,
    apiKey,
    allowPrivateNetworks: getEnv().AZURACAST_ALLOW_PRIVATE_NETWORKS,
  });
}

/**
 * Album art a browser will show. On a station served over https, browsers block pictures from a
 * plain http AzuraCast, and show a broken image; leaving them out shows the placeholder instead.
 */
export function secureArt(url: string | null | undefined): string | null {
  if (!url) return null;
  return getEnv().APP_URL.startsWith("https://") && url.toLowerCase().startsWith("http://") ? null : url;
}

export function errorMessage(error: unknown): string {
  return error instanceof AzuraCastError ? error.message : "Something went wrong talking to AzuraCast.";
}

/** What the browser receives. It carries no URL, key or configuration. */
export type NowPlayingView =
  | { state: "not_configured" }
  | { state: "error"; message: string }
  | {
      state: "ok";
      stationName: string;
      isOnline: boolean;
      listeners: number;
      uniqueListeners: number;
      live: { isLive: boolean; streamerName: string };
      song: NowPlayingSong | null;
      next: { title: string; artist: string; art: string | null } | null;
    };

export interface NowPlayingSong {
  title: string;
  artist: string;
  album: string;
  art: string | null;
  lyrics: string;
  playedAt: number;
  duration: number;
  /** The track on Spotify, when the station looks songs up there. */
  spotify?: string;
}

export function toNowPlayingView(data: NowPlaying): NowPlayingView {
  const current = data.now_playing;
  const next = data.playing_next?.song;
  return {
    state: "ok",
    stationName: data.station.name,
    isOnline: data.is_online,
    listeners: data.listeners.total,
    uniqueListeners: data.listeners.unique,
    live: { isLive: data.live.is_live, streamerName: data.live.streamer_name },
    song: current && {
      title: current.song.title || current.song.text || "Unknown track",
      artist: current.song.artist ?? "",
      album: current.song.album ?? "",
      art: secureArt(current.song.art),
      lyrics: current.song.lyrics ?? "",
      playedAt: current.played_at,
      duration: current.duration,
    },
    next: next ? { title: next.title || next.text || "Unknown track", artist: next.artist ?? "", art: secureArt(next.art) } : null,
  };
}

type NowPlayingResult =
  | { kind: "not_configured" }
  | { kind: "error"; message: string; station: AzuraStation | null; streamUrl: string | null }
  | { kind: "ok"; data: NowPlaying; streamUrl: string | null };

/**
 * Listeners and staff share this, and concurrent requests share one fetch, so a
 * public traffic spike costs AzuraCast one request every ten seconds at most.
 */
const nowPlayingCache = createTtlCache<NowPlayingResult>(10_000);
/** When each station's song is due to end, so the answer kept for it isn't handed out after that. */
const songTimings = new Map<string, { endsAt: number; fetchedAt: number }>();
/** Past a song's end, AzuraCast is asked again at most this often until it has moved on. */
const AFTER_END_MS = 2000;

function loadNowPlaying(stationId: string): Promise<NowPlayingResult> {
  const timing = songTimings.get(stationId);
  const now = Date.now();
  if (timing && now >= timing.endsAt && now - timing.fetchedAt >= AFTER_END_MS) nowPlayingCache.delete(stationId);
  return nowPlayingCache.get(stationId, async () => {
    let connection: Awaited<ReturnType<typeof connectStation>>;
    try {
      connection = await connectStation(stationId);
    } catch (error) {
      return { kind: "error", message: errorMessage(error), station: null, streamUrl: null };
    }
    if (!connection) return { kind: "not_configured" };
    const { client, config } = connection;
    try {
      const data = await client.getNowPlaying(config.stationId);
      const current = data.now_playing;
      // A live DJ has no length: then the usual ten seconds apply.
      songTimings.set(stationId, { endsAt: current && current.duration > 0 ? (current.played_at + current.duration) * 1000 : Number.POSITIVE_INFINITY, fetchedAt: Date.now() });
      return { kind: "ok", data, streamUrl: config.streamUrl };
    } catch (error) {
      // Station details come from a separate endpoint, so listeners can still tune in.
      const station = await client.getStation(config.stationId).catch(() => null);
      return { kind: "error", message: errorMessage(error), station, streamUrl: config.streamUrl };
    }
  });
}

export async function getNowPlayingView(stationId: string): Promise<NowPlayingView> {
  const result = await loadNowPlaying(stationId);
  if (result.kind === "not_configured") return { state: "not_configured" };
  if (result.kind === "error") return { state: "error", message: result.message };
  return toNowPlayingView(result.data);
}

/** What anyone on the internet receives. Contains nothing about the server or its errors. */
export type PlayerView =
  | { state: "unavailable" }
  | {
      state: "ok";
      /** False when AzuraCast is reachable but has no now-playing data to share. */
      hasTrackInfo: boolean;
      isOnline: boolean;
      listeners: number | null;
      /**
       * `streamerName` is the DJ account broadcasting, as AzuraCast names it. `host` is who that is, with
       * their picture, when Auvyra can tell: see live-host.ts. Null while nobody is live, or nobody is known.
       */
      live: { isLive: boolean; streamerName: string; host: LiveHost | null };
      song: NowPlayingSong | null;
      next: { title: string; artist: string; art: string | null } | null;
      recent: { id: number; title: string; artist: string; art: string | null }[];
      /** Playable URLs, best first. These are public stream addresses. */
      streams: { url: string; format: string | null }[];
    };

function orderStreams(station: AzuraStation, preferredStream: string | null) {
  const options = getStreamOptions(station).map(({ url, format }) => ({ url, format }));
  return preferredStream
    ? [{ url: preferredStream, format: null }, ...options.filter((option) => option.url !== preferredStream)]
    : options;
}

/** Stream addresses without track details, for when only the metadata is missing. */
export function toStreamOnlyView(station: AzuraStation, preferredStream: string | null): PlayerView {
  const streams = orderStreams(station, preferredStream);
  if (streams.length === 0) return { state: "unavailable" };
  return {
    state: "ok",
    hasTrackInfo: false,
    isOnline: true,
    listeners: null,
    live: { isLive: false, streamerName: "", host: null },
    song: null,
    next: null,
    recent: [],
    streams,
  };
}

export function toPlayerView(data: NowPlaying, preferredStream: string | null, showListeners: boolean): PlayerView {
  const view = toNowPlayingView(data);
  if (view.state !== "ok") return { state: "unavailable" };
  const streams = orderStreams(data.station, preferredStream);
  return {
    state: "ok",
    hasTrackInfo: true,
    isOnline: view.isOnline,
    listeners: showListeners ? view.listeners : null,
    live: { ...view.live, host: null },
    song: view.song,
    next: view.next,
    recent: data.song_history.slice(0, 5).map((entry) => ({
      id: entry.sh_id,
      title: entry.song.title || entry.song.text || "Unknown track",
      artist: entry.song.artist ?? "",
      art: secureArt(entry.song.art),
    })),
    streams,
  };
}

/** With tidier names and album art from Spotify or MusicBrainz, if the station has turned song details on. */
async function withSongDetails(view: PlayerView): Promise<PlayerView> {
  if (view.state !== "ok" || !view.hasTrackInfo) return view;
  const config = await getDb()
    .then((db) => songDetailsConfig(db))
    .catch(() => null);
  if (!config) return view;
  return {
    ...view,
    song: view.song && improveSong(view.song, config),
    next: view.next && improveSong(view.next, config),
    recent: view.recent.map((entry) => improveSong(entry, config)),
  };
}

/** Who is live, with their name and picture, when they can be matched to a presenter or AzuraCast has art for them. */
async function withLiveHost(view: PlayerView, stationId: string, art: string | null): Promise<PlayerView> {
  if (view.state !== "ok" || !view.live.isLive) return view;
  const host = await findLiveHost(stationId, view.live.streamerName, art).catch(() => (art ? { name: view.live.streamerName, imageUrl: art, slug: null } : null));
  return { ...view, live: { ...view.live, host } };
}

export async function getPlayerView(stationId: string, showListeners: boolean): Promise<PlayerView> {
  const result = await loadNowPlaying(stationId);
  if (result.kind === "ok") return withLiveHost(await withSongDetails(toPlayerView(result.data, result.streamUrl, showListeners)), stationId, secureArt(result.data.live.art));
  if (result.kind === "error" && result.station) return toStreamOnlyView(result.station, result.streamUrl);
  return { state: "unavailable" };
}

export interface LatestPlay {
  title: string;
  artist: string;
  art: string | null;
  playedAt: number;
  isRequest: boolean;
}

/** What AzuraCast says went out most recently, for Auvyra's own song log. */
export async function getLatestPlays(stationId: string): Promise<LatestPlay[]> {
  const result = await loadNowPlaying(stationId);
  if (result.kind !== "ok") return [];
  const { now_playing: current, song_history: history } = result.data;
  return [...(current ? [current] : []), ...history].map((entry) => ({
    title: entry.song.title || entry.song.text || "Unknown track",
    artist: entry.song.artist ?? "",
    art: secureArt(entry.song.art),
    playedAt: entry.played_at,
    isRequest: entry.is_request,
  }));
}

const podcastCache = createTtlCache<Podcast[]>(5 * 60 * 1000);
const episodeCache = createTtlCache<PodcastEpisode[]>(5 * 60 * 1000);

/** Published podcasts only. An outage or an unsupported station simply shows none. */
export function getPodcasts(stationId: string): Promise<Podcast[]> {
  return podcastCache.get(stationId, async () => {
    try {
      const connection = await connectStation(stationId);
      if (!connection) return [];
      return (await connection.client.listPodcasts(connection.config.stationId)).filter((podcast) => podcast.is_published);
    } catch {
      return [];
    }
  });
}

export function getPodcastEpisodes(stationId: string, podcastId: string): Promise<PodcastEpisode[]> {
  return episodeCache.get(`${stationId}:${podcastId}`, async () => {
    try {
      const connection = await connectStation(stationId);
      if (!connection) return [];
      const episodes = await connection.client.listPodcastEpisodes(connection.config.stationId, podcastId);
      return episodes.filter((episode) => episode.is_published && episode.has_media).toSorted((a, b) => (b.publish_at ?? b.created_at ?? 0) - (a.publish_at ?? a.created_at ?? 0));
    } catch {
      return [];
    }
  });
}

export function clearNowPlayingCache(stationId: string): void {
  nowPlayingCache.delete(stationId);
}

/** Loads the saved connection, or null if this station has none. */
export async function connectStation(stationId: string) {
  const db = await getDb();
  const integration = await db.integrations.find(stationId, "azuracast");
  if (!integration) return null;
  const config = azuraCastConfigSchema.parse(integration.config);
  return { config, hasApiKey: Boolean(integration.secret), client: createClient(config.baseUrl, openApiKey(integration)) };
}

export interface RecentSong {
  id: number;
  title: string;
  artist: string;
  art: string | null;
  playedAt: number;
  duration: number;
  playlist: string | null;
  streamer: string | null;
  isRequest: boolean;
}

export type RecentSongsView =
  | { state: "not_configured" }
  | { state: "error"; message: string }
  | { state: "ok"; hasApiKey: boolean; songs: RecentSong[] };

export async function getRecentSongsView(stationId: string): Promise<RecentSongsView> {
  try {
    const connection = await connectStation(stationId);
    if (!connection) return { state: "not_configured" };
    const history = await connection.client.getRecentSongs(connection.config.stationId);
    return {
      state: "ok",
      hasApiKey: connection.hasApiKey,
      songs: history
        .toSorted((a, b) => b.played_at - a.played_at)
        .slice(0, 300)
        .map((entry) => ({
          id: entry.sh_id,
          title: entry.song.title || entry.song.text || "Unknown track",
          artist: entry.song.artist ?? "",
          art: secureArt(entry.song.art),
          playedAt: entry.played_at,
          duration: entry.duration,
          playlist: entry.playlist || null,
          streamer: entry.streamer || null,
          isRequest: entry.is_request,
        })),
    };
  } catch (error) {
    return { state: "error", message: errorMessage(error) };
  }
}

export type ListenerInsightsView =
  | { state: "not_configured" }
  | { state: "no_key" }
  | { state: "error"; message: string }
  | { state: "ok"; insights: ListenerInsights };

const insightsCache = createTtlCache<ListenerInsights>(60_000);

/** Where the people connected right now are, and what they are listening on. Needs an API key. */
export async function getListenerInsights(stationId: string): Promise<ListenerInsightsView> {
  try {
    const connection = await connectStation(stationId);
    if (!connection) return { state: "not_configured" };
    if (!connection.hasApiKey) return { state: "no_key" };
    const insights = await insightsCache.get(stationId, async () => summarizeConnected(await connection.client.listListeners(connection.config.stationId)));
    return { state: "ok", insights };
  } catch (error) {
    return { state: "error", message: errorMessage(error) };
  }
}

const publicHistoryCache = createTtlCache<RecentSong[]>(60_000);

/** For the public page: a minute of caching, and no playlist or presenter details. */
export function getPublicRecentSongs(stationId: string): Promise<RecentSong[]> {
  return publicHistoryCache.get(stationId, async () => {
    const view = await getRecentSongsView(stationId);
    if (view.state !== "ok") return [];
    return view.songs.slice(0, 50).map((song) => ({ ...song, playlist: null, streamer: null }));
  });
}

export type StationDetailsView =
  | { state: "not_configured" }
  | { state: "error"; message: string }
  | { state: "ok"; name: string; shortcode: string; preferredStream: string | null; streams: StreamOption[]; hasApiKey: boolean };

export async function getStationDetailsView(stationId: string): Promise<StationDetailsView> {
  try {
    const connection = await connectStation(stationId);
    if (!connection) return { state: "not_configured" };
    const station = await connection.client.getStation(connection.config.stationId);
    return {
      state: "ok",
      name: station.name,
      shortcode: station.shortcode,
      preferredStream: connection.config.streamUrl,
      streams: getStreamOptions(station),
      hasApiKey: connection.hasApiKey,
    };
  } catch (error) {
    return { state: "error", message: errorMessage(error) };
  }
}

import { z } from "zod";

/**
 * Response shapes from the AzuraCast OpenAPI specification (verified against
 * 0.24.0). Parsing is deliberately lenient about fields Auvyra does not rely on,
 * so that minor differences between AzuraCast releases do not break the dashboard.
 */

const nullableString = z.string().nullish().transform((value) => value ?? null);

export const systemStatusSchema = z.object({
  online: z.boolean(),
  timestamp: z.number().int(),
});

export const timeSchema = z.object({
  timestamp: z.number().int(),
});

export const listenersSchema = z.object({
  total: z.number().int(),
  unique: z.number().int(),
  current: z.number().int(),
});

const streamRemoteSchema = z.object({
  id: z.number().int().nullish(),
  name: nullableString,
  url: z.string(),
  bitrate: z.number().int().nullish().transform((value) => value ?? null),
  format: nullableString,
  listeners: listenersSchema.optional(),
});

export const stationMountSchema = streamRemoteSchema.extend({
  path: nullableString,
  is_default: z.boolean().default(false),
});

export const stationSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  shortcode: z.string(),
  description: nullableString,
  timezone: nullableString,
  listen_url: nullableString,
  public_player_url: nullableString,
  url: nullableString,
  is_public: z.boolean().default(true),
  requests_enabled: z.boolean().default(false),
  mounts: z.array(stationMountSchema).default([]),
  remotes: z.array(streamRemoteSchema).default([]),
  hls_enabled: z.boolean().default(false),
  hls_is_default: z.boolean().default(false),
  hls_url: nullableString,
});

export const songSchema = z.object({
  id: z.string(),
  text: nullableString,
  artist: nullableString,
  title: nullableString,
  album: nullableString,
  genre: nullableString,
  lyrics: nullableString,
  art: nullableString,
});

export const songHistorySchema = z.object({
  sh_id: z.number().int(),
  played_at: z.number().int(),
  duration: z.number(),
  playlist: nullableString,
  streamer: nullableString,
  is_request: z.boolean().default(false),
  song: songSchema,
});

export const currentSongSchema = songHistorySchema.extend({
  elapsed: z.number().int().default(0),
  remaining: z.number().int().default(0),
});

export const liveSchema = z.object({
  is_live: z.boolean(),
  streamer_name: z.string().default(""),
  broadcast_start: z.number().int().nullish().transform((value) => value ?? null),
  art: nullableString,
});

export const nowPlayingSchema = z.object({
  station: stationSchema,
  listeners: listenersSchema,
  live: liveSchema,
  now_playing: currentSongSchema.nullable(),
  playing_next: z.object({ song: songSchema, played_at: z.number().int().nullish() }).nullish().transform((value) => value ?? null),
  song_history: z.array(songHistorySchema).default([]),
  is_online: z.boolean(),
});

export const serviceStatusSchema = z.object({
  backendRunning: z.boolean(),
  frontendRunning: z.boolean(),
});

export const playlistSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  type: z.string(),
  source: z.string(),
  order: z.string(),
  is_enabled: z.boolean(),
  is_jingle: z.boolean().default(false),
  weight: z.number().int().default(0),
  num_songs: z.number().int().nullish().transform((value) => value ?? 0),
  total_length: z.number().nullish().transform((value) => value ?? 0),
});

export const podcastSchema = z.object({
  id: z.string(),
  title: z.string(),
  description: nullableString,
  description_short: nullableString,
  author: nullableString,
  art: nullableString,
  episodes: z.number().int().default(0),
  is_published: z.boolean().default(true),
  categories: z.array(z.object({ title: nullableString, text: nullableString })).default([]),
  links: z.object({ public_feed: nullableString }).partial().default({}),
});

export const podcastEpisodeSchema = z.object({
  id: z.string(),
  title: z.string(),
  description: nullableString,
  description_short: nullableString,
  explicit: z.boolean().default(false),
  created_at: z.number().nullish(),
  publish_at: z.number().nullish(),
  is_published: z.boolean().default(true),
  has_media: z.boolean().default(false),
  media: z.object({ length: z.number().nullish(), length_text: nullableString }).nullish(),
  art: nullableString,
  links: z.object({ download: nullableString }).partial().default({}),
});

const linksSchema = z.record(z.string(), z.unknown()).nullish();

/**
 * A real AzuraCast server leaves `id` out of queue items and gives each one's address instead,
 * such as `/api/station/1/queue/1370`, so the ID is read from the end of a link when it is missing.
 */
function withId<T extends { id?: number; links?: z.infer<typeof linksSchema> }>(item: T, context: z.RefinementCtx) {
  const { links, id, ...rest } = item;
  const fromLink = Object.values(links ?? {})
    .map((link) => (typeof link === "string" ? /\/(\d+)\/?(?:[?#].*)?$/.exec(link)?.[1] : undefined))
    .find(Boolean);
  const resolved = id ?? (fromLink ? Number(fromLink) : undefined);
  if (resolved === undefined) {
    context.addIssue({ code: "custom", message: "This item has no ID or link" });
    return z.NEVER;
  }
  return { ...rest, id: resolved };
}

/** The specification does not define this item, so every field here is optional. */
export const queueItemSchema = z
  .object({
    id: z.number().int().optional(),
    links: linksSchema,
    cued_at: z.number().nullish(),
    played_at: z.number().nullish(),
    duration: z.number().nullish(),
    playlist: nullableString,
    is_request: z.boolean().default(false),
    sent_to_autodj: z.boolean().default(false),
    song: songSchema.partial().nullish(),
  })
  .transform(withId);

/** The specification does not define this item either, so it is parsed loosely too. */
/** A song listeners may ask for. The ID changes, so it is only good for a short time. */
export const requestableSongSchema = z.object({ request_id: z.string().min(1), song: songSchema });

export const requestItemSchema = z
  .object({
    id: z.number().int().optional(),
    links: linksSchema,
    timestamp: z.number().nullish(),
    played_at: z.number().nullish(),
    ip: nullableString,
    track: z.object({ text: nullableString, title: nullableString, artist: nullableString }).partial().nullish(),
    song: z.object({ text: nullableString, title: nullableString, artist: nullableString }).partial().nullish(),
  })
  .transform(withId);

const nullableNumber = z.number().nullish().transform((value) => value ?? null);

/**
 * One connected listener. AzuraCast only fills in the location when it has a GeoLite database,
 * and older versions leave out the device, so every part is optional.
 */
export const listenerSchema = z.object({
  connected_time: nullableNumber,
  user_agent: nullableString,
  device: z
    .object({ is_browser: z.boolean().nullish(), is_mobile: z.boolean().nullish(), is_bot: z.boolean().nullish(), client: nullableString, browser_family: nullableString, os_family: nullableString })
    .partial()
    .nullish(),
  location: z.object({ city: nullableString, region: nullableString, country: nullableString, description: nullableString, lat: nullableNumber, lon: nullableNumber }).partial().nullish(),
});

/** A DJ account. AzuraCast never sends the password back. */
export const streamerSchema = z.object({
  id: z.number().int(),
  streamer_username: z.string(),
  display_name: nullableString,
  is_active: z.boolean().default(true),
});

/**
 * One live broadcast by a DJ. `recording` is there when AzuraCast recorded it ("Record Live
 * Broadcasts" in the station's profile) and the file still exists.
 */
export const broadcastSchema = z.object({
  id: z.number().int(),
  timestampStart: z.string(),
  timestampEnd: z.string().nullish().transform((value) => value ?? null),
  streamer: z.object({ id: z.number().int(), streamer_username: z.string(), display_name: nullableString }).nullish().transform((value) => value ?? null),
  recording: z
    .object({ path: z.string(), size: z.number().nonnegative(), downloadUrl: z.string() })
    .nullish()
    .transform((value) => value ?? null),
});

/** A list of broadcasts, as a plain list or a page of one, depending on how it was asked for. */
export const broadcastListSchema = z.union([broadcastSchema.array(), z.object({ rows: broadcastSchema.array() }).transform((page) => page.rows)]);

export type Broadcast = z.output<typeof broadcastSchema>;

/** How DJs connect: only readable with a key that may manage the station. */
export const liveSetupSchema = z.object({
  enable_streamers: z.boolean().default(false),
  backend_config: z.object({ dj_port: z.number().int().nullish(), dj_mount_point: z.string().nullish() }).partial().nullish(),
});

export type ServiceStatus = z.infer<typeof serviceStatusSchema>;
export type Playlist = z.infer<typeof playlistSchema>;
export type QueueItem = z.infer<typeof queueItemSchema>;
export type Podcast = z.infer<typeof podcastSchema>;
export type PodcastEpisode = z.infer<typeof podcastEpisodeSchema>;
export type RequestItem = z.infer<typeof requestItemSchema>;
export type AzuraListener = z.infer<typeof listenerSchema>;
export type Streamer = z.infer<typeof streamerSchema>;
export type LiveSetup = z.infer<typeof liveSetupSchema>;
export type RequestableSong = z.infer<typeof requestableSongSchema>;
export type SystemStatus = z.infer<typeof systemStatusSchema>;
export type AzuraStation = z.infer<typeof stationSchema>;
export type AzuraSong = z.infer<typeof songSchema>;
export type SongHistoryEntry = z.infer<typeof songHistorySchema>;
export type CurrentSong = z.infer<typeof currentSongSchema>;
export type NowPlaying = z.infer<typeof nowPlayingSchema>;

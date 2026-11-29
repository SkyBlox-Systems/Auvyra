import "server-only";
import { decryptSecret, encryptSecret } from "@auvyra/config";
import type { DatabaseAdapter, User } from "@auvyra/database";
import { z } from "zod";
import { version } from "@/package.json";
import { getEnv } from "../env";
import { fieldErrors, type FormResult } from "../forms";

/**
 * Song details: tidy names, the album, and album art, for songs AzuraCast has messy details or no
 * art for. Off until the station turns it on under Integrations, because it sends each song's artist
 * and title away to be looked up:
 *
 * - MusicBrainz, the open music encyclopedia, with art from the Cover Art Archive. Free, no account.
 * - Spotify, if the station adds its own Spotify developer app. Tried first, with a link to the track.
 *   Spotify's developer rules may not allow this for radio, and Spotify can switch the app off; the
 *   station's owner agrees to Spotify's terms, and the dashboard says so. Its answers are only kept
 *   for a day, as Spotify asks.
 *
 * Lookups happen in the background, one a second, and are remembered; until one finishes, or if the
 * services can't be reached, listeners see what AzuraCast says.
 */
const SCOPE = "system";
const KEY = "song.details";
const spotifySecretContext = "system:song-details:spotify-secret";

interface Stored {
  enabled?: boolean;
  /** Look up lyrics on LRCLIB for songs AzuraCast has none for. Separate from the rest. */
  lyrics?: boolean;
  spotify?: boolean;
  spotifyClientId?: string;
  spotifyClientSecret?: string;
}

export interface SongDetailsSettings {
  enabled: boolean;
  lyrics: boolean;
  spotify: { enabled: boolean; clientId: string; hasSecret: boolean };
}

async function stored(db: DatabaseAdapter): Promise<Stored> {
  return ((await db.settings.get(SCOPE, KEY))?.value as Stored | undefined) ?? {};
}

export async function loadSongDetails(db: DatabaseAdapter): Promise<SongDetailsSettings> {
  const saved = await stored(db);
  return {
    enabled: saved.enabled === true,
    lyrics: saved.lyrics === true,
    spotify: { enabled: saved.spotify === true, clientId: saved.spotifyClientId ?? "", hasSecret: Boolean(saved.spotifyClientSecret) },
  };
}

const settingsSchema = z.object({
  enabled: z.boolean(),
  lyrics: z.boolean().default(false),
  spotify: z.boolean().default(false),
  spotifyClientId: z.union([z.literal(""), z.string().trim().regex(/^[0-9a-f]{32}$/i, "Paste the Client ID from your app in the Spotify Developer Dashboard.")]).default(""),
  /** Empty keeps the saved one. */
  spotifyClientSecret: z.string().trim().max(200).default(""),
});

export type Fetcher = (url: string, init?: RequestInit) => Promise<Response>;

export async function saveSongDetails({ db, user, stationId }: { db: DatabaseAdapter; user: User; stationId: string }, input: unknown, fetcher: Fetcher = fetch): Promise<FormResult> {
  const parsed = settingsSchema.safeParse(input);
  if (!parsed.success) return fieldErrors(parsed.error);
  const { enabled, lyrics, spotify, spotifyClientId, spotifyClientSecret } = parsed.data;
  const saved = await stored(db);
  const key = getEnv().ENCRYPTION_KEY;

  let secret = saved.spotifyClientSecret ?? "";
  if (spotify) {
    if (!spotifyClientId) return { ok: false, fields: { spotifyClientId: "Enter your Spotify app's Client ID to use Spotify." } };
    if (!spotifyClientSecret && !secret) return { ok: false, fields: { spotifyClientSecret: "Enter your Spotify app's Client secret to use Spotify." } };
    // Checked now, so a typo shows here rather than as songs that never get better.
    const plain = spotifyClientSecret || decryptSecret(secret, key, spotifySecretContext);
    const token = await spotifyToken({ clientId: spotifyClientId, clientSecret: plain }, fetcher, true).catch(() => null);
    if (!token) return { ok: false, fields: { spotifyClientSecret: "Spotify didn't accept that Client ID and secret." } };
  }
  if (spotifyClientSecret) secret = encryptSecret(spotifyClientSecret, key, spotifySecretContext);

  const next: Stored = { enabled, lyrics, spotify, spotifyClientId, ...(secret ? { spotifyClientSecret: secret } : {}) };
  await db.settings.set(SCOPE, KEY, JSON.parse(JSON.stringify(next)) as Parameters<DatabaseAdapter["settings"]["set"]>[2]);
  // Start afresh: what's remembered came from the old settings.
  resetSongDetails();

  const changes: string[] = [];
  if ((saved.enabled === true) !== enabled) changes.push(enabled ? "Turned on song details" : "Turned off song details");
  if ((saved.lyrics === true) !== lyrics) changes.push(lyrics ? "Turned on lyrics from LRCLIB" : "Turned off lyrics from LRCLIB");
  if ((saved.spotify === true) !== spotify) changes.push(spotify ? "Turned on Spotify for song details" : "Turned off Spotify for song details");
  for (const summary of changes) await db.activityLogs.record({ stationId, actorId: user.id, action: "song.details", summary });
  return { ok: true, message: "Song details settings saved." };
}

export interface SpotifyCredentials {
  clientId: string;
  clientSecret: string;
}

/** What lookups use: null when song details are off. */
export interface LookupConfig {
  spotify: SpotifyCredentials | null;
}

export interface SongDetails {
  title: string;
  artist: string;
  album: string;
  /** Album art, always https: from Spotify, or the Cover Art Archive. */
  art: string | null;
  /** The track on Spotify, when Spotify found it. */
  spotify: string | null;
}

const HIT_MS = 7 * 24 * 60 * 60 * 1000;
/** Spotify asks that its details are only kept for a while. */
const SPOTIFY_HIT_MS = 24 * 60 * 60 * 1000;
const MISS_MS = 24 * 60 * 60 * 1000;
const FAILED_MS = 10 * 60 * 1000;
const MAX_ENTRIES = 5000;
const SPACING_MS = 1100;

interface State {
  cache: Map<string, { at: number; ttl: number; details: SongDetails | null }>;
  pending: Set<string>;
  queue: Promise<void>;
  config: { at: number; value: LookupConfig | null } | null;
  token: { clientId: string; value: string; expiresAt: number } | null;
}

// Kept on globalThis: Next.js can load this module more than once, and they must share one queue.
function state(): State {
  const shared = globalThis as typeof globalThis & { __auvyraSongDetails?: State };
  shared.__auvyraSongDetails ??= { cache: new Map(), pending: new Set(), queue: Promise.resolve(), config: null, token: null };
  return shared.__auvyraSongDetails;
}

/** For tests, and after the settings change: forget everything looked up. */
export function resetSongDetails(): void {
  const shared = globalThis as typeof globalThis & { __auvyraSongDetails?: State };
  delete shared.__auvyraSongDetails;
}

/** The settings as lookups need them, read at most every 30 seconds, since every player request asks. */
export async function songDetailsConfig(db: DatabaseAdapter): Promise<LookupConfig | null> {
  const current = state();
  if (current.config && Date.now() - current.config.at < 30_000) return current.config.value;
  const saved = await stored(db);
  let value: LookupConfig | null = null;
  if (saved.enabled === true) {
    let spotify: SpotifyCredentials | null = null;
    if (saved.spotify === true && saved.spotifyClientId && saved.spotifyClientSecret) {
      try {
        spotify = { clientId: saved.spotifyClientId, clientSecret: decryptSecret(saved.spotifyClientSecret, getEnv().ENCRYPTION_KEY, spotifySecretContext) };
      } catch {
        // ENCRYPTION_KEY changed: MusicBrainz still works, and the dashboard asks for the secret again.
        spotify = null;
      }
    }
    value = { spotify };
  }
  current.config = { at: Date.now(), value };
  return value;
}

/** Lowercase letters and digits only, without accents, so "Beyoncé & JAY-Z" matches "beyonce and jay z". */
export function normalize(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "");
}

/** "September (Radio Edit)" and "September - Radio Edit" are the song "September". */
const withoutVersion = (title: string) => title.replace(/\s*[([].*?[)\]]\s*/g, " ").replace(/\s+-\s+.*$/, "").trim();
/** The first artist named: "A feat. B", "A & B", "A, B" and "A x B" are by A. */
const firstArtist = (artist: string) => artist.split(/\s+(?:feat\.?|ft\.?|featuring|x|vs\.?)\s+|\s*[,&;/]\s*/i)[0]?.trim() ?? artist;

const keyFor = (artist: string, title: string) => `${normalize(artist)}\u0000${normalize(title)}`;

const musicBrainzUrl = () => (process.env.MUSICBRAINZ_API_URL || "https://musicbrainz.org/ws/2").replace(/\/$/, "");
const coverArtUrl = () => (process.env.COVER_ART_ARCHIVE_URL || "https://coverartarchive.org").replace(/\/$/, "");
const spotifyAccountsUrl = () => (process.env.SPOTIFY_ACCOUNTS_URL || "https://accounts.spotify.com").replace(/\/$/, "");
const spotifyApiUrl = () => (process.env.SPOTIFY_API_URL || "https://api.spotify.com/v1").replace(/\/$/, "");
const lucene = (text: string) => `"${text.replace(/[\\"]/g, "\\$&")}"`;

/** Is this the song asked for? The same title (or the same without "(Radio Edit)"), by the same lead artist. */
function sameSong(asked: { artist: string; title: string }, found: { title: string; artists: string[]; credited: string }) {
  const titles = [normalize(asked.title), normalize(withoutVersion(asked.title))];
  const foundTitles = [normalize(found.title), normalize(withoutVersion(found.title))];
  const titleMatches = foundTitles.some((title) => title && titles.includes(title));
  const artistMatches = normalize(found.credited) === normalize(asked.artist) || normalize(found.artists[0] ?? "") === normalize(firstArtist(asked.artist));
  return titleMatches && artistMatches;
}

/** Names as the service writes them, if that's only a tidier spelling of what AzuraCast says. */
function tidied(asked: { artist: string; title: string }, found: { title: string; credited: string }) {
  return {
    title: normalize(found.title) === normalize(asked.title) ? found.title : asked.title,
    artist: normalize(found.credited) === normalize(asked.artist) ? found.credited : asked.artist,
  };
}

interface Recording {
  score?: number;
  title?: string;
  "artist-credit"?: { name?: string; joinphrase?: string }[];
  releases?: { title?: string; status?: string; "release-group"?: { id?: string; "primary-type"?: string; "secondary-types"?: string[] } }[];
}

/** MusicBrainz: the best matching recording, and its album's art if the Cover Art Archive has it. */
export async function lookUpSong(artist: string, title: string, fetcher: Fetcher = fetch): Promise<SongDetails | null> {
  const query = `recording:${lucene(withoutVersion(title) || title)} AND artist:${lucene(firstArtist(artist))}`;
  const response = await fetcher(`${musicBrainzUrl()}/recording?query=${encodeURIComponent(query)}&fmt=json&limit=10`, {
    headers: { Accept: "application/json", "User-Agent": `Auvyra/${version} ( https://auvyra.org )` },
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error(`MusicBrainz answered ${response.status}`);
  const recordings = ((await response.json()) as { recordings?: Recording[] }).recordings ?? [];

  const creditOf = (recording: Recording) => (recording["artist-credit"] ?? []).map((part) => `${part.name ?? ""}${part.joinphrase ?? ""}`).join("").trim();
  const match = recordings.find((recording) => {
    if ((recording.score ?? 0) < 90 || !recording.title) return false;
    // MusicBrainz's titles are exact, so "September (Radio Edit)" only matches "September", not the other way.
    if (normalize(recording.title) !== normalize(title) && normalize(recording.title) !== normalize(withoutVersion(title))) return false;
    return sameSong({ artist, title }, { title: recording.title, artists: (recording["artist-credit"] ?? []).map((part) => part.name ?? ""), credited: creditOf(recording) });
  });
  if (!match?.title) return null;

  // The album it first came out on: an official album, or else a single or EP, not a compilation.
  const releases = (match.releases ?? []).filter((release) => release.status === undefined || release.status === "Official");
  const rank = (release: (typeof releases)[number]) => {
    const group = release["release-group"];
    if (group?.["secondary-types"]?.length) return 3;
    return group?.["primary-type"] === "Album" ? 0 : group?.["primary-type"] === "Single" || group?.["primary-type"] === "EP" ? 1 : 2;
  };
  const release = releases.toSorted((a, b) => rank(a) - rank(b))[0];
  const groupId = release?.["release-group"]?.id;

  let art: string | null = null;
  if (groupId && /^[0-9a-f-]{36}$/.test(groupId)) {
    const front = `${coverArtUrl()}/release-group/${groupId}/front-250`;
    const check = await fetcher(front, { method: "HEAD", redirect: "manual", signal: AbortSignal.timeout(8000) }).catch(() => null);
    // The archive answers with a redirect to the picture, or 404 when there's none.
    if (check && (check.status === 200 || (check.status >= 300 && check.status < 400)) && front.startsWith("https://")) art = front;
  }

  return {
    ...tidied({ artist, title }, { title: match.title, credited: creditOf(match) }),
    album: release && rank(release) < 3 ? (release.title ?? "") : "",
    art,
    spotify: null,
  };
}

/** Spotify's client-credentials sign-in: no listener involved, kept until just before it runs out. */
async function spotifyToken(credentials: SpotifyCredentials, fetcher: Fetcher, fresh = false): Promise<string> {
  const current = state();
  if (!fresh && current.token?.clientId === credentials.clientId && current.token.expiresAt > Date.now()) return current.token.value;
  const response = await fetcher(`${spotifyAccountsUrl()}/api/token`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${Buffer.from(`${credentials.clientId}:${credentials.clientSecret}`).toString("base64")}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: "grant_type=client_credentials",
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw new Error(`Spotify sign-in answered ${response.status}`);
  const body = (await response.json()) as { access_token?: string; expires_in?: number };
  if (!body.access_token) throw new Error("Spotify sent no token");
  if (!fresh) current.token = { clientId: credentials.clientId, value: body.access_token, expiresAt: Date.now() + Math.max(60, (body.expires_in ?? 3600) - 60) * 1000 };
  return body.access_token;
}

interface SpotifyTrack {
  name?: string;
  artists?: { name?: string }[];
  album?: { name?: string; album_type?: string; images?: { url?: string; width?: number | null }[] };
  external_urls?: { spotify?: string };
}

/** Spotify: the matching track, preferring its album or single over a compilation. */
export async function lookUpOnSpotify(artist: string, title: string, credentials: SpotifyCredentials, fetcher: Fetcher = fetch): Promise<SongDetails | null> {
  const token = await spotifyToken(credentials, fetcher);
  const clean = (text: string) => text.replace(/"/g, "");
  const query = `track:"${clean(withoutVersion(title) || title)}" artist:"${clean(firstArtist(artist))}"`;
  // Without a market, Spotify treats every track as unavailable.
  const response = await fetcher(`${spotifyApiUrl()}/search?q=${encodeURIComponent(query)}&type=track&limit=10&market=US`, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(8000),
  });
  if (response.status === 401) state().token = null;
  if (!response.ok) throw new Error(`Spotify answered ${response.status}`);
  const tracks = ((await response.json()) as { tracks?: { items?: SpotifyTrack[] } }).tracks?.items ?? [];

  const matches = tracks.filter(
    (track) => track.name && sameSong({ artist, title }, { title: track.name, artists: (track.artists ?? []).map((item) => item.name ?? ""), credited: (track.artists ?? []).map((item) => item.name ?? "").join(", ") }),
  );
  const track = matches.find((item) => item.album?.album_type !== "compilation") ?? matches[0];
  if (!track?.name) return null;

  const credited = (track.artists ?? []).map((item) => item.name ?? "").join(", ");
  const image = (track.album?.images ?? []).filter((item) => item.url?.startsWith("https://")).toSorted((a, b) => (b.width ?? 0) - (a.width ?? 0))[0];
  const link = track.external_urls?.spotify;
  return {
    ...tidied({ artist, title }, { title: track.name, credited }),
    album: track.album?.album_type === "compilation" ? "" : (track.album?.name ?? ""),
    art: image?.url ?? null,
    spotify: link?.startsWith("https://open.spotify.com/") ? link : null,
  };
}

/** Spotify first, if the station set it up, then MusicBrainz. */
async function lookUp(artist: string, title: string, config: LookupConfig, fetcher: Fetcher): Promise<{ details: SongDetails | null; ttl: number }> {
  if (config.spotify) {
    try {
      const found = await lookUpOnSpotify(artist, title, config.spotify, fetcher);
      if (found) return { details: found, ttl: SPOTIFY_HIT_MS };
    } catch {
      // Spotify refused or is down: MusicBrainz still might know it.
    }
  }
  const found = await lookUpSong(artist, title, fetcher);
  return { details: found, ttl: found ? HIT_MS : MISS_MS };
}

/**
 * What's known about a song right now: its details, null if nothing better is known, or undefined
 * while it's being looked up. Asking starts the lookup.
 */
export function peekSongDetails(artist: string, title: string, config: LookupConfig, fetcher: Fetcher = fetch): SongDetails | null | undefined {
  if (!artist.trim() || !title.trim()) return null;
  const current = state();
  const key = keyFor(artist, title);
  const cached = current.cache.get(key);
  if (cached && Date.now() - cached.at < cached.ttl) return cached.details;
  if (current.pending.has(key)) return cached?.details;
  current.pending.add(key);
  current.queue = current.queue.then(async () => {
    const started = Date.now();
    let entry: { at: number; ttl: number; details: SongDetails | null };
    try {
      const { details, ttl } = await lookUp(artist, title, config, fetcher);
      entry = { at: Date.now(), ttl, details };
    } catch {
      // The services are busy or unreachable: try again in a while, and show AzuraCast's details meanwhile.
      entry = { at: Date.now(), ttl: FAILED_MS, details: cached?.details ?? null };
    }
    // The settings may have been reset while this ran; then this answer belongs to the old ones.
    if (state() !== current) return;
    current.cache.delete(key);
    current.cache.set(key, entry);
    while (current.cache.size > MAX_ENTRIES) current.cache.delete(current.cache.keys().next().value as string);
    current.pending.delete(key);
    const wait = SPACING_MS - (Date.now() - started);
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
  });
  return cached?.details;
}

/**
 * AzuraCast's art for a song, unless it's AzuraCast's stand-in picture for songs without any (served
 * from /static/), or it was left out because browsers would block it.
 */
export function hasOwnArt(art: string | null): boolean {
  if (!art) return false;
  try {
    return !new URL(art).pathname.includes("/static/");
  } catch {
    return true;
  }
}

/** A song as the player shows it, with the looked-up details where they're better. */
export function improveSong<T extends { title: string; artist: string; art: string | null; album?: string }>(song: T, config: LookupConfig, fetcher: Fetcher = fetch): T & { spotify?: string } {
  const details = peekSongDetails(song.artist, song.title, config, fetcher);
  if (!details) return song;
  return {
    ...song,
    title: details.title,
    artist: details.artist,
    ...(song.album !== undefined ? { album: song.album || details.album } : {}),
    // An http picture works on an http station, but Discord only shows https ones: the looked-up one wins then.
    art: hasOwnArt(song.art) && !(details.art && song.art?.toLowerCase().startsWith("http://")) ? song.art : (details.art ?? song.art),
    ...(details.spotify ? { spotify: details.spotify } : {}),
  };
}

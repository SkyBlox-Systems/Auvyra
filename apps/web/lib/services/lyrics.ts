import "server-only";
import { version } from "@/package.json";
import { parseLrc, type TimedLine } from "../lyrics-lines";

/**
 * Lyrics for the song on air. The station's own come first: AzuraCast has them when they are stored
 * in the music file. Otherwise, if the station has turned it on under Integrations, they are looked
 * up on LRCLIB (lrclib.net), a free, open database of lyrics that needs no account.
 *
 * Only the station's server asks LRCLIB, and only about the song it is playing, so listeners' own
 * addresses never reach it, and the station cannot be used to look up anything else. Answers are
 * remembered, and listeners who ask at the same moment share one lookup.
 */
export interface FoundLyrics {
  text: string;
  /** Each line with when it is sung, when LRCLIB has that for a recording of the same length. */
  lines: TimedLine[] | null;
  /** True when LRCLIB knows the track has no words. */
  instrumental: boolean;
}

const HIT_MS = 7 * 24 * 60 * 60 * 1000;
const MISS_MS = 6 * 60 * 60 * 1000;
const FAILED_MS = 5 * 60 * 1000;
const MAX_ENTRIES = 2000;
const TIMEOUT_MS = 8000;

type Fetcher = (url: string, init?: RequestInit) => Promise<Response>;

interface State {
  cache: Map<string, { at: number; ttl: number; value: FoundLyrics | null }>;
  pending: Map<string, Promise<FoundLyrics | null>>;
}

function state(): State {
  const shared = globalThis as typeof globalThis & { __auvyraLyrics?: State };
  shared.__auvyraLyrics ??= { cache: new Map(), pending: new Map() };
  return shared.__auvyraLyrics;
}

export function resetLyrics(): void {
  delete (globalThis as typeof globalThis & { __auvyraLyrics?: State }).__auvyraLyrics;
}

const lrclibUrl = () => (process.env.LRCLIB_API_URL || "https://lrclib.net/api").replace(/\/$/, "");

const VERSION_WORDS = /\b(version|remaster(ed)?|edit|mix|live|mono|stereo|single|radio|demo|acoustic|instrumental|extended|anniversary|deluxe|explicit|clean|\d{4})\b/i;

/**
 * The title as LRCLIB knows it: "Do They Know It's Christmas? - 1984 Version" is just "Do They Know
 * It's Christmas?". What is dropped: a "- something" ending about the version, brackets about the
 * version, and featured artists.
 */
export function plainTitle(title: string): string {
  let plain = title.trim();
  plain = plain.replace(/\s*[([](feat\.?|ft\.?|featuring|with)\s[^)\]]*[)\]]/gi, "");
  plain = plain.replace(/\s*[([]([^)\]]*)[)\]]/g, (whole, inside: string) => (VERSION_WORDS.test(inside) ? "" : whole));
  // Endings come off one at a time, as long as each is about the version: " - December 1975", then " - Live at …".
  for (let before = ""; before !== plain; ) {
    before = plain;
    plain = plain.replace(/\s+[-–—]\s+([^-–—]+)$/, (whole, tail: string) => (VERSION_WORDS.test(tail) ? "" : whole));
  }
  return plain.trim() || title.trim();
}

/** The first artist, for "Band Aid feat. Bono" or "A & B". */
const plainArtist = (artist: string) => artist.split(/\s+(?:feat\.?|ft\.?|featuring|x|vs\.?)\s+|\s*[,;&]\s*/i)[0]!.trim() || artist.trim();

interface LrclibTrack {
  trackName?: string;
  artistName?: string;
  duration?: number;
  instrumental?: boolean;
  plainLyrics?: string | null;
  syncedLyrics?: string | null;
}

/** Words from a synced track, without its [mm:ss.xx] timings, for when it has no plain version. */
const unsync = (synced: string) =>
  synced
    .split(/\r?\n/)
    .map((line) => line.replace(/^\s*(\[\d{1,2}:\d{2}(?:[.:]\d{1,3})?\])+\s*/, ""))
    .join("\n")
    .trim();

/** Timings only fit a recording within a few seconds of the same length. */
const SYNC_TOLERANCE_S = 3;

/** The closest match: the same length of track where known, and one that has words. */
function pick(results: LrclibTrack[], duration: number): FoundLyrics | null {
  const usable = results.filter((track) => track.instrumental || track.plainLyrics?.trim() || track.syncedLyrics?.trim());
  if (usable.length === 0) return null;
  const distance = (track: LrclibTrack) => (duration > 0 && typeof track.duration === "number" ? Math.abs(track.duration - duration) : 0);
  // A version more than 20 seconds longer or shorter is probably a different recording.
  const close = usable.filter((track) => distance(track) <= 20).toSorted((a, b) => distance(a) - distance(b));
  const best = close[0] ?? (duration > 0 ? null : usable[0]);
  if (!best) return null;
  if (best.instrumental) return { text: "", lines: null, instrumental: true };
  const text = best.plainLyrics?.trim() || unsync(best.syncedLyrics ?? "");
  if (!text) return null;
  // Timed words from the closest recording that has them, if it is close enough for the timings to fit.
  const timed = close.find((track) => track.syncedLyrics?.trim() && (duration <= 0 || distance(track) <= SYNC_TOLERANCE_S));
  const lines = timed ? parseLrc(timed.syncedLyrics!) : [];
  return { text: text.slice(0, 20_000), lines: lines.length > 1 ? lines : null, instrumental: false };
}

async function search(artist: string, title: string, duration: number, fetcher: Fetcher): Promise<FoundLyrics | null> {
  const query = new URLSearchParams({ artist_name: artist, track_name: title });
  const response = await fetcher(`${lrclibUrl()}/search?${query}`, {
    headers: { Accept: "application/json", "User-Agent": `Auvyra/${version} (https://auvyra.org)` },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`LRCLIB answered ${response.status}`);
  const results = (await response.json()) as unknown;
  return pick(Array.isArray(results) ? (results as LrclibTrack[]).slice(0, 25) : [], duration);
}

/** Looks a song up on LRCLIB, as it is written and then tidied. Null when nothing was found. */
export async function lookUpLyrics(artist: string, title: string, duration = 0, fetcher: Fetcher = fetch, now = Date.now()): Promise<FoundLyrics | null> {
  if (!artist.trim() || !title.trim()) return null;
  const key = `${artist.trim().toLowerCase()}\u0000${title.trim().toLowerCase()}`;
  const { cache, pending } = state();
  const known = cache.get(key);
  if (known && now - known.at < known.ttl) return known.value;
  const running = pending.get(key);
  if (running) return running;

  const lookup = (async () => {
    try {
      const tries = [
        [artist, title],
        [plainArtist(artist), plainTitle(title)],
      ].filter(([a, t], index, all) => all.findIndex(([a2, t2]) => a2 === a && t2 === t) === index);
      let found: FoundLyrics | null = null;
      for (const [a, t] of tries) {
        found = await search(a!, t!, duration, fetcher);
        if (found) break;
      }
      cache.set(key, { at: now, ttl: found ? HIT_MS : MISS_MS, value: found });
      return found;
    } catch {
      // LRCLIB is down or slow: asked again in a few minutes, and listeners see no lyrics meanwhile.
      cache.set(key, { at: now, ttl: FAILED_MS, value: null });
      return null;
    } finally {
      pending.delete(key);
      if (cache.size > MAX_ENTRIES) cache.delete(cache.keys().next().value!);
    }
  })();
  pending.set(key, lookup);
  return lookup;
}

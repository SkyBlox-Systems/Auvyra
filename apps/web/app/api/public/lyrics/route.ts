import { NextResponse } from "next/server";
import { getPlayerView } from "@/lib/azuracast";
import { getDb } from "@/lib/db";
import { isLrc, parseLrc } from "@/lib/lyrics-lines";
import { lookUpLyrics } from "@/lib/services/lyrics";
import { loadLyricsTiming } from "@/lib/services/lyrics-timing";
import { loadSongDetails } from "@/lib/services/song-details";
import { loadSiteConfig } from "@/lib/site-config";

export const dynamic = "force-dynamic";

const none = { title: "", artist: "", text: null, lines: null, instrumental: false, source: null };
/** The server's clock goes with every answer, so a browser whose clock is wrong can still keep time. */
const answer = (body: object) => NextResponse.json({ ...body, serverTime: Date.now() }, { headers: { "Cache-Control": "no-store" } });

/**
 * Public. Lyrics for the song on air, and only that song, so this can't be used to look up anything
 * else. The station's own come first; otherwise LRCLIB, if the station has turned that on.
 */
export async function GET() {
  try {
    const db = await getDb();
    const { items } = await db.stations.list({ perPage: 1 });
    const station = items[0];
    if (!station) return answer(none);
    const [config, settings, timing, view] = await Promise.all([loadSiteConfig(db, station.id), loadSongDetails(db), loadLyricsTiming(db), getPlayerView(station.id, false)]);
    const song = view.state === "ok" ? view.song : null;
    if (!config.features.lyrics || !song) return answer(none);
    // `offset` moves the words to match what listeners hear: negative shows them earlier.
    const about = { title: song.title, artist: song.artist, playedAt: song.playedAt, duration: song.duration, offset: timing.offset };
    // The station's own words, timed if they were stored in the music file that way.
    if (song.lyrics.trim()) {
      const lines = isLrc(song.lyrics) ? parseLrc(song.lyrics) : [];
      const text = lines.length ? lines.map((line) => line.text).join("\n") : song.lyrics;
      return answer({ ...about, text, lines: lines.length > 1 ? lines : null, instrumental: false, source: "station" });
    }
    if (!settings.lyrics) return answer({ ...about, text: null, lines: null, instrumental: false, source: null });
    const found = await lookUpLyrics(song.artist, song.title, song.duration);
    return answer({ ...about, text: found?.text || null, lines: found?.lines ?? null, instrumental: found?.instrumental ?? false, source: found ? "lrclib" : null });
  } catch {
    // Lyrics are a nicety: the button just stays hidden.
    return answer(none);
  }
}

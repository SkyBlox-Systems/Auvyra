import { SAMPLE_INTERVAL_MS } from "./analytics";
import { getLatestPlays, getNowPlayingView } from "./azuracast";
import { getDb } from "./db";
import { sweepExpiredListenerRecords } from "./services/accounts";
import { siteLink } from "./services/email";
import { airChange, notify } from "./services/notifications";
import { sendEvent } from "./services/webhooks";
import { loadSystemConfig } from "./system-config";
import { trackKey } from "./track-key";

const DAY_MS = 24 * 60 * 60 * 1000;
const SONG_LOG_INTERVAL_MS = 60 * 1000;
const SWEEP_INTERVAL_MS = 60 * 60 * 1000;

const lastOnline = new Map<string, boolean>();

async function sample(): Promise<void> {
  const db = await getDb();
  const { items } = await db.stations.list({ perPage: 100 });
  for (const station of items) {
    const view = await getNowPlayingView(station.id);
    if (view.state !== "ok") continue;
    await db.listenerSamples.record({ stationId: station.id, listeners: view.listeners });
    const change = airChange(lastOnline.get(station.id), view.isOnline);
    lastOnline.set(station.id, view.isOnline);
    if (change) {
      await notify(db, station.id, "air", change === "off" ? "Your station has gone off air" : "Your station is back on air", "/dashboard/station");
      await sendEvent(db, station, "station.air", { title: change === "off" ? `${station.name} is off air for now` : `${station.name} is back on air`, url: siteLink("/listen") }).catch(() => 0);
    }
  }
  // The longest any station keeps, since one pass covers every station.
  const retention = await Promise.all(items.map(async (station) => (await loadSystemConfig(db, station.id)).retention));
  await db.listenerSamples.deleteOlderThan(new Date(Date.now() - Math.max(...retention.map((item) => item.listenerDays), 30) * DAY_MS));
  await db.trackPlays.deleteOlderThan(new Date(Date.now() - Math.max(...retention.map((item) => item.playDays), 30) * DAY_MS));
}

/** AzuraCast's own public history is short, so Auvyra keeps a longer log of what went out. */
async function logSongs(): Promise<void> {
  const db = await getDb();
  const { items } = await db.stations.list({ perPage: 100 });
  for (const station of items) {
    for (const play of await getLatestPlays(station.id)) {
      await db.trackPlays.record({
        stationId: station.id,
        trackKey: trackKey(play.artist, play.title),
        title: play.title.slice(0, 300),
        artist: play.artist.slice(0, 300),
        art: play.art && play.art.length <= 2048 ? play.art : null,
        playedAt: new Date(play.playedAt * 1000),
        isRequest: play.isRequest,
      });
    }
  }
}

async function sweep(): Promise<void> {
  const db = await getDb();
  const { items } = await db.stations.list({ perPage: 100 });
  for (const station of items) await sweepExpiredListenerRecords(db, station.id);
}

/** Runs for the life of the server. A failed reading is skipped, and the next one tries again. */
export function startListenerSampler(): void {
  setInterval(() => void sample().catch(() => undefined), SAMPLE_INTERVAL_MS).unref();
  setInterval(() => void logSongs().catch(() => undefined), SONG_LOG_INTERVAL_MS).unref();
  setInterval(() => void sweep().catch(() => undefined), SWEEP_INTERVAL_MS).unref();
  void sample().catch(() => undefined);
  void logSongs().catch(() => undefined);
}

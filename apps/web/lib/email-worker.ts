import { getNowPlayingView } from "./azuracast";
import { getDb } from "./db";
import { runAnnouncements } from "./services/announcer";
import { wakeEmailQueue } from "./services/email";

const CHECK_MS = 60 * 1000;

/** Announcements, reminders, and whatever mail a restart or an outage left behind. */
export function startEmailWorker(): void {
  const check = () =>
    void getDb().then(async (db) => {
      await runAnnouncements(db, {
        live: async (stationId) => {
          const view = await getNowPlayingView(stationId);
          return view.state === "ok" ? view.live : null;
        },
      }).catch(() => undefined);
      wakeEmailQueue(db);
    }, () => undefined);
  setInterval(check, CHECK_MS).unref();
  check();
}

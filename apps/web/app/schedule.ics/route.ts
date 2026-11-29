import { expandShows } from "@auvyra/database";
import { getDb } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { buildCalendar, calendarResponse } from "@/lib/ics";

export const dynamic = "force-dynamic";

const WINDOW_MS = 28 * 24 * 60 * 60 * 1000;

/** The next four weeks as a calendar file, which calendar apps can also subscribe to. */
export async function GET() {
  const db = await getDb();
  const { items } = await db.stations.list({ perPage: 1 });
  const station = items[0];
  if (!station) return new Response("Not found", { status: 404 });

  const now = new Date();
  const shows = await db.shows.listActive(station.id);
  const host = new URL(getEnv().APP_URL).hostname;
  const events = expandShows(shows, now, new Date(now.getTime() + WINDOW_MS)).map((occurrence) => ({
    uid: `${occurrence.showId}-${occurrence.date}@${host}`,
    title: occurrence.name,
    startsAt: occurrence.startsAt,
    endsAt: occurrence.endsAt,
  }));
  return calendarResponse(buildCalendar(station.name, events, now), "schedule.ics");
}

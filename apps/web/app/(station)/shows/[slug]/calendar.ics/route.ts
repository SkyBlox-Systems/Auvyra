import { getEnv } from "@/lib/env";
import { buildCalendar, calendarResponse } from "@/lib/ics";
import { getPublicSite } from "@/lib/public-site";
import { loadShow } from "@/lib/shows";

export async function GET(_request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { show, airings } = await loadShow((await params).slug);
  const { station } = await getPublicSite();
  const host = new URL(getEnv().APP_URL).hostname;
  const events = airings.map((airing) => ({ uid: `${show.id}-${airing.date}@${host}`, title: show.name, startsAt: airing.startsAt, endsAt: airing.endsAt, description: show.description }));
  return calendarResponse(buildCalendar(station.name, events), `${show.slug}.ics`);
}

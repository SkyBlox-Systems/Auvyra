import { getEnv } from "@/lib/env";
import { loadEvent } from "@/lib/events";
import { buildCalendar, calendarResponse } from "@/lib/ics";
import { getPublicSite } from "@/lib/public-site";

const THREE_HOURS_MS = 3 * 60 * 60 * 1000;

export async function GET(_request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { record, data } = await loadEvent((await params).slug);
  const { station } = await getPublicSite();
  const startsAt = new Date(data.startsAt);
  const event = {
    uid: `${record.id}@${new URL(getEnv().APP_URL).hostname}`,
    title: data.title,
    startsAt,
    endsAt: data.endsAt ? new Date(data.endsAt) : new Date(startsAt.getTime() + THREE_HOURS_MS),
    location: data.location,
    description: data.summary,
  };
  return calendarResponse(buildCalendar(station.name, [event]), `${record.value}.ics`);
}

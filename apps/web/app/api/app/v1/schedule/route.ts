import { appOff, absolute, answer, appSite, closedForMaintenance, notReady } from "@/lib/app-api";
import { getOnAir, type ScheduledShow } from "@/lib/public-site";

export const dynamic = "force-dynamic";

const toShow = (show: ScheduledShow) => ({
  name: show.name,
  startsAt: show.startsAt.toISOString(),
  endsAt: show.endsAt.toISOString(),
  presenters: show.presenterNames,
  artworkUrl: absolute(show.artworkUrl ?? show.presenterPhotoUrl),
  description: show.description,
});

/** What's on now and the week ahead. */
export async function GET() {
  const site = await appSite().catch(() => null);
  if (!site) return notReady();
  if (!site.config.features.app) return appOff();
  if (site.closed) return closedForMaintenance(site);
  const { current, weekAhead } = await getOnAir(site.station.id);
  return answer({ timezone: site.station.timezone, current: current ? toShow(current) : null, upcoming: weekAhead.map(toShow) }, 200, 60);
}

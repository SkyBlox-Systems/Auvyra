import { appOff, absolute, answer, appSite, closedForMaintenance, notReady } from "@/lib/app-api";
import { getOnAir } from "@/lib/public-site";

export const dynamic = "force-dynamic";

/** The station's presenters, as on its Presenters page: who's on air now, and each one's next shows. */
export async function GET() {
  const site = await appSite().catch(() => null);
  if (!site) return notReady();
  if (!site.config.features.app) return appOff();
  if (site.closed) return closedForMaintenance(site);
  const [{ items }, onAir] = await Promise.all([site.db.presenters.list({ stationId: site.station.id }, { perPage: 100 }), getOnAir(site.station.id)]);
  const onAirIds = new Set(onAir.current?.presenterIds ?? []);
  return answer(
    {
      presenters: items
        .filter((presenter) => presenter.status !== "inactive")
        .map((presenter) => ({
          id: presenter.id,
          name: presenter.name,
          photoUrl: absolute(presenter.photoUrl),
          bio: presenter.bio,
          onHiatus: presenter.status === "hiatus",
          onAir: onAirIds.has(presenter.id),
          links: presenter.socialLinks.map((link) => ({ platform: link.platform, url: link.url })),
          nextShows: onAir.weekAhead
            .filter((show) => show.presenterIds.includes(presenter.id))
            .slice(0, 3)
            .map((show) => ({ name: show.name, startsAt: show.startsAt.toISOString(), endsAt: show.endsAt.toISOString() })),
        })),
    },
    200,
    60,
  );
}

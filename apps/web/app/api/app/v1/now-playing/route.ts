import { appOff, answer, appSite, notReady } from "@/lib/app-api";
import { getPlayerView, type PlayerView } from "@/lib/azuracast";

export const dynamic = "force-dynamic";

/** The live stream addresses and what's on. Listener numbers only when the station shows them on its website. */
export async function GET() {
  const site = await appSite().catch(() => null);
  if (!site) return notReady();
  if (!site.config.features.app) return appOff();
  if (site.closed && !site.system.maintenance.keepPlayer) return answer({ state: "unavailable" } satisfies PlayerView, 200, 5);
  const view = await getPlayerView(site.station.id, site.config.showListenerCount).catch((): PlayerView => ({ state: "unavailable" }));
  return answer(view, 200, 5);
}

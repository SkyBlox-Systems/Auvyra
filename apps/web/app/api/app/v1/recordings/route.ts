import { appOff, absolute, answer, appSite, closedForMaintenance, featureOff, notReady } from "@/lib/app-api";
import { publicRecordings } from "@/lib/services/listen-again";

export const dynamic = "force-dynamic";

/** Listen again: the recordings of live shows that the station has made public, newest first. */
export async function GET() {
  const site = await appSite().catch(() => null);
  if (!site) return notReady();
  if (!site.config.features.app) return appOff();
  if (site.closed) return closedForMaintenance(site);
  if (!site.config.features.listenAgain) return featureOff("This station doesn't share recordings of its shows.");
  const recordings = await publicRecordings(site.db, site.station.id);
  return answer(
    {
      recordings: recordings.map((recording) => ({
        id: recording.id,
        title: recording.title,
        host: recording.host?.name ?? null,
        show: recording.show?.name ?? null,
        startedAt: recording.startedAt,
        seconds: recording.seconds,
        mimeType: recording.mimeType,
        // Played through the station's website, which keeps AzuraCast's key to itself and allows skipping.
        audioUrl: absolute(`/api/public/recordings/${recording.id}`),
      })),
    },
    200,
    60,
  );
}

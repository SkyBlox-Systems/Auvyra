import { appOff, absolute, answer, appSite, closedForMaintenance, notReady } from "@/lib/app-api";
import { getPublicRecentSongs } from "@/lib/azuracast";

export const dynamic = "force-dynamic";

/** Recently played: the songs AzuraCast has played lately, newest first, as on the website. */
export async function GET() {
  const site = await appSite().catch(() => null);
  if (!site) return notReady();
  if (!site.config.features.app) return appOff();
  if (site.closed) return closedForMaintenance(site);
  const songs = await getPublicRecentSongs(site.station.id).catch(() => []);
  return answer(
    {
      songs: songs.map((song) => ({
        id: song.id,
        title: song.title,
        artist: song.artist,
        art: absolute(song.art),
        playedAt: new Date(song.playedAt * 1000).toISOString(),
        presenter: song.streamer,
        isRequest: song.isRequest,
      })),
    },
    200,
    30,
  );
}

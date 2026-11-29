import { appOff, allowed, answer, appSite, preflight, closedForMaintenance, featureOff, notReady, readJson } from "@/lib/app-api";
import { getSongCatalog, searchCatalog, submitSongRequest } from "@/lib/listener-features";

export const dynamic = "force-dynamic";

const OFF = "This station isn't taking song requests right now.";

/** Songs that can be requested, searched with ?q=. At most 50 at a time. */
export async function GET(request: Request) {
  const site = await appSite().catch(() => null);
  if (!site) return notReady();
  if (!site.config.features.app) return appOff();
  if (site.closed) return closedForMaintenance(site);
  if (!site.config.features.requests) return featureOff(OFF);
  const catalog = await getSongCatalog(site.station.id);
  if (catalog.state !== "ok") return featureOff(OFF);
  const query = (new URL(request.url).searchParams.get("q") ?? "").slice(0, 100);
  const songs = searchCatalog(catalog.songs, query);
  return answer({ total: songs.length, songs: songs.slice(0, 50) }, 200, 30);
}

/** Requests one song: { requestId }. The same limits as the website's request buttons. */
export async function POST(request: Request) {
  const body = (await readJson(request)) as { requestId?: unknown } | null;
  const requestId = body?.requestId;
  if (typeof requestId !== "string" || !/^[\w-]{1,64}$/.test(requestId)) return answer({ ok: false, message: "That song can't be requested." }, 400);
  if (!(await allowed("requests", 3, 60))) return answer({ ok: false, message: "That's a lot of requests. Please try again later." }, 429);
  const site = await appSite().catch(() => null);
  if (!site) return notReady();
  if (!site.config.features.app) return appOff();
  if (site.closed || !site.config.features.requests) return featureOff(OFF);
  const result = await submitSongRequest(site.station.id, requestId);
  return answer(result, result.ok ? 200 : 409);
}

export const OPTIONS = preflight;

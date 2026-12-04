import { allowed, appOff, answer, appSite, notReady, preflight, readJson } from "@/lib/app-api";
import { saveAppDevice } from "@/lib/services/app-push";

export const dynamic = "force-dynamic";

/**
 * What a phone wants notifications about: { token, enabled, live, allShows, shows }. Sending
 * enabled: false, or nothing to follow, forgets the phone.
 */
export async function POST(request: Request) {
  if (!(await allowed("push", 30, 600))) return answer({ ok: false, message: "Too many changes. Please try again later." }, 429);
  const site = await appSite().catch(() => null);
  if (!site) return notReady();
  if (!site.config.features.app) return appOff();
  const result = await saveAppDevice(site.db, site.station.id, await readJson(request));
  return answer(result, result.ok ? 200 : 400);
}

export const OPTIONS = preflight;

import { appOff, allowed, answer, appSite, preflight, featureOff, notReady, readJson } from "@/lib/app-api";
import { submitShoutout } from "@/lib/services/community";

export const dynamic = "force-dynamic";

/** Sends a shoutout: { name, message }. Moderated and limited exactly like the website's form. */
export async function POST(request: Request) {
  if (!(await allowed("forms", 8, 120))) return answer({ ok: false, message: "That's a lot of messages. Please try again later." }, 429);
  const site = await appSite().catch(() => null);
  if (!site) return notReady();
  if (!site.config.features.app) return appOff();
  if (site.closed || !site.config.features.shoutouts) return featureOff("This station isn't taking shoutouts right now.");
  const body = await readJson(request);
  const result = await submitShoutout(site.db, site.station.id, { website: "", ...(body && typeof body === "object" ? body : {}) }, site.system.moderation);
  return answer(result, result.ok ? 200 : 400);
}

export const OPTIONS = preflight;

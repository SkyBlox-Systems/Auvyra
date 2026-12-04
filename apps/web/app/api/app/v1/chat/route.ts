import { createHash } from "node:crypto";
import { allowed, appOff, answer, appSite, featureOff, notReady, preflight, readJson } from "@/lib/app-api";
import { postChat, readChat } from "@/lib/services/chat";

export const dynamic = "force-dynamic";

const CHAT_OFF = "This station's live chat is off.";

/** The live chat: the last day of messages, oldest first. The app asks every few seconds while it's open. */
export async function GET() {
  const site = await appSite().catch(() => null);
  if (!site) return notReady();
  if (!site.config.features.app) return appOff();
  if (site.closed || !site.config.features.chat) return featureOff(CHAT_OFF);
  return answer({ messages: await readChat(site.db, site.station.id) });
}

/**
 * Posts to the chat: { name, message, device }. `device` is a random ID the app made when it was
 * installed. Only its digest is kept, like a browser's on the website, so the studio can mute one
 * phone without knowing whose it is. Moderated, limited and slowed exactly like the website's chat.
 */
export async function POST(request: Request) {
  if (!(await allowed("chat", 40, 600))) return answer({ ok: false, message: "That's a lot of messages. Please try again later." }, 429);
  const site = await appSite().catch(() => null);
  if (!site) return notReady();
  if (!site.config.features.app) return appOff();
  if (site.closed || !site.config.features.chat) return featureOff(CHAT_OFF);
  const body = await readJson(request);
  const input = body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  const device = typeof input.device === "string" ? input.device.trim() : "";
  if (!/^[A-Za-z0-9-]{16,64}$/.test(device)) return answer({ ok: false, message: "Update the Auvyra app, then try again." }, 400);
  const sender = createHash("sha256").update(`app:${device}`).digest("hex");
  const result = await postChat(site.db, site.station.id, { name: input.name, message: input.message, website: "" }, sender, site.system.moderation);
  return answer(result, result.ok ? 200 : 400);
}

export const OPTIONS = preflight;

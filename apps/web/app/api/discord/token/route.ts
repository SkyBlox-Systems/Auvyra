import { getDb } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { clientAddress, createRateLimiter, type RateLimiter } from "@/lib/rate-limit";
import { readLimitedJson } from "@/lib/request-body";
import { exchangeDiscordCode } from "@/lib/services/discord-activity";

export const dynamic = "force-dynamic";

// The route can load as more than one module copy, so the counts live on globalThis. Made on first use,
// because the settings it reads aren't there while Docker builds the image.
const shared = globalThis as typeof globalThis & { __auvyraDiscordLimit?: RateLimiter };
const limit = () => (shared.__auvyraDiscordLimit ??= createRateLimiter({ limit: getEnv().TRUST_PROXY ? 20 : 300, windowMs: 15 * 60 * 1000 }));

const answer = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

/** The Discord Activity's sign-in: { code } in, { access_token } out. The client secret stays here. */
export async function POST(request: Request) {
  if (!limit().consume(await clientAddress()).allowed) return answer({ error: "busy" }, 429);
  const body = (await readLimitedJson(request, 1024)) as { code?: unknown } | null;
  const code = body?.code;
  if (typeof code !== "string" || !/^[\w-]{10,100}$/.test(code)) return answer({ error: "invalid" }, 400);
  const result = await exchangeDiscordCode(await getDb(), code);
  return result.ok ? answer({ access_token: result.accessToken }) : answer({ error: "refused" }, result.status);
}

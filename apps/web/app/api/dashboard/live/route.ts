import { NextResponse } from "next/server";
import { getDashboardContext } from "@/lib/auth/guards";
import { getDb } from "@/lib/db";
import { DEMO_LOCKED_MESSAGE, isDemo } from "@/lib/demo/mode";
import { liveConnection, resetLiveConnection } from "@/lib/services/live";

export const dynamic = "force-dynamic";

/**
 * Hands the signed-in presenter their own connection for the Auvyra Live app. A POST, so it cannot
 * be triggered by a link or an image, and never cached: it carries a password.
 */
export async function POST(request: Request) {
  // Only this site's own pages may ask, whatever cookies the browser sends along.
  const origin = request.headers.get("origin");
  if (origin && new URL(origin).host !== request.headers.get("host")) return NextResponse.json({ message: "Forbidden" }, { status: 403 });
  if (isDemo()) return NextResponse.json({ message: DEMO_LOCKED_MESSAGE }, { status: 403 });
  const { user, station } = await getDashboardContext();
  // { "reset": true } swaps the DJ password for a new one first.
  const body = (await request.json().catch(() => null)) as { reset?: unknown } | null;
  const context = { db: await getDb(), user, station };
  const result = body?.reset === true ? await resetLiveConnection(context) : await liveConnection(context);
  if (!result.ok) return NextResponse.json({ message: result.message }, { status: 409, headers: { "Cache-Control": "no-store" } });
  return NextResponse.json({ connection: result.connection }, { headers: { "Cache-Control": "no-store" } });
}

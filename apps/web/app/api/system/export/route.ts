import { NextResponse, type NextRequest } from "next/server";
import { getDashboardContext } from "@/lib/auth/guards";
import { DEMO_LOCKED_MESSAGE, isDemo } from "@/lib/demo/mode";
import { can } from "@/lib/auth/permissions";
import { getDb } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { buildStationExport } from "@/lib/services/transfer";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  if (isDemo()) return NextResponse.json({ error: "demo", message: DEMO_LOCKED_MESSAGE }, { status: 403 });
  const { user, station } = await getDashboardContext();
  if (!can(user.role, "system.manage")) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const scope = request.nextUrl.searchParams.get("scope") === "everything" ? "everything" : "website";
  const date = new Date().toISOString().slice(0, 10);
  return NextResponse.json(await buildStationExport(await getDb(), station, scope, getEnv().APP_URL), {
    headers: { "Content-Disposition": `attachment; filename="auvyra-${scope}-${date}.json"`, "Cache-Control": "no-store" },
  });
}

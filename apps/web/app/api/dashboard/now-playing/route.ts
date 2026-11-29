import { NextResponse } from "next/server";
import { STATION_COOKIE } from "@/lib/auth/constants";
import { can } from "@/lib/auth/permissions";
import { getCurrentUser } from "@/lib/auth/session";
import { getNowPlayingView } from "@/lib/azuracast";
import { getDb } from "@/lib/db";
import { mustSetUpTwoFactor } from "@/lib/services/two-factor";
import { cookies } from "next/headers";

export const dynamic = "force-dynamic";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  // The same rule as every dashboard page, including the team's two-factor requirement.
  if (!can(user.role, "station.view") || (await mustSetUpTwoFactor(await getDb(), user))) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const db = await getDb();
  const { items: stations } = await db.stations.list({ perPage: 100 });
  const selected = (await cookies()).get(STATION_COOKIE)?.value;
  const station = stations.find((candidate) => candidate.id === selected) ?? stations[0];
  if (!station) return NextResponse.json({ state: "not_configured" });

  return NextResponse.json(await getNowPlayingView(station.id), {
    headers: { "Cache-Control": "private, no-store" },
  });
}

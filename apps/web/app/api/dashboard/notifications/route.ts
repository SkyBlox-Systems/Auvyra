import { NextResponse } from "next/server";
import { getDashboardContext } from "@/lib/auth/guards";
import { getCurrentUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { listNotifications } from "@/lib/services/notifications";

export const dynamic = "force-dynamic";

export async function GET() {
  if (!(await getCurrentUser())) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { user, station } = await getDashboardContext();
  return NextResponse.json(await listNotifications(await getDb(), station.id, user), { headers: { "Cache-Control": "private, no-store" } });
}

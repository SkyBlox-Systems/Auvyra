import type { StationRecord } from "@auvyra/database";
import { NextResponse } from "next/server";
import { getDashboardContext } from "@/lib/auth/guards";
import { can } from "@/lib/auth/permissions";
import { getDb } from "@/lib/db";
import { subscribersCsv } from "@/lib/services/community";

export const dynamic = "force-dynamic";

const PER_PAGE = 100;

export async function GET() {
  const { user, station } = await getDashboardContext();
  if (!can(user.role, "community.manage")) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const db = await getDb();
  const records: StationRecord[] = [];
  for (let page = 1, totalPages = 1; page <= totalPages; page += 1) {
    const result = await db.records.list({ stationId: station.id, kind: "subscriber" }, { page, perPage: PER_PAGE });
    records.push(...result.items);
    totalPages = result.totalPages;
  }

  const date = new Date().toISOString().slice(0, 10);
  return new NextResponse(subscribersCsv(records), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="subscribers-${date}.csv"`, "Cache-Control": "private, no-store" },
  });
}

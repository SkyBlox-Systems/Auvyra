import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";

export const dynamic = "force-dynamic";

/** For container health checks. Reports up or down, never why. */
export async function GET() {
  try {
    const db = await getDb();
    const { ok } = await db.ping();
    return NextResponse.json({ status: ok ? "ok" : "degraded" }, { status: ok ? 200 : 503 });
  } catch {
    return NextResponse.json({ status: "unavailable" }, { status: 503 });
  }
}

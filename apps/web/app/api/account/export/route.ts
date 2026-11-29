import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { getCurrentListener } from "@/lib/listener-session";
import { exportListenerData } from "@/lib/services/accounts";

export const dynamic = "force-dynamic";

export async function GET() {
  const listener = await getCurrentListener();
  if (!listener) return NextResponse.json({ error: "Sign in first" }, { status: 401 });
  const db = await getDb();
  const { items } = await db.stations.list({ perPage: 1 });
  const data = await exportListenerData(db, items[0]!.id, listener);
  return NextResponse.json(data, { headers: { "Content-Disposition": 'attachment; filename="my-account.json"', "Cache-Control": "private, no-store" } });
}

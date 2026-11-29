import { NextResponse, type NextRequest } from "next/server";
import { getDb } from "@/lib/db";
import { unsubscribe } from "@/lib/services/email";

export const dynamic = "force-dynamic";

/** The one-click button mail apps show beside a newsletter, as set out in RFC 8058. */
export async function POST(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const db = await getDb();
  const { items } = await db.stations.list({ perPage: 1 });
  if (!items[0]) return NextResponse.json({ ok: false }, { status: 404 });
  const result = await unsubscribe(db, items[0].id, searchParams.get("id") ?? "", searchParams.get("token") ?? "");
  return NextResponse.json({ ok: result.ok }, { status: result.ok ? 200 : 400 });
}

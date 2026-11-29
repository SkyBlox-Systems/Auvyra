import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { readChat } from "@/lib/services/chat";
import { loadSiteConfig } from "@/lib/site-config";
import { createTtlCache } from "@/lib/ttl-cache";

export const dynamic = "force-dynamic";

/** Asked for every few seconds by everyone listening, so even the feature check is shared. */
const sites = createTtlCache<{ stationId: string; on: boolean } | null>(5000);

export async function GET() {
  const db = await getDb();
  const site = await sites.get("first", async () => {
    const { items } = await db.stations.list({ perPage: 1 });
    return items[0] ? { stationId: items[0].id, on: (await loadSiteConfig(db, items[0].id)).features.chat } : null;
  });
  if (!site?.on) return NextResponse.json({ error: "Chat is off" }, { status: 404 });
  return NextResponse.json({ messages: await readChat(db, site.stationId) }, { headers: { "Cache-Control": "no-store" } });
}

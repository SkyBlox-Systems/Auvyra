import { NextResponse } from "next/server";
import type { PlayerView } from "@/lib/azuracast";
import { getBrowserPlayerView } from "@/lib/stream-pass-through";
import { getDb } from "@/lib/db";
import { loadSiteConfig } from "@/lib/site-config";

export const dynamic = "force-dynamic";

/** Public. Reports only that data is unavailable, never why. */
export async function GET() {
  let view: PlayerView = { state: "unavailable" };
  try {
    const db = await getDb();
    const { items } = await db.stations.list({ perPage: 1 });
    if (items[0]) {
      const config = await loadSiteConfig(db, items[0].id);
      view = await getBrowserPlayerView(items[0].id, config.showListenerCount);
    }
  } catch {
    view = { state: "unavailable" };
  }
  return NextResponse.json(view, { headers: { "Cache-Control": "public, max-age=5" } });
}

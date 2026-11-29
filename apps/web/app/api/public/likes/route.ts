import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { getCurrentTrackLikes, type LikeState } from "@/lib/listener-features";

export const dynamic = "force-dynamic";

/** Public. Likes on the track on air, and whether this browser has liked it. */
export async function GET() {
  let state: LikeState = { available: false, count: 0, liked: false };
  try {
    const db = await getDb();
    const { items } = await db.stations.list({ perPage: 1 });
    if (items[0]) state = await getCurrentTrackLikes(items[0].id);
  } catch {
    // Likes are a nicety, so the button just stays hidden.
  }
  return NextResponse.json(state, { headers: { "Cache-Control": "no-store" } });
}

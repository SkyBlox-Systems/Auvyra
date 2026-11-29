import { createHash } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { clientAddress, createRateLimiter } from "@/lib/rate-limit";
import { recordView } from "@/lib/services/views";

export const dynamic = "force-dynamic";

const limiter = createRateLimiter({ limit: 300, windowMs: 15 * 60 * 1000 });
const body = z.object({ kind: z.enum(["news", "articles"]), id: z.uuid() });

/** A reader's browser says it opened a story. Nothing about them is kept. */
export async function POST(request: NextRequest) {
  const address = await clientAddress();
  if (!limiter.consume(address).allowed) return new NextResponse(null, { status: 429 });
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return new NextResponse(null, { status: 400 });

  const db = await getDb();
  const post = await db[parsed.data.kind].findById(parsed.data.id);
  if (!post || post.status !== "published" || (post.publishedAt && post.publishedAt > new Date())) return new NextResponse(null, { status: 404 });

  const userAgent = request.headers.get("user-agent") ?? "";
  // A new digest every day, so the same reader cannot be followed from one day to the next.
  const visitor = createHash("sha256").update(`${address}|${userAgent}|${new Date().toISOString().slice(0, 10)}`).digest("hex");
  recordView(db, { stationId: post.stationId, kind: parsed.data.kind, postId: post.id, visitor, userAgent });
  return new NextResponse(null, { status: 204 });
}

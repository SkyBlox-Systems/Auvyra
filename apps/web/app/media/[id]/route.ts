import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { readMedia } from "@/lib/services/media";

export const dynamic = "force-dynamic";

/** Public, because uploaded images appear on the station website. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const db = await getDb();
  const asset = await db.mediaAssets.findById((await params).id);
  if (!asset) return new NextResponse(null, { status: 404 });
  try {
    const bytes = await readMedia(asset, db);
    return new NextResponse(new Uint8Array(bytes), {
      headers: {
        "Content-Type": asset.mimeType,
        "Content-Security-Policy": "default-src 'none'; sandbox",
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "public, max-age=31536000, immutable",
      },
    });
  } catch {
    return new NextResponse(null, { status: 404 });
  }
}

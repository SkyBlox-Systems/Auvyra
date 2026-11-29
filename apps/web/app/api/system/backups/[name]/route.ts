import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { Readable } from "node:stream";
import { NextResponse } from "next/server";
import { getDashboardContext } from "@/lib/auth/guards";
import { can } from "@/lib/auth/permissions";
import { DEMO_LOCKED_MESSAGE, isDemo } from "@/lib/demo/mode";
import { backupPath, isBackupName } from "@/lib/services/backups";

export const dynamic = "force-dynamic";

/** Downloads one backup. Only this station's own files, and only names of the exact shape Auvyra writes. */
export async function GET(_request: Request, { params }: { params: Promise<{ name: string }> }) {
  if (isDemo()) return NextResponse.json({ error: "demo", message: DEMO_LOCKED_MESSAGE }, { status: 403 });
  const { user, station } = await getDashboardContext();
  if (!can(user.role, "system.manage")) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const { name } = await params;
  if (!isBackupName(name, station.id)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const info = await stat(backupPath(name)).catch(() => null);
  if (!info?.isFile()) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return new Response(Readable.toWeb(createReadStream(backupPath(name))) as ReadableStream, {
    headers: {
      "Content-Type": "application/json",
      "Content-Length": String(info.size),
      "Content-Disposition": `attachment; filename="${name}"`,
      "Cache-Control": "no-store",
    },
  });
}

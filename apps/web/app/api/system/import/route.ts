import { NextResponse, type NextRequest } from "next/server";
import { getDashboardContext } from "@/lib/auth/guards";
import { DEMO_LOCKED_MESSAGE, isDemo } from "@/lib/demo/mode";
import { can } from "@/lib/auth/permissions";
import { getCurrentUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { readLimitedText } from "@/lib/request-body";
import { importStation, parseStationFile, previewImport } from "@/lib/services/transfer";

export const dynamic = "force-dynamic";

const MOST_BYTES = 512 * 1024 * 1024;

/** The body is a whole station, so this is a plain route: server actions stop at a few megabytes. */
export async function POST(request: NextRequest) {
  if (isDemo()) return NextResponse.json({ error: "demo", message: DEMO_LOCKED_MESSAGE }, { status: 403 });
  if (!(await getCurrentUser())) return NextResponse.json({ error: "Your session has ended. Sign in again." }, { status: 401 });
  const { user, station } = await getDashboardContext();
  if (!can(user.role, "system.manage")) return NextResponse.json({ error: "You do not have permission to import data." }, { status: 403 });

  // Unlike a server action, a route gets no origin check of its own.
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (URL.parse(request.headers.get("origin") ?? "")?.host !== host) return NextResponse.json({ error: "That request came from another site." }, { status: 403 });
  if (Number(request.headers.get("content-length") ?? 0) > MOST_BYTES) return NextResponse.json({ error: "That file is too big to import." }, { status: 413 });

  // Counted as it arrives, so a body without a Content-Length is held to the same limit.
  const text = await readLimitedText(request, MOST_BYTES);
  if (text === null) return NextResponse.json({ error: "That file is too big to import." }, { status: 413 });
  const file = parseStationFile(text, getEnv().APP_URL);
  if (!file) return NextResponse.json({ error: "That file is not a station export from Auvyra." }, { status: 400 });

  const db = await getDb();
  const { searchParams } = request.nextUrl;
  if (searchParams.get("preview") === "1") return NextResponse.json(await previewImport(file, station.id));
  return NextResponse.json(await importStation({ db, user, station }, file, { applyDesign: searchParams.get("design") === "1" }));
}

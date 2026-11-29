import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE } from "@/lib/auth/constants";
import { PREVIEW_HEADER, PREVIEW_PREFIX } from "@/lib/preview";
import { badAddressResponse, readableAddress } from "@/lib/readable-address";

/** The parts only a signed-in member of the team sees. The same list as the matcher below. */
const PRIVATE = ["/dashboard", "/builder", "/site-preview"];

function isPreview(pathname: string): boolean {
  return pathname === PREVIEW_PREFIX || pathname.startsWith(`${PREVIEW_PREFIX}/`);
}

/**
 * A fast path that sends visitors without a session cookie to the login page.
 * It is not the security boundary: the dashboard layout, API routes and server
 * actions each validate the session against the database, and the public site
 * checks the signed-in user before it shows a draft.
 */
/** Discord opens an Activity at the station's home page, with these in the address. */
const DISCORD_LAUNCH = ["frame_id", "instance_id", "platform"];

export function proxy(request: NextRequest) {
  const { pathname, searchParams } = request.nextUrl;
  // The Discord Activity: Discord's launch address shows the Activity page, with nothing else changed.
  if (pathname === "/") {
    if (!DISCORD_LAUNCH.every((name) => searchParams.has(name))) return NextResponse.next();
    const activity = request.nextUrl.clone();
    activity.pathname = "/discord-activity";
    return NextResponse.rewrite(activity);
  }
  // An address that can't be read, such as /news/%ff, is turned away here. Left to Next's router, it
  // answered "Internal Server Error" with no page at all.
  const readable = readableAddress(pathname);
  if (readable === null) return badAddressResponse();
  // Everything else with a % in it is an ordinary address, and only the private parts go further.
  if (!PRIVATE.some((prefix) => readable === prefix || readable.startsWith(`${prefix}/`))) return NextResponse.next();
  if (!request.cookies.has(SESSION_COOKIE)) {
    const login = new URL("/login", request.url);
    login.searchParams.set("next", pathname);
    return NextResponse.redirect(login);
  }
  if (!isPreview(pathname)) return NextResponse.next();

  // The Site Builder's canvas: the real page, marked so it renders the draft.
  const target = request.nextUrl.clone();
  target.pathname = pathname.slice(PREVIEW_PREFIX.length) || "/";
  const headers = new Headers(request.headers);
  headers.set(PREVIEW_HEADER, "1");
  return NextResponse.rewrite(target, { request: { headers } });
}

export const config = {
  matcher: [
    // Only Discord's launch of the Activity, which always carries instance_id.
    { source: "/", has: [{ type: "query", key: "instance_id" }] },
    "/dashboard", "/dashboard/:path*", "/builder", "/site-preview", "/site-preview/:path*",
    // Any address with a % in it, so one that can't be read never reaches the router.
    "/(.*%.*)",
  ],
};

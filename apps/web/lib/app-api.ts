import "server-only";
import type { DatabaseAdapter, Station } from "@auvyra/database";
import { getDb } from "./db";
import { getEnv } from "./env";
import { createRateLimiter, clientAddress, type RateLimiter } from "./rate-limit";
import { loadSiteConfig, type SiteConfig } from "./site-config";
import { loadSystemConfig, maintenanceStatus, type SystemConfig } from "./system-config";

/**
 * The API the Auvyra mobile app uses, under /api/app/v1. It is public and read-only, apart from
 * song requests and shoutouts, which follow the same rules and limits as the website's forms. It
 * gives nothing the public website doesn't already show.
 */
export const APP_API_VERSION = 1;

export interface AppSite {
  db: DatabaseAdapter;
  station: Station;
  config: SiteConfig;
  system: SystemConfig;
  /** True while the website is closed for maintenance; the app shows the message instead. */
  closed: boolean;
}

export async function appSite(): Promise<AppSite | null> {
  const db = await getDb();
  const { items } = await db.stations.list({ perPage: 1 });
  const station = items[0];
  if (!station) return null;
  const [config, system] = await Promise.all([loadSiteConfig(db, station.id), loadSystemConfig(db, station.id)]);
  return { db, station, config, system, closed: maintenanceStatus(system.maintenance) === "on" };
}

/** Station addresses for images and links, made absolute so the app can load them. */
export function absolute(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    return new URL(url, getEnv().APP_URL).href;
  } catch {
    return null;
  }
}

const HEADERS = { "Cache-Control": "no-store", "Access-Control-Allow-Origin": "*", "X-Auvyra-Api": String(APP_API_VERSION) };

export function answer(body: unknown, status = 200, cacheSeconds = 0): Response {
  return Response.json(body, {
    status,
    headers: { ...HEADERS, ...(cacheSeconds > 0 && status === 200 ? { "Cache-Control": `public, max-age=${cacheSeconds}` } : {}) },
  });
}

/** The browser checks before posting from another site, as the app does when run on the web. Public, and no cookies are involved. */
export const preflight = () =>
  new Response(null, { status: 204, headers: { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, POST", "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Max-Age": "86400" } });

export const notReady = () => answer({ error: "not-ready", message: "This station isn't set up yet." }, 503);
export const closedForMaintenance = (site: AppSite) =>
  answer({ error: "maintenance", message: site.system.maintenance.message || "The station's website is closed for maintenance." }, 503);
/** Off under Site Builder, Features. The app tells listeners, and points them to the website. */
export const appOff = () => answer({ error: "app-off", message: "This station has turned off listening in the Auvyra app. You can still listen on its website." }, 403);
export const featureOff = (message: string) => answer({ error: "unavailable", message }, 404);

// Each route handler is its own module copy, so the counts live on globalThis.
const shared = globalThis as typeof globalThis & { __auvyraAppLimits?: Map<string, RateLimiter> };
const limits = (shared.__auvyraAppLimits ??= new Map());

/** Per visitor behind a trusted proxy, otherwise one looser limit for everyone, as on the website. */
export async function allowed(name: string, perVisitor: number, shared: number): Promise<boolean> {
  const trusted = getEnv().TRUST_PROXY;
  const key = `${name}:${trusted ? "visitor" : "shared"}`;
  let limiter = limits.get(key);
  if (!limiter) {
    limiter = createRateLimiter({ limit: trusted ? perVisitor : shared, windowMs: 15 * 60 * 1000 });
    limits.set(key, limiter);
  }
  return limiter.consume(await clientAddress()).allowed;
}

/** Bodies are small JSON objects; anything else is refused before it's read in full. */
export async function readJson(request: Request): Promise<unknown> {
  const LIMIT = 16 * 1024;
  if (Number(request.headers.get("content-length") ?? 0) > LIMIT) return null;
  // The header can be left out or wrong, so the body is counted as it arrives, and dropped if it's too long.
  const reader = request.body?.getReader();
  if (!reader) return null;
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read().catch(() => ({ done: true, value: undefined }));
    if (done || !value) break;
    size += value.byteLength;
    if (size > LIMIT) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
  } catch {
    return null;
  }
}

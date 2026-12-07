"use server";

import { demoLock } from "@/lib/demo/mode";
import { getDb } from "@/lib/db";
import { clientAddress, createRateLimiter, type RateLimiter } from "@/lib/rate-limit";
import { codeOpensDebug, endDebugVisit, startDebugVisit } from "@/lib/services/support-access";

// Actions can load as more than one module copy, so the counts live on globalThis.
const shared = globalThis as typeof globalThis & { __auvyraDebugLimits?: { address: RateLimiter; everyone: RateLimiter } };
const limits = (shared.__auvyraDebugLimits ??= {
  address: createRateLimiter({ limit: 10, windowMs: 15 * 60 * 1000 }),
  everyone: createRateLimiter({ limit: 60, windowMs: 60 * 60 * 1000 }),
});

export type DebugResult = { ok: boolean; message?: string };

/** Opens the debug page for the Auvyra team, with the code from a support report. */
export async function openDebugAction(code: string): Promise<DebugResult> {
  const locked = await demoLock();
  if (locked) return locked;
  if (!limits.address.consume(await clientAddress()).allowed || !limits.everyone.consume("all").allowed) {
    return { ok: false, message: "Too many tries. Wait a while, then try again." };
  }
  const db = await getDb();
  if (!(await codeOpensDebug(db, String(code ?? "").slice(0, 80)))) {
    return { ok: false, message: "That code doesn't open this station's debug page. It may have expired, or the station's admin may have ended access." };
  }
  await startDebugVisit(db);
  const { items } = await db.stations.list({ perPage: 1 });
  if (items[0]) await db.activityLogs.record({ stationId: items[0].id, actorId: null, action: "support.debug_opened", summary: "The Auvyra team opened the debug page" });
  return { ok: true };
}

export async function leaveDebugAction(): Promise<void> {
  await endDebugVisit();
}

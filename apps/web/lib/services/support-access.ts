import "server-only";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { DatabaseAdapter, User } from "@auvyra/database";
import { cookies } from "next/headers";
import { getEnv } from "../env";
import type { FormResult } from "../forms";
import { DEBUG_ACCESS_DAYS } from "../support-debug-days";

/**
 * Debug access for the Auvyra team. When the station's admin sends a support report and allows it,
 * the station makes a long random code that opens a read-only page, /support-debug, for a few days.
 * Only a keyed digest of the code is stored, so it can't be read back from the database. There's one
 * code at a time, and the admin can end it from Get help whenever they like.
 */
const SCOPE = "system";
const KEY = "support.debug_access";
/** How long one visit stays signed in, at most. */
const VISIT_MS = 2 * 60 * 60 * 1000;
export const DEBUG_COOKIE = "auvyra_support_debug";
export const DEBUG_PATH = "/support-debug";

// No 0/O or 1/I. Six groups of four is 120 bits, far beyond guessing.
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

interface Stored {
  digest: string;
  expiresAt: string;
  reference: string | null;
  grantedBy: string;
}

export interface DebugAccess {
  expiresAt: Date;
  reference: string | null;
}

const hmac = (text: string) => createHmac("sha256", getEnv().ENCRYPTION_KEY).update(text).digest("hex");

/** Upper case, without spaces or dashes, however it was pasted. */
const normalize = (code: string) => code.toUpperCase().replace(/[^A-Z0-9]/g, "");
const digestOf = (code: string) => hmac(`auvyra-support-debug:${normalize(code)}`);

export function makeCode(): string {
  const characters = [...randomBytes(24)].map((byte) => ALPHABET[byte % ALPHABET.length]).join("");
  return `AUV-${characters.match(/.{4}/g)!.join("-")}`;
}

async function load(db: DatabaseAdapter): Promise<Stored | null> {
  const saved = (await db.settings.get(SCOPE, KEY))?.value as Partial<Stored> | undefined;
  if (!saved?.digest || !saved.expiresAt) return null;
  return { digest: saved.digest, expiresAt: saved.expiresAt, reference: saved.reference ?? null, grantedBy: saved.grantedBy ?? "" };
}

/** Whether the Auvyra team can open the debug page right now. */
export async function debugAccess(db: DatabaseAdapter, now = new Date()): Promise<DebugAccess | null> {
  const stored = await load(db);
  if (!stored || new Date(stored.expiresAt) <= now) return null;
  return { expiresAt: new Date(stored.expiresAt), reference: stored.reference };
}

/** A new code, replacing any before it. The code itself is only returned, never kept. */
export async function grantDebugAccess(db: DatabaseAdapter, user: User, now = new Date()): Promise<{ code: string; expiresAt: Date }> {
  const code = makeCode();
  const expiresAt = new Date(now.getTime() + DEBUG_ACCESS_DAYS * 24 * 60 * 60 * 1000);
  await db.settings.set(SCOPE, KEY, { digest: digestOf(code), expiresAt: expiresAt.toISOString(), reference: null, grantedBy: user.id } satisfies Stored);
  return { code, expiresAt };
}

/** Once the report is in, the code is labelled with its reference. */
export async function labelDebugAccess(db: DatabaseAdapter, reference: string): Promise<void> {
  const stored = await load(db);
  if (stored) await db.settings.set(SCOPE, KEY, { ...stored, reference } satisfies Stored);
}

export async function removeDebugAccess(db: DatabaseAdapter): Promise<void> {
  await db.settings.delete(SCOPE, KEY);
}

export async function endDebugAccess({ db, user, stationId }: { db: DatabaseAdapter; user: User; stationId: string }): Promise<FormResult> {
  if (!(await load(db))) return { ok: true, message: "The Auvyra team has no access." };
  await removeDebugAccess(db);
  await db.activityLogs.record({ stationId, actorId: user.id, action: "support.debug_ended", summary: "Ended the Auvyra team's debug access" });
  return { ok: true, message: "Debug access ended. The code no longer works." };
}

/** Checks a pasted code against the stored digest, in constant time. */
export async function codeOpensDebug(db: DatabaseAdapter, code: string, now = new Date()): Promise<boolean> {
  const stored = await load(db);
  if (!stored || new Date(stored.expiresAt) <= now || normalize(code).length !== 27) return false;
  const given = Buffer.from(digestOf(code), "hex");
  const expected = Buffer.from(stored.digest, "hex");
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** Tied to the current code, so ending access or making a new code signs every visit out. */
const visitSignature = (digest: string, expires: number) => hmac(`auvyra-support-visit:${digest}:${expires}`);

export async function startDebugVisit(db: DatabaseAdapter, now = Date.now()): Promise<void> {
  const stored = await load(db);
  if (!stored) return;
  const expires = Math.min(now + VISIT_MS, new Date(stored.expiresAt).getTime());
  (await cookies()).set(DEBUG_COOKIE, `${expires}.${visitSignature(stored.digest, expires)}`, {
    httpOnly: true,
    sameSite: "lax",
    secure: getEnv().APP_URL.startsWith("https://"),
    path: DEBUG_PATH,
    expires: new Date(expires),
  });
}

export async function inDebugVisit(db: DatabaseAdapter, now = Date.now()): Promise<boolean> {
  const [expiresText, signature] = (await cookies()).get(DEBUG_COOKIE)?.value.split(".") ?? [];
  const expires = Number(expiresText);
  if (!signature || !Number.isFinite(expires) || expires <= now) return false;
  const stored = await load(db);
  if (!stored || new Date(stored.expiresAt).getTime() <= now) return false;
  const expected = Buffer.from(visitSignature(stored.digest, expires));
  const given = Buffer.from(signature);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

export async function endDebugVisit(): Promise<void> {
  (await cookies()).delete({ name: DEBUG_COOKIE, path: DEBUG_PATH });
}

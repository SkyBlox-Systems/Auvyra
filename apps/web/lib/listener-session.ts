import "server-only";
import { cookies } from "next/headers";
import { cache } from "react";
import { getDb } from "./db";
import { getEnv } from "./env";
import { findListenerBySession, SESSION_MS, type Listener } from "./services/accounts";

/** Kept apart from the staff session, so a listener account can never reach the dashboard. */
const ACCOUNT_COOKIE = "auvyra_account";

export async function setAccountCookie(token: string): Promise<void> {
  (await cookies()).set(ACCOUNT_COOKIE, token, { httpOnly: true, sameSite: "lax", secure: getEnv().APP_URL.startsWith("https://"), path: "/", maxAge: SESSION_MS / 1000 });
}

export async function readAccountCookie(): Promise<string | null> {
  return (await cookies()).get(ACCOUNT_COOKIE)?.value ?? null;
}

export async function clearAccountCookie(): Promise<void> {
  (await cookies()).delete(ACCOUNT_COOKIE);
}

/** Cached per request, so the header and the page can share it. */
export const getCurrentListener = cache(async (): Promise<Listener | null> => {
  const token = await readAccountCookie();
  if (!token) return null;
  const db = await getDb();
  const { items } = await db.stations.list({ perPage: 1 });
  return items[0] ? findListenerBySession(db, items[0].id, token) : null;
});

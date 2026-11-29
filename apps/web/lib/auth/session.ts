import "server-only";
import type { User } from "@auvyra/database";
import { cookies, headers } from "next/headers";
import { cache } from "react";
import { getDb } from "../db";
import { getEnv } from "../env";
import { SESSION_ABSOLUTE_MS, SESSION_COOKIE } from "./constants";
import { hashToken, issueSession, validateSession } from "./session-store";

function cookieOptions() {
  return {
    httpOnly: true,
    sameSite: "lax",
    // Browsers drop Secure cookies on plain http, so this follows APP_URL.
    secure: getEnv().APP_URL.startsWith("https://"),
    path: "/",
  } as const;
}

export async function startSession(userId: string): Promise<void> {
  const db = await getDb();
  const userAgent = (await headers()).get("user-agent");
  const { token } = await issueSession(db, userId, userAgent);
  (await cookies()).set(SESSION_COOKIE, token, {
    ...cookieOptions(),
    maxAge: SESSION_ABSOLUTE_MS / 1000,
  });
}

export async function endSession(): Promise<void> {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) {
    const db = await getDb();
    await db.sessions.deleteByTokenHash(hashToken(token));
  }
  jar.delete(SESSION_COOKIE);
}

export async function getCurrentSessionId(): Promise<string | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const session = await (await getDb()).sessions.findByTokenHash(hashToken(token));
  return session?.id ?? null;
}

/** The authoritative check. Cached per request, so layouts and pages can share it. */
export const getCurrentUser = cache(async (): Promise<User | null> => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  return validateSession(await getDb(), token);
});

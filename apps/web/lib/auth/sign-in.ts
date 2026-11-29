import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import type { DatabaseAdapter, User } from "@auvyra/database";
import { cookies, headers } from "next/headers";
import { after } from "next/server";
import { getEnv } from "../env";
import { recordSignIn } from "../services/security";
import { startSession } from "./session";

const CHALLENGE_COOKIE = "auvyra_2fa";
const CHALLENGE_MS = 10 * 60 * 1000;

/** The last step of every sign-in: a session, a record of it, and an email if the device is new. */
export async function completeSignIn(db: DatabaseAdapter, user: User, method: "password" | "two-factor" | "recovery"): Promise<void> {
  await db.users.update(user.id, { lastLoginAt: new Date() });
  await startSession(user.id);
  const userAgent = (await headers()).get("user-agent");
  // After the reply, so a slow mail server never slows a sign-in.
  after(() => recordSignIn(db, user, userAgent, method).catch(() => undefined));
}

const sign = (userId: string, expires: number) => createHmac("sha256", getEnv().ENCRYPTION_KEY).update(`two-factor-challenge:${userId}:${expires}`).digest("base64url");

/**
 * Between a right password and a right code, the browser holds only this: who is signing in, until when,
 * signed so it cannot be changed. It is not a session and opens nothing else.
 */
export async function startTwoFactorChallenge(userId: string): Promise<void> {
  const expires = Date.now() + CHALLENGE_MS;
  (await cookies()).set(CHALLENGE_COOKIE, `${userId}.${expires}.${sign(userId, expires)}`, {
    httpOnly: true,
    sameSite: "lax",
    secure: getEnv().APP_URL.startsWith("https://"),
    path: "/login",
    maxAge: CHALLENGE_MS / 1000,
  });
}

export async function readTwoFactorChallenge(): Promise<string | null> {
  const value = (await cookies()).get(CHALLENGE_COOKIE)?.value;
  const [userId, expiresText, signature] = value?.split(".") ?? [];
  const expires = Number(expiresText);
  if (!userId || !signature || !Number.isFinite(expires) || expires < Date.now()) return null;
  const expected = Buffer.from(sign(userId, expires));
  const given = Buffer.from(signature);
  return expected.length === given.length && timingSafeEqual(expected, given) ? userId : null;
}

export async function endTwoFactorChallenge(): Promise<void> {
  (await cookies()).delete({ name: CHALLENGE_COOKIE, path: "/login" });
}

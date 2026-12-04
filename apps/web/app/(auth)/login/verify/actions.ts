"use server";

import { redirect } from "next/navigation";
import { after } from "next/server";
import { safeNextPath } from "@/lib/auth/permissions";
import { completeSignIn, endTwoFactorChallenge, readTwoFactorChallenge } from "@/lib/auth/sign-in";
import { getDb } from "@/lib/db";
import { clientAddress, createRateLimiter, isSharedAddress } from "@/lib/rate-limit";
import { recordFailedCode } from "@/lib/services/security";
import { verifySecondFactor } from "@/lib/services/two-factor";

// A six-digit code has a million values. These limits keep guessing hopeless, even over months.
const perAccount = createRateLimiter({ limit: 6, windowMs: 10 * 60 * 1000 });
const perAccountDaily = createRateLimiter({ limit: 30, windowMs: 24 * 60 * 60 * 1000 });
const perAddress = createRateLimiter({ limit: 20, windowMs: 10 * 60 * 1000 });

const EXPIRED = "That sign-in has run out of time. Sign in again.";

export async function verifySignInCode(_previous: { error: string | null }, form: FormData): Promise<{ error: string | null }> {
  const userId = await readTwoFactorChallenge();
  if (!userId) return { error: EXPIRED };
  // Only someone who has just given this account's password gets here, so the account's own limits are
  // what matter. The address limit applies only to a real address, never to everyone at once.
  const address = await clientAddress();
  if ((!isSharedAddress(address) && !perAddress.consume(address).allowed) || !perAccount.consume(userId).allowed || !perAccountDaily.consume(userId).allowed) {
    return { error: "Too many attempts. Wait a few minutes, then try again." };
  }

  const db = await getDb();
  const user = await db.users.findById(userId);
  if (!user || user.status !== "active") {
    await endTwoFactorChallenge();
    return { error: EXPIRED };
  }

  const factor = await verifySecondFactor(db, user.id, form.get("code"));
  if (!factor) {
    after(() => recordFailedCode(db, user).catch(() => undefined));
    return { error: "That code is not right. Use the newest code in your app." };
  }

  perAccount.reset(userId);
  await endTwoFactorChallenge();
  await completeSignIn(db, user, factor === "recovery" ? "recovery" : "two-factor");
  redirect(safeNextPath(form.get("next")));
}

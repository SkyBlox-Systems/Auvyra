"use server";

import { redirect } from "next/navigation";
import { after } from "next/server";
import { safeNextPath } from "@/lib/auth/permissions";
import { authenticate } from "@/lib/auth/session-store";
import { completeSignIn, startTwoFactorChallenge } from "@/lib/auth/sign-in";
import { getDb } from "@/lib/db";
import { clientAddress, createRateLimiter, createSlowdown, isSharedAddress, passwordChecks, pause } from "@/lib/rate-limit";
import { recordFailedSignIn } from "@/lib/services/security";
import { hasTwoFactor } from "@/lib/services/two-factor";

/**
 * Two separate limits. From one address (when a trusted proxy says who visitors are), only so many
 * tries, whichever accounts they're for, so changing the email each time doesn't help. And on one
 * account, from anywhere, guesses are slowed down but never blocked: someone else's failures can't
 * stop the right password working. Every check also queues for the shared password-hashing gate.
 */
const perAddress = createRateLimiter({ limit: 30, windowMs: 15 * 60 * 1000 });
const perAccount = createSlowdown({ after: 5, maxDelayMs: 8000, windowMs: 15 * 60 * 1000 });

export async function signIn(_previous: { error: string | null }, form: FormData): Promise<{ error: string | null }> {
  const email = String(form.get("email") ?? "").trim().toLowerCase().slice(0, 254);
  const password = String(form.get("password") ?? "").slice(0, 128);

  const address = await clientAddress();
  if (!isSharedAddress(address)) {
    const { allowed, retryAfterSeconds } = perAddress.consume(address);
    if (!allowed) return { error: `Too many attempts. Try again in ${Math.ceil(retryAfterSeconds / 60)} minutes.` };
  }
  await pause(perAccount.delayFor(email));

  const db = await getDb();
  const checked = await passwordChecks()(async () => ({ user: await authenticate(db, email, password) }));
  if (!checked) return { error: "Lots of people are signing in right now. Try again in a moment." };
  const { user } = checked;
  if (!user) {
    perAccount.failed(email);
    // After the reply, so how long it takes never shows whether the account exists.
    after(() => recordFailedSignIn(db, email).catch(() => undefined));
    return { error: "That email and password do not match." };
  }

  perAccount.succeeded(email);
  const next = safeNextPath(form.get("next"));
  if (await hasTwoFactor(db, user.id)) {
    await startTwoFactorChallenge(user.id);
    redirect(`/login/verify?next=${encodeURIComponent(next)}`);
  }
  await completeSignIn(db, user, "password");
  redirect(next);
}

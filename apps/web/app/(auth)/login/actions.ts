"use server";

import { redirect } from "next/navigation";
import { after } from "next/server";
import { safeNextPath } from "@/lib/auth/permissions";
import { authenticate } from "@/lib/auth/session-store";
import { completeSignIn, startTwoFactorChallenge } from "@/lib/auth/sign-in";
import { getDb } from "@/lib/db";
import { clientAddress, createRateLimiter } from "@/lib/rate-limit";
import { recordFailedSignIn } from "@/lib/services/security";
import { hasTwoFactor } from "@/lib/services/two-factor";

const limiter = createRateLimiter({ limit: 8, windowMs: 15 * 60 * 1000 });

export async function signIn(_previous: { error: string | null }, form: FormData): Promise<{ error: string | null }> {
  const email = String(form.get("email") ?? "").trim().toLowerCase().slice(0, 254);
  const password = String(form.get("password") ?? "").slice(0, 128);

  const key = `${await clientAddress()}:${email}`;
  const { allowed, retryAfterSeconds } = limiter.consume(key);
  if (!allowed) {
    return { error: `Too many attempts. Try again in ${Math.ceil(retryAfterSeconds / 60)} minutes.` };
  }

  const db = await getDb();
  const user = await authenticate(db, email, password);
  if (!user) {
    // After the reply, so how long it takes never shows whether the account exists.
    after(() => recordFailedSignIn(db, email).catch(() => undefined));
    return { error: "That email and password do not match." };
  }

  limiter.reset(key);
  const next = safeNextPath(form.get("next"));
  if (await hasTwoFactor(db, user.id)) {
    await startTwoFactorChallenge(user.id);
    redirect(`/login/verify?next=${encodeURIComponent(next)}`);
  }
  await completeSignIn(db, user, "password");
  redirect(next);
}

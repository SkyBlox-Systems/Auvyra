"use server";

import { demoLock } from "@/lib/demo/mode";
import { getDb } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { clientAddress, createRateLimiter, isSharedAddress } from "@/lib/rate-limit";
import { recoverOwnerAccount, type RecoveryOutcome } from "@/lib/services/recovery";

const limiter = createRateLimiter({ limit: 5, windowMs: 15 * 60 * 1000 });

export async function recoverOwnerAction(input: { token: string; email: string }): Promise<RecoveryOutcome> {
  const locked = await demoLock();
  if (locked) return locked;
  // The setup token is long and random, so the limit only keeps one visitor from hammering the page. It
  // applies to a real address only: without a trusted proxy everyone shares one, and limiting that
  // would let anyone stop the owner recovering their account.
  const address = await clientAddress();
  if (!isSharedAddress(address) && !limiter.consume(address).allowed) return { ok: false, message: "Too many attempts. Try again in 15 minutes." };
  return recoverOwnerAccount(await getDb(), input, getEnv().SETUP_TOKEN);
}

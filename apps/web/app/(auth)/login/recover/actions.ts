"use server";

import { demoLock } from "@/lib/demo/mode";
import { getDb } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { clientAddress, createRateLimiter } from "@/lib/rate-limit";
import { recoverOwnerAccount, type RecoveryOutcome } from "@/lib/services/recovery";

const limiter = createRateLimiter({ limit: 5, windowMs: 15 * 60 * 1000 });

export async function recoverOwnerAction(input: { token: string; email: string }): Promise<RecoveryOutcome> {
  const locked = demoLock();
  if (locked) return locked;
  if (!limiter.consume(await clientAddress()).allowed) return { ok: false, message: "Too many attempts. Try again in 15 minutes." };
  return recoverOwnerAccount(await getDb(), input, getEnv().SETUP_TOKEN);
}

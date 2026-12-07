"use server";

import { getDb } from "@/lib/db";
import { demoLock } from "@/lib/demo/mode";
import { getEnv } from "@/lib/env";
import type { FormResult } from "@/lib/forms";
import { clientAddress, createRateLimiter } from "@/lib/rate-limit";
import { submitApplication } from "@/lib/services/applications";
import { translated } from "@/lib/i18n/server";

// Without a trusted proxy every visitor shares one key, so that limit has to be looser.
const perVisitor = createRateLimiter({ limit: 3, windowMs: 60 * 60 * 1000 });
const shared = createRateLimiter({ limit: 30, windowMs: 60 * 60 * 1000 });

async function sendApplicationUntranslated(input: unknown): Promise<FormResult> {
  const limiter = getEnv().TRUST_PROXY ? perVisitor : shared;
  if (!limiter.consume(await clientAddress()).allowed) {
    return { ok: false, message: "Too many applications. Please try again later." };
  }
  const db = await getDb();
  const { items } = await db.stations.list({ perPage: 1 });
  if (!items[0]) return { ok: false, message: "This station is not set up yet." };
  return submitApplication(db, items[0].id, input);
}

export async function sendApplication(input: unknown): Promise<FormResult> {
  const locked = await demoLock();
  if (locked) return locked;
  return translated(await sendApplicationUntranslated(input));
}

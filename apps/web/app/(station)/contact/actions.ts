"use server";

import { getDb } from "@/lib/db";
import { demoLock } from "@/lib/demo/mode";
import { getEnv } from "@/lib/env";
import type { FormResult } from "@/lib/forms";
import { clientAddress, createRateLimiter } from "@/lib/rate-limit";
import { submitContact } from "@/lib/services/contact";
import { translated } from "@/lib/i18n/server";

// Without a trusted proxy every visitor shares one key, so that limit has to be looser.
const perVisitor = createRateLimiter({ limit: 5, windowMs: 15 * 60 * 1000 });
const shared = createRateLimiter({ limit: 40, windowMs: 15 * 60 * 1000 });

async function sendContactMessageUntranslated(input: unknown): Promise<FormResult> {
  const limiter = getEnv().TRUST_PROXY ? perVisitor : shared;
  if (!limiter.consume(await clientAddress()).allowed) {
    return { ok: false, message: "Too many messages. Please try again later." };
  }
  const db = await getDb();
  const { items } = await db.stations.list({ perPage: 1 });
  const station = items[0];
  if (!station) return { ok: false, message: "This station is not set up yet." };
  return submitContact(db, station.id, input);
}

export async function sendContactMessage(input: unknown): Promise<FormResult> {
  const locked = await demoLock();
  if (locked) return locked;
  return translated(await sendContactMessageUntranslated(input));
}

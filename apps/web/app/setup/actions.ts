"use server";

import { demoLock, isDemo } from "@/lib/demo/mode";
import { emailSchema, isConflictError, timezoneSchema } from "@auvyra/database";
import { z } from "zod";
import { getDashboardContext, requirePermission } from "@/lib/auth/guards";
import { hashPassword, passwordSchema } from "@/lib/auth/password";
import { startSession } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { fieldErrors, type FormResult } from "@/lib/forms";
import { clientAddress, createRateLimiter, isSharedAddress } from "@/lib/rate-limit";
import { saveBranding } from "@/lib/services/station";
import { runSystemChecks, SETUP_COMPLETE_KEY, tokensMatch, type SystemReport } from "@/lib/setup";
import { toSlug } from "@/lib/slug";

const limiter = createRateLimiter({ limit: 20, windowMs: 15 * 60 * 1000 });
const TOO_MANY = "Too many attempts. Try again in 15 minutes.";

/** Per real address only: the setup token is long and random, and a shared limit would let anyone block setup. */
async function underSetupLimit(): Promise<boolean> {
  const address = await clientAddress();
  return isSharedAddress(address) || limiter.consume(address).allowed;
}

/** Step 1: nothing about this server is revealed until the token is proven. */
export async function checkSetupToken(token: string): Promise<{ ok: false; message: string } | { ok: true; report: SystemReport }> {
  const locked = await demoLock();
  if (locked) return locked;
  if (!(await underSetupLimit())) return { ok: false, message: TOO_MANY };
  const env = getEnv();
  if (!tokensMatch(String(token), env.SETUP_TOKEN)) return { ok: false, message: "That setup token is not correct." };
  const db = await getDb();
  if ((await db.users.count()) > 0) return { ok: false, message: "This Auvyra installation already has an owner." };
  return { ok: true, report: await runSystemChecks(db, env) };
}

const setupSchema = z.object({
  token: z.string().min(1, "Enter the setup token"),
  name: z.string().trim().min(1, "Enter your name").max(120),
  email: emailSchema,
  password: passwordSchema,
  stationName: z.string().trim().min(1, "Enter a station name").max(120),
  description: z.string().trim().max(500),
  timezone: timezoneSchema,
});

export async function createOwner(input: unknown): Promise<FormResult> {
  const locked = await demoLock();
  if (locked) return locked;
  if (!(await underSetupLimit())) return { ok: false, message: TOO_MANY };

  const parsed = setupSchema.safeParse(input);
  if (!parsed.success) return fieldErrors(parsed.error);

  const { token, name, email, password, stationName, description, timezone } = parsed.data;
  if (!tokensMatch(token, getEnv().SETUP_TOKEN)) {
    return { ok: false, fields: { token: "That setup token is not correct." }, message: "That setup token is not correct." };
  }

  const db = await getDb();
  try {
    const owner = await db.users.createFirstOwner({ name, email, passwordHash: await hashPassword(password) });
    const station = await db.stations.create({
      name: stationName,
      slug: toSlug(stationName),
      description: description || null,
      timezone,
    });
    await db.activityLogs.record({
      stationId: station.id,
      actorId: owner.id,
      action: "setup.owner_created",
      summary: `${owner.name} set up ${station.name}`,
    });
    await startSession(owner.id);
  } catch (error) {
    if (isConflictError(error)) return { ok: false, message: "This Auvyra installation already has an owner." };
    throw error;
  }
  return { ok: true };
}

export async function saveSetupBranding(input: unknown): Promise<FormResult> {
  const locked = await demoLock();
  if (locked) return locked;
  const { user, station } = await getDashboardContext();
  return saveBranding({ db: await getDb(), user, station }, input);
}

export async function finishSetup(): Promise<void> {
  if (isDemo()) return;
  const user = await requirePermission("system.manage");
  const { station } = await getDashboardContext();
  const db = await getDb();
  await db.settings.set("global", SETUP_COMPLETE_KEY, true);
  await db.activityLogs.record({
    stationId: station.id,
    actorId: user.id,
    action: "setup.completed",
    summary: `${user.name} finished setting up Auvyra`,
  });
}

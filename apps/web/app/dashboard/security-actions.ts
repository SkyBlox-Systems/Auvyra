"use server";

import { demoLock } from "@/lib/demo/mode";
import { revalidatePath } from "next/cache";
import { renderSVG } from "uqr";
import { requirePermission, requireUser } from "@/lib/auth/guards";
import { getCurrentSessionId } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import type { FormResult } from "@/lib/forms";
import { signOutOtherOwnSessions, signOutOwnSession } from "@/lib/services/security";
import {
  beginTwoFactorSetup,
  confirmTwoFactorSetup,
  disableTwoFactor,
  replaceRecoveryCodes,
  saveSecurityPolicy,
  type RecoveryResult,
  type TwoFactorSetup,
} from "@/lib/services/two-factor";
import { resetUserTwoFactor } from "@/lib/services/users";

// Setting up two-factor sign-in only needs a session, because the team rule can send people here before anything else.
function refreshing<Result extends FormResult>(result: Result, ...paths: string[]): Result {
  if (result.ok) for (const path of paths) revalidatePath(path);
  return result;
}

export type SetupStart = (TwoFactorSetup & { qr: string }) | FormResult;

export async function beginTwoFactorSetupAction(): Promise<SetupStart> {
  const locked = demoLock();
  if (locked) return locked;
  const user = await requireUser();
  const db = await getDb();
  const { items } = await db.stations.list({ perPage: 1 });
  const setup = await beginTwoFactorSetup(db, user, items[0]?.name ?? "Auvyra");
  if ("ok" in setup) return setup;
  // Dark on light whatever the theme, because that is what phone cameras read best.
  const svg = renderSVG(setup.uri, { ecc: "M", border: 2, whiteColor: "#ffffff", blackColor: "#000000" });
  return { ...setup, qr: `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}` };
}

/**
 * No refresh here: the page would swap to its "on" view and lose the recovery codes before anyone saw them.
 * The screen refreshes when they press Done.
 */
export async function confirmTwoFactorSetupAction(input: { code: string; password: string }): Promise<RecoveryResult> {
  const locked = demoLock();
  if (locked) return locked;
  return confirmTwoFactorSetup(await getDb(), await requireUser(), input);
}

export async function disableTwoFactorAction(input: { password: string; code: string }): Promise<FormResult> {
  const locked = demoLock();
  if (locked) return locked;
  return refreshing(await disableTwoFactor(await getDb(), await requireUser(), input), "/dashboard/account");
}

export async function replaceRecoveryCodesAction(code: string): Promise<RecoveryResult> {
  const locked = demoLock();
  if (locked) return locked;
  return refreshing(await replaceRecoveryCodes(await getDb(), await requireUser(), code), "/dashboard/account");
}

export async function signOutDeviceAction(sessionId: string): Promise<FormResult> {
  const user = await requireUser();
  return refreshing(await signOutOwnSession(await getDb(), user, sessionId, await getCurrentSessionId()), "/dashboard/account");
}

export async function signOutOtherDevicesAction(): Promise<FormResult> {
  const locked = demoLock();
  if (locked) return locked;
  const user = await requireUser();
  return refreshing(await signOutOtherOwnSessions(await getDb(), user, await getCurrentSessionId()), "/dashboard/account");
}

export async function saveSecurityPolicyAction(input: unknown): Promise<FormResult> {
  const locked = demoLock();
  if (locked) return locked;
  const user = await requirePermission("system.manage");
  return refreshing(await saveSecurityPolicy(await getDb(), user, input), "/dashboard/system");
}

export async function resetUserTwoFactorAction(id: string): Promise<FormResult> {
  const locked = demoLock();
  if (locked) return locked;
  const user = await requirePermission("users.manage");
  return refreshing(await resetUserTwoFactor({ db: await getDb(), user }, id), "/dashboard/users");
}

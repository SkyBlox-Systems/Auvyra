"use server";

import { demoLock } from "@/lib/demo/mode";
import { revalidatePath } from "next/cache";
import { getDashboardContext, requirePermission } from "@/lib/auth/guards";
import { getDb } from "@/lib/db";
import type { FormResult } from "@/lib/forms";
import { checkForUpdate, moveToPublic, requestUpdate, saveUpdateConfig } from "@/lib/services/updates";

export async function saveUpdateConfigAction(input: unknown): Promise<FormResult> {
  const locked = await demoLock();
  if (locked) return locked;
  const user = await requirePermission("system.manage");
  const { station } = await getDashboardContext();
  const result = await saveUpdateConfig({ db: await getDb(), user, stationId: station.id }, input);
  if (result.ok) revalidatePath("/dashboard/updates");
  return result;
}

export async function checkForUpdateAction(): Promise<FormResult> {
  // Visitors to the demo could otherwise make it ask auvyra.org as often as they liked.
  const locked = await demoLock();
  if (locked) return locked;
  await requirePermission("system.manage");
  const state = await checkForUpdate(await getDb());
  revalidatePath("/dashboard/updates");
  return state.checkError ? { ok: false, message: state.checkError } : { ok: true, message: "Checked just now." };
}

export async function moveToPublicAction(): Promise<FormResult> {
  const locked = await demoLock();
  if (locked) return locked;
  const user = await requirePermission("system.manage");
  const { station } = await getDashboardContext();
  const result = await moveToPublic({ db: await getDb(), stationId: station.id, user });
  revalidatePath("/dashboard", "layout");
  return result;
}

export async function updateNowAction(): Promise<FormResult> {
  const locked = await demoLock();
  if (locked) return locked;
  const user = await requirePermission("system.manage");
  const { station } = await getDashboardContext();
  const result = await requestUpdate({ db: await getDb(), stationId: station.id, user });
  revalidatePath("/dashboard/updates");
  return result;
}

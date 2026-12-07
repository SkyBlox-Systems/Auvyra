"use server";

import { revalidatePath } from "next/cache";
import { getDashboardContext } from "@/lib/auth/guards";
import { getDb } from "@/lib/db";
import { demoLock } from "@/lib/demo/mode";
import { getEnv } from "@/lib/env";
import type { FormResult } from "@/lib/forms";
import { backupNow, deleteBackup, saveBackupSettings } from "@/lib/services/backups";
import { dismissChecklist } from "@/lib/services/launch-checklist";

async function context() {
  const { user, station } = await getDashboardContext();
  return { db: await getDb(), user, station };
}

function refreshing(result: FormResult): FormResult {
  if (result.ok) revalidatePath("/dashboard", "layout");
  return result;
}

export async function saveBackupSettingsAction(input: unknown) {
  const locked = await demoLock();
  if (locked) return locked;
  return refreshing(await saveBackupSettings(await context(), input));
}

export async function backupNowAction() {
  const locked = await demoLock();
  if (locked) return locked;
  return refreshing(await backupNow(await context(), getEnv().APP_URL));
}

export async function dismissChecklistAction() {
  const { db, user, station } = await context();
  return refreshing(await dismissChecklist(db, user, station.id));
}

export async function deleteBackupAction(name: string) {
  const locked = await demoLock();
  if (locked) return locked;
  return refreshing(await deleteBackup(await context(), String(name)));
}

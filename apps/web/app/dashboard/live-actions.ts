"use server";

import { revalidatePath } from "next/cache";
import { getDashboardContext } from "@/lib/auth/guards";
import { getDb } from "@/lib/db";
import { demoLock } from "@/lib/demo/mode";
import type { FormResult } from "@/lib/forms";
import { removeLiveAccount, saveLiveConfig } from "@/lib/services/live";

async function context() {
  const { user, station } = await getDashboardContext();
  return { db: await getDb(), user, station };
}

function refreshing(result: FormResult): FormResult {
  if (result.ok) revalidatePath("/dashboard", "layout");
  return result;
}

export async function saveLiveConfigAction(input: unknown) {
  const locked = await demoLock();
  if (locked) return locked;
  return refreshing(await saveLiveConfig(await context(), input));
}

export async function removeLiveAccountAction(userId: string) {
  const locked = await demoLock();
  if (locked) return locked;
  return refreshing(await removeLiveAccount(await context(), String(userId)));
}

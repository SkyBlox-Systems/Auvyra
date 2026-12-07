"use server";

import { revalidatePath } from "next/cache";
import { getDashboardContext } from "@/lib/auth/guards";
import { getDb } from "@/lib/db";
import { demoLock } from "@/lib/demo/mode";
import type { FormResult } from "@/lib/forms";
import { addAnnouncement, deleteAnnouncement, saveSeasonal } from "@/lib/services/seasonal";

async function context() {
  const { user, station } = await getDashboardContext();
  return { db: await getDb(), user, station };
}

/** Only the dashboard: station pages render fresh on every request. */
function refreshing(result: FormResult): FormResult {
  if (result.ok) revalidatePath("/dashboard", "layout");
  return result;
}

export async function saveSeasonalAction(input: unknown) {
  const locked = await demoLock();
  if (locked) return locked;
  return refreshing(await saveSeasonal(await context(), input));
}

export async function addAnnouncementAction(input: unknown) {
  const locked = await demoLock();
  if (locked) return locked;
  return refreshing(await addAnnouncement(await context(), input));
}

export async function deleteAnnouncementAction(id: string) {
  const locked = await demoLock();
  if (locked) return locked;
  return refreshing(await deleteAnnouncement(await context(), String(id)));
}

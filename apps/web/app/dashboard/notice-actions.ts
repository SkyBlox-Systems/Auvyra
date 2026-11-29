"use server";

import { revalidatePath } from "next/cache";
import { getDashboardContext } from "@/lib/auth/guards";
import { getDb } from "@/lib/db";
import type { FormResult } from "@/lib/forms";
import { deleteNotice, dismissNotice, saveNotice } from "@/lib/services/notices";

async function context() {
  const { user, station } = await getDashboardContext();
  return { db: await getDb(), user, stationId: station.id };
}

function refreshing(result: FormResult): FormResult {
  if (result.ok) revalidatePath("/dashboard/notices");
  return result;
}

export async function saveNoticeAction(id: string | null, input: unknown) {
  return refreshing(await saveNotice(await context(), id, input));
}

export async function deleteNoticeAction(id: string) {
  return refreshing(await deleteNotice(await context(), String(id)));
}

export async function dismissNoticeAction(id: string): Promise<FormResult> {
  const { db, user } = await context();
  await dismissNotice(db, user, String(id));
  revalidatePath("/dashboard");
  return { ok: true };
}

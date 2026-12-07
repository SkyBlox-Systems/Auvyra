"use server";

import { revalidatePath } from "next/cache";
import { getDashboardContext } from "@/lib/auth/guards";
import { getDb } from "@/lib/db";
import { demoLock } from "@/lib/demo/mode";
import type { FormResult } from "@/lib/forms";
import { setRecordingHidden } from "@/lib/services/listen-again";

/** Hides a recording from Listen again, or shows it again. */
export async function setRecordingHiddenAction(id: unknown, hide: unknown): Promise<FormResult> {
  const locked = await demoLock();
  if (locked) return locked;
  const { user, station } = await getDashboardContext();
  const result = await setRecordingHidden({ db: await getDb(), user, stationId: station.id }, id, hide === true);
  if (result.ok) revalidatePath("/listen-again");
  return result;
}

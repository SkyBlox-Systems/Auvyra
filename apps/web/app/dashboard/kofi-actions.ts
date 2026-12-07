"use server";

import { revalidatePath } from "next/cache";
import { getDashboardContext } from "@/lib/auth/guards";
import { getDb } from "@/lib/db";
import { demoLock } from "@/lib/demo/mode";
import type { FormResult } from "@/lib/forms";
import { setKofiShown } from "@/lib/services/kofi";

export async function setKofiShownAction(shown: boolean): Promise<FormResult> {
  const locked = await demoLock();
  if (locked) return locked;
  const { user, station } = await getDashboardContext();
  const result = await setKofiShown({ db: await getDb(), user, stationId: station.id }, shown === true);
  if (result.ok) revalidatePath("/dashboard", "layout");
  return result;
}

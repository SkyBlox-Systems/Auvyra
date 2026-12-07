"use server";

import { revalidatePath } from "next/cache";
import { getDashboardContext } from "@/lib/auth/guards";
import { getDb } from "@/lib/db";
import { demoLock } from "@/lib/demo/mode";
import type { FormResult } from "@/lib/forms";
import { savePromotions } from "@/lib/services/promotions";

/** Saves the station's promotions and sends them to auvyra.org. */
export async function savePromotionsAction(input: unknown): Promise<FormResult> {
  // The demo's visitors would be putting posts on auvyra.org under the demo's name.
  const locked = await demoLock();
  if (locked) return locked;
  const { user, station } = await getDashboardContext();
  const result = await savePromotions({ db: await getDb(), user, stationId: station.id }, input);
  revalidatePath("/dashboard/promotions");
  return result;
}

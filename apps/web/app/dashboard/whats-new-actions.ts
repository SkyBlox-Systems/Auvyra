"use server";

import { revalidatePath } from "next/cache";
import { getDashboardContext } from "@/lib/auth/guards";
import { getDb } from "@/lib/db";
import type { FormResult } from "@/lib/forms";
import { markWhatsNewSeen } from "@/lib/services/whats-new";

/** Hides the "Auvyra was updated" notice for this person until the next update. */
export async function dismissWhatsNewAction(): Promise<FormResult> {
  const { user } = await getDashboardContext();
  await markWhatsNewSeen(await getDb(), user);
  revalidatePath("/dashboard", "layout");
  return { ok: true };
}

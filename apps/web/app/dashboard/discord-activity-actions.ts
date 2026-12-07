"use server";

import { demoLock } from "@/lib/demo/mode";
import { revalidatePath } from "next/cache";
import { getDashboardContext, requirePermission } from "@/lib/auth/guards";
import { getDb } from "@/lib/db";
import type { FormResult } from "@/lib/forms";
import { saveDiscordActivity } from "@/lib/services/discord-activity";

export async function saveDiscordActivityAction(input: unknown): Promise<FormResult> {
  const locked = await demoLock();
  if (locked) return locked;
  const user = await requirePermission("integrations.manage");
  const { station } = await getDashboardContext();
  const result = await saveDiscordActivity({ db: await getDb(), user, stationId: station.id }, input);
  if (result.ok) revalidatePath("/dashboard/integrations");
  return result;
}

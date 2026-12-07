"use server";

import { revalidatePath } from "next/cache";
import { getDashboardContext, requirePermission } from "@/lib/auth/guards";
import { getDb } from "@/lib/db";
import { demoLock } from "@/lib/demo/mode";
import type { FormResult } from "@/lib/forms";
import { saveDiscordBot } from "@/lib/services/discord-bot";

export async function saveDiscordBotAction(input: unknown): Promise<FormResult> {
  const locked = await demoLock();
  if (locked) return locked;
  const user = await requirePermission("integrations.manage");
  const { station } = await getDashboardContext();
  const result = await saveDiscordBot({ db: await getDb(), user, stationId: station.id }, input);
  if (result.ok) revalidatePath("/dashboard/integrations");
  return result;
}

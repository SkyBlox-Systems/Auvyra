"use server";

import { revalidatePath } from "next/cache";
import { getDashboardContext } from "@/lib/auth/guards";
import { can } from "@/lib/auth/permissions";
import { APP_OPTIONS_KEY, appOptionsSchema } from "@/lib/app-options";
import { getDb } from "@/lib/db";
import { demoLock } from "@/lib/demo/mode";
import { fieldErrors, type FormResult } from "@/lib/forms";

/** How the listener app looks for this station. Whoever may change the website's look may change this. */
export async function saveAppOptionsAction(input: unknown): Promise<FormResult> {
  const locked = await demoLock();
  if (locked) return locked;
  const { user, station } = await getDashboardContext();
  if (!can(user.role, "appearance.manage")) return { ok: false, message: "You do not have permission to change how the app looks." };
  const parsed = appOptionsSchema.safeParse(input);
  if (!parsed.success) return fieldErrors(parsed.error);
  const db = await getDb();
  await db.settings.set(station.id, APP_OPTIONS_KEY, parsed.data);
  await db.activityLogs.record({ stationId: station.id, actorId: user.id, action: "app.settings_updated", summary: `${user.name} changed how the listener app looks` });
  revalidatePath("/dashboard/app");
  return { ok: true, message: "App settings saved. Listeners see them the next time they open the app." };
}

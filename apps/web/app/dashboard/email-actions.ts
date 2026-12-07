"use server";

import { demoLock } from "@/lib/demo/mode";
import { revalidatePath } from "next/cache";
import { getDashboardContext } from "@/lib/auth/guards";
import { getDb } from "@/lib/db";
import type { FormResult } from "@/lib/forms";
import { deleteCampaign, removeEmailSettings, saveCampaign, saveEmailSettings, sendCampaign, sendCampaignTest, sendTestEmail } from "@/lib/services/email";
import { markNotificationsRead, saveEmailPreferences } from "@/lib/services/notifications";
import { removeListener, setListenerStatus } from "@/lib/services/accounts";

async function context() {
  const { user, station } = await getDashboardContext();
  return { db: await getDb(), user, station, stationId: station.id };
}

function refreshing(path: string, result: FormResult): FormResult {
  if (result.ok) revalidatePath(path);
  return result;
}

export async function saveEmailSettingsAction(input: unknown) {
  const locked = await demoLock();
  if (locked) return locked;
  return refreshing("/dashboard/integrations", await saveEmailSettings(await context(), input));
}

export async function removeEmailSettingsAction() {
  const locked = await demoLock();
  if (locked) return locked;
  return refreshing("/dashboard/integrations", await removeEmailSettings(await context()));
}

export async function sendTestEmailAction() {
  const locked = await demoLock();
  if (locked) return locked;
  return refreshing("/dashboard/integrations", await sendTestEmail(await context()));
}

export async function saveCampaignAction(id: string | null, input: unknown) {
  return saveCampaign(await context(), id, input);
}

export async function sendCampaignTestAction(id: string) {
  const locked = await demoLock();
  if (locked) return locked;
  return sendCampaignTest(await context(), id);
}

export async function sendCampaignAction(id: string) {
  const locked = await demoLock();
  if (locked) return locked;
  return refreshing("/dashboard/newsletter", await sendCampaign(await context(), id));
}

export async function deleteCampaignAction(id: string) {
  return refreshing("/dashboard/newsletter", await deleteCampaign(await context(), id));
}

export async function markNotificationsReadAction(): Promise<void> {
  const { db, user } = await context();
  await markNotificationsRead(db, user.id);
}

export async function saveEmailPreferencesAction(input: unknown) {
  const { db, user } = await context();
  return saveEmailPreferences(db, user, input);
}

export async function setListenerStatusAction(id: string, status: "active" | "disabled") {
  return refreshing("/dashboard/listeners", await setListenerStatus(await context(), id, status === "disabled" ? "disabled" : "active"));
}

export async function removeListenerAction(id: string) {
  return refreshing("/dashboard/listeners", await removeListener(await context(), id));
}

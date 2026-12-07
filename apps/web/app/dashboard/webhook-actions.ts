"use server";

import { demoLock } from "@/lib/demo/mode";
import { revalidatePath } from "next/cache";
import { getDashboardContext } from "@/lib/auth/guards";
import { getDb } from "@/lib/db";
import type { FormResult } from "@/lib/forms";
import { removeWebhook, saveWebhook, testWebhook } from "@/lib/services/webhooks";

async function context() {
  const { user, station } = await getDashboardContext();
  return { db: await getDb(), user, station };
}

function refreshing(result: FormResult): FormResult {
  if (result.ok) revalidatePath("/dashboard/integrations");
  return result;
}

export async function saveWebhookAction(input: unknown) {
  const locked = await demoLock();
  if (locked) return locked;
  return refreshing(await saveWebhook(await context(), input));
}

export async function removeWebhookAction(id: string) {
  const locked = await demoLock();
  if (locked) return locked;
  return refreshing(await removeWebhook(await context(), String(id)));
}

export async function testWebhookAction(id: string) {
  const locked = await demoLock();
  if (locked) return locked;
  return testWebhook(await context(), String(id));
}

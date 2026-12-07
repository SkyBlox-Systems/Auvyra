"use server";

import { revalidatePath } from "next/cache";
import { getDashboardContext } from "@/lib/auth/guards";
import { getDb } from "@/lib/db";
import { demoLock } from "@/lib/demo/mode";
import type { FormResult } from "@/lib/forms";
import { moveUploadsToBucket } from "@/lib/services/media";
import { forgetStorage, saveStorage, testStorage } from "@/lib/services/storage";

async function context() {
  const { user, station } = await getDashboardContext();
  return { db: await getDb(), user, stationId: station.id };
}

function refreshing(result: FormResult): FormResult {
  if (result.ok) revalidatePath("/dashboard", "layout");
  return result;
}

export async function saveStorageAction(input: unknown): Promise<FormResult> {
  const locked = await demoLock();
  if (locked) return locked;
  return refreshing(await saveStorage(await context(), input));
}

export async function testStorageAction(input: unknown): Promise<FormResult> {
  const locked = await demoLock();
  if (locked) return locked;
  return testStorage(await context(), input);
}

export async function forgetStorageAction(): Promise<FormResult> {
  const locked = await demoLock();
  if (locked) return locked;
  return refreshing(await forgetStorage(await context()));
}

export async function moveUploadsAction(): Promise<FormResult> {
  const locked = await demoLock();
  if (locked) return locked;
  return refreshing(await moveUploadsToBucket(await context()));
}

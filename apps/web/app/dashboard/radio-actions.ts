"use server";

import { demoLock, demoSafe } from "@/lib/demo/mode";
import { revalidatePath } from "next/cache";
import { getDashboardContext } from "@/lib/auth/guards";
import { getDb } from "@/lib/db";
import type { FormResult } from "@/lib/forms";
import { MAX_UPLOAD_BYTES } from "@/lib/services/media";
import { deletePresenter, saveOwnProfile, savePresenter, uploadPresenterPhoto } from "@/lib/services/presenters";
import { deleteShow, saveShow } from "@/lib/services/shows";
import { saveStation } from "@/lib/services/station";

async function context() {
  const { user, station } = await getDashboardContext();
  return { db: await getDb(), user, station, stationId: station.id };
}

function refreshing(result: FormResult): FormResult {
  if (result.ok) revalidatePath("/dashboard", "layout");
  return result;
}

export async function savePresenterAction(id: string | null, input: unknown) {
  return refreshing(await savePresenter(await context(), id, await demoSafe(input)));
}

export async function saveMyPresenterProfileAction(input: unknown) {
  return refreshing(await saveOwnProfile(await context(), await demoSafe(input)));
}

/** A presenter's picture: "mine" from their own profile page, "any" from the presenter editor. Answers with the image's ID. */
export async function uploadPresenterPhotoAction(whose: "mine" | "any", form: FormData): Promise<FormResult> {
  const locked = await demoLock();
  if (locked) return locked;
  const file = form.get("file");
  if (!(file instanceof File)) return { ok: false, message: "Choose a picture first." };
  if (file.size > MAX_UPLOAD_BYTES) return { ok: false, message: "Pictures can be 10 MB at most." };
  return uploadPresenterPhoto(await context(), whose === "mine" ? "mine" : "any", { name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) });
}

export async function deletePresenterAction(id: string) {
  return refreshing(await deletePresenter(await context(), id));
}

export async function saveShowAction(id: string | null, input: unknown) {
  return refreshing(await saveShow(await context(), id, await demoSafe(input)));
}

export async function deleteShowAction(id: string) {
  return refreshing(await deleteShow(await context(), id));
}

export async function saveStationAction(input: unknown) {
  return refreshing(await saveStation(await context(), await demoSafe(input)));
}

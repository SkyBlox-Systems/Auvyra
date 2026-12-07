"use server";

import { demoLock, demoSafe } from "@/lib/demo/mode";
import { revalidatePath } from "next/cache";
import { getDashboardContext } from "@/lib/auth/guards";
import { can } from "@/lib/auth/permissions";
import { getDb } from "@/lib/db";
import type { FormResult } from "@/lib/forms";
import { deleteContact, setContactStatus } from "@/lib/services/contact";
import { createSitePage, discardDraft, listVersions, loadVersion, saveAppearance, saveDraft, setSitePageLive } from "@/lib/services/site";
import { saveSystemSettings } from "@/lib/services/system";

async function context() {
  const { user, station } = await getDashboardContext();
  return { db: await getDb(), user, station, stationId: station.id };
}

/**
 * Only the dashboard: station pages render fresh on every request. Revalidating
 * "/" would also discard prerendered pages such as /docs, whose sources are not
 * in the production image.
 */
function refreshing<Result extends FormResult>(result: Result): Result {
  if (result.ok) revalidatePath("/dashboard", "layout");
  return result;
}

export async function saveAppearanceAction(input: unknown) {
  return refreshing(await saveAppearance(await context(), await demoSafe(input)));
}

export async function saveDraftAction(input: unknown) {
  return saveDraft(await context(), await demoSafe(input));
}

export async function discardDraftAction() {
  return discardDraft(await context());
}

export async function saveSystemSettingsAction(input: unknown) {
  const locked = await demoLock();
  if (locked) return locked;
  return refreshing(await saveSystemSettings(await context(), input));
}

export async function listVersionsAction() {
  return listVersions(await context());
}

export async function loadVersionAction(id: string) {
  return loadVersion(await context(), id);
}

export async function createSitePageAction(title: unknown) {
  return refreshing(await createSitePage(await context(), title));
}

export async function setSitePageLiveAction(id: string, live: boolean) {
  return refreshing(await setSitePageLive(await context(), id, live === true));
}

const MEDIA_PER_PAGE = 24;

/** For the image picker. Addresses stay relative, so a design keeps working if the site moves. */
export async function listMediaAction(page: number) {
  const { db, user, stationId } = await context();
  if (!can(user.role, "appearance.manage") && !can(user.role, "content.write")) return { items: [], totalPages: 1 };
  const result = await db.mediaAssets.list(stationId, { page: Math.max(1, Math.floor(Number(page)) || 1), perPage: MEDIA_PER_PAGE });
  return { items: result.items.map((asset) => ({ id: asset.id, fileName: asset.fileName, url: `/media/${asset.id}` })), totalPages: result.totalPages };
}

export async function setContactStatusAction(id: string, status: unknown) {
  return setContactStatus(await context(), id, status);
}

export async function deleteContactAction(id: string) {
  return deleteContact(await context(), id);
}

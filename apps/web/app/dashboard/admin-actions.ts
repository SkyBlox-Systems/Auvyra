"use server";

import { demoLock } from "@/lib/demo/mode";
import { revalidatePath } from "next/cache";
import { getDashboardContext, requirePermission, requireUser } from "@/lib/auth/guards";
import { getCurrentSessionId, startSession } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { checkSucceeded, mayCheck, TOO_MANY_CHECKS } from "@/lib/session-checks";
import type { FormResult } from "@/lib/forms";
import { addApplicationNote, deleteApplication, saveApplicationsConfig, setApplicationStatus } from "@/lib/services/applications";
import { deleteMedia, MAX_UPLOAD_BYTES, uploadMedia } from "@/lib/services/media";
import { clearRequests, controlStation, removeQueueItem, removeRequest, togglePlaylist } from "@/lib/services/radio";
import { changeOwnPassword, createUser, deleteUser, resetUserPassword, setUserEnabled, setUserRole, type UserResult } from "@/lib/services/users";

async function context() {
  const { user, station } = await getDashboardContext();
  return { db: await getDb(), user, stationId: station.id };
}

/** Each action refreshes the screen it came from when it succeeds. */
function refreshing<Result extends FormResult>(path: string, result: Result): Result {
  if (result.ok) revalidatePath(path);
  return result;
}

export async function createUserAction(input: unknown): Promise<UserResult> {
  const locked = await demoLock();
  if (locked) return locked;
  return refreshing("/dashboard/users", await createUser(await context(), input));
}
export async function setUserRoleAction(id: string, role: unknown) {
  const locked = await demoLock();
  if (locked) return locked;
  return refreshing("/dashboard/users", await setUserRole(await context(), id, role));
}
export async function setUserEnabledAction(id: string, enabled: boolean) {
  const locked = await demoLock();
  if (locked) return locked;
  return refreshing("/dashboard/users", await setUserEnabled(await context(), id, Boolean(enabled)));
}
export async function resetUserPasswordAction(id: string): Promise<UserResult> {
  const locked = await demoLock();
  if (locked) return locked;
  return resetUserPassword(await context(), id);
}
export async function deleteUserAction(id: string) {
  const locked = await demoLock();
  if (locked) return locked;
  return refreshing("/dashboard/users", await deleteUser(await context(), id));
}

export async function changePasswordAction(input: unknown): Promise<FormResult> {
  const locked = await demoLock();
  if (locked) return locked;
  const user = await requireUser();
  if (!mayCheck(user.id)) return TOO_MANY_CHECKS;
  const result = await changeOwnPassword({ db: await getDb(), user }, input);
  // Every session was revoked, so this device needs a new one to stay signed in.
  if (result.ok) {
    checkSucceeded(user.id);
    await startSession(user.id);
  }
  return result;
}

export async function uploadMediaAction(form: FormData): Promise<FormResult> {
  const locked = await demoLock();
  if (locked) return locked;
  const file = form.get("file");
  if (!(file instanceof File)) return { ok: false, message: "Choose a file first." };
  if (file.size > MAX_UPLOAD_BYTES) return { ok: false, message: "Images can be 10 MB at most." };
  const bytes = new Uint8Array(await file.arrayBuffer());
  return refreshing("/dashboard/media", await uploadMedia(await context(), { name: file.name, bytes }));
}
export async function deleteMediaAction(id: string) {
  return refreshing("/dashboard/media", await deleteMedia(await context(), id));
}

export async function setApplicationStatusAction(id: string, status: unknown) {
  return refreshing(`/dashboard/applications/${id}`, await setApplicationStatus(await context(), id, status));
}
export async function addApplicationNoteAction(id: string, body: unknown) {
  return refreshing(`/dashboard/applications/${id}`, await addApplicationNote(await context(), id, body));
}
export async function deleteApplicationAction(id: string) {
  return refreshing("/dashboard/applications", await deleteApplication(await context(), id));
}
export async function saveApplicationsConfigAction(input: unknown) {
  return refreshing("/dashboard/applications", await saveApplicationsConfig(await context(), input));
}

export async function controlStationAction(action: unknown) {
  const locked = await demoLock();
  if (locked) return locked;
  const { user, stationId } = await context();
  return refreshing("/dashboard/autodj", await controlStation(user, stationId, action));
}
export async function removeQueueItemAction(id: number) {
  const locked = await demoLock();
  if (locked) return locked;
  const { user, stationId } = await context();
  return refreshing("/dashboard/autodj", await removeQueueItem(user, stationId, id));
}
export async function togglePlaylistAction(id: number) {
  const locked = await demoLock();
  if (locked) return locked;
  const { user, stationId } = await context();
  return refreshing("/dashboard/playlists", await togglePlaylist(user, stationId, id));
}
export async function removeRequestAction(id: number) {
  const locked = await demoLock();
  if (locked) return locked;
  const { user, stationId } = await context();
  return refreshing("/dashboard/requests", await removeRequest(user, stationId, id));
}
export async function clearRequestsAction() {
  const locked = await demoLock();
  if (locked) return locked;
  const { user, stationId } = await context();
  return refreshing("/dashboard/requests", await clearRequests(user, stationId));
}

const DAY_MS = 24 * 60 * 60 * 1000;

export async function signOutOtherSessionsAction(): Promise<FormResult> {
  const locked = await demoLock();
  if (locked) return locked;
  await requirePermission("system.manage");
  const sessionId = await getCurrentSessionId();
  if (!sessionId) return { ok: false, message: "Your session could not be found." };
  const removed = await (await getDb()).sessions.deleteAllExcept(sessionId);
  return { ok: true, message: `Signed out ${removed} other ${removed === 1 ? "session" : "sessions"}.` };
}

export async function pruneActivityAction(): Promise<FormResult> {
  await requirePermission("system.manage");
  const removed = await (await getDb()).activityLogs.deleteOlderThan(new Date(Date.now() - 90 * DAY_MS));
  revalidatePath("/dashboard/system");
  return { ok: true, message: `Removed ${removed} old ${removed === 1 ? "entry" : "entries"}.` };
}

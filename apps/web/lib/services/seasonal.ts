import { randomUUID } from "node:crypto";
import type { DatabaseAdapter, Station, User } from "@auvyra/database";
import { ANNOUNCEMENTS_KEY, announcementInput, loadAnnouncements, MOST_ANNOUNCEMENTS } from "../announcements";
import { can } from "../auth/permissions";
import { fieldErrors, type FormResult } from "../forms";
import { SEASONAL_KEY, seasonalSchema } from "../seasonal";

interface Context {
  db: DatabaseAdapter;
  user: User;
  station: Station;
}

export async function saveSeasonal({ db, user, station }: Context, input: unknown): Promise<FormResult> {
  if (!can(user.role, "appearance.manage")) return { ok: false, message: "You do not have permission to change how the website looks." };
  const parsed = seasonalSchema.safeParse(input);
  if (!parsed.success) return fieldErrors(parsed.error);
  await db.settings.set(station.id, SEASONAL_KEY, parsed.data);
  await db.activityLogs.record({
    stationId: station.id,
    actorId: user.id,
    action: "site.seasonal_updated",
    summary: `${user.name} ${parsed.data.enabled ? "updated" : "switched off"} the seasonal theme`,
  });
  return { ok: true, message: parsed.data.enabled ? "Seasonal theme saved." : "Seasonal theme saved. It is switched off." };
}

const DENIED: FormResult = { ok: false, message: "You do not have permission to post announcements." };

export async function addAnnouncement({ db, user, station }: Context, input: unknown): Promise<FormResult> {
  if (!can(user.role, "station.manage")) return DENIED;
  const parsed = announcementInput.safeParse(input);
  if (!parsed.success) return fieldErrors(parsed.error);
  const current = await loadAnnouncements(db, station.id);
  if (current.length >= MOST_ANNOUNCEMENTS) return { ok: false, message: `You can keep ${MOST_ANNOUNCEMENTS} announcements. Delete an old one first.` };
  const id = randomUUID();
  await db.settings.set(station.id, ANNOUNCEMENTS_KEY, [{ ...parsed.data, id }, ...current]);
  await db.activityLogs.record({
    stationId: station.id,
    actorId: user.id,
    action: "site.announcement_added",
    summary: `${user.name} ${parsed.data.startsAt ? "scheduled" : "posted"} an announcement for ${parsed.data.audience === "team" ? "the team" : "visitors"}`,
  });
  return { ok: true, id, message: parsed.data.startsAt && new Date(parsed.data.startsAt) > new Date() ? "Announcement scheduled." : "Announcement posted." };
}

export async function deleteAnnouncement({ db, user, station }: Context, id: string): Promise<FormResult> {
  if (!can(user.role, "station.manage")) return DENIED;
  const current = await loadAnnouncements(db, station.id);
  const remaining = current.filter((item) => item.id !== id);
  if (remaining.length === current.length) return { ok: false, message: "That announcement no longer exists." };
  await db.settings.set(station.id, ANNOUNCEMENTS_KEY, remaining);
  return { ok: true };
}

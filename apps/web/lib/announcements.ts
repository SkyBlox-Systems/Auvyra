import type { DatabaseAdapter } from "@auvyra/database";
import { z } from "zod";
import { optionalHref } from "./site-config";

export const ANNOUNCEMENTS_KEY = "site.announcements";
export const MOST_ANNOUNCEMENTS = 20;

// The announcement form runs in the browser, so this file can only import database types.
const moment = z.union([z.literal(""), z.iso.datetime({ offset: true })]);

export const ANNOUNCEMENT_AUDIENCES = { visitors: "Visitors, as a banner on the website", team: "The team, at the top of the dashboard" } as const;

export const announcementInput = z
  .object({
    text: z.string().trim().min(1, "Write the announcement").max(200),
    /** Optional. Makes the whole banner a link. */
    href: optionalHref.default(""),
    audience: z.enum(["visitors", "team"]).default("visitors"),
    /** Optional. Empty means straight away. */
    startsAt: moment.default(""),
    /** Optional. Empty means until it is deleted. */
    endsAt: moment.default(""),
  })
  .refine((value) => !value.startsAt || !value.endsAt || value.endsAt > value.startsAt, { path: ["endsAt"], message: "Finish after it starts" });

const announcementSchema = announcementInput.safeExtend({ id: z.string().min(1).max(40) });

export type Announcement = z.infer<typeof announcementSchema>;

export type AnnouncementStatus = "scheduled" | "showing" | "finished";

export function announcementStatus(announcement: Pick<Announcement, "startsAt" | "endsAt">, now = new Date()): AnnouncementStatus {
  if (announcement.startsAt && new Date(announcement.startsAt) > now) return "scheduled";
  if (announcement.endsAt && new Date(announcement.endsAt) <= now) return "finished";
  return "showing";
}

/** One bad entry is dropped by itself, so it cannot hide the others. */
export async function loadAnnouncements(db: DatabaseAdapter, stationId: string): Promise<Announcement[]> {
  const saved = await db.settings.get(stationId, ANNOUNCEMENTS_KEY);
  if (!Array.isArray(saved?.value)) return [];
  return saved.value.flatMap((item) => {
    const parsed = announcementSchema.safeParse(item);
    return parsed.success ? [parsed.data] : [];
  });
}

/** What one audience should see at this moment. */
export function showingNow(announcements: Announcement[], audience: Announcement["audience"], now = new Date()): Announcement[] {
  return announcements.filter((item) => item.audience === audience && announcementStatus(item, now) === "showing");
}

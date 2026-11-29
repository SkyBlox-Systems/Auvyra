import type { DatabaseAdapter, Station, StationRecord, User, UserRole } from "@auvyra/database";
import { z } from "zod";
import { can, type Permission } from "../auth/permissions";
import type { FormResult } from "../forms";
import { queueEmail, renderEmail, siteLink } from "./email";

/** What can raise an alert, and who may see it. Someone who cannot open the page is not told. */
export const NOTIFICATION_KINDS = {
  message: { label: "New contact messages", permission: "contact.review" },
  application: { label: "New applications", permission: "applications.review" },
  shoutout: { label: "Shoutouts waiting for approval", permission: "community.moderate" },
  comment: { label: "Comments waiting for approval", permission: "community.moderate" },
  listener: { label: "New listener accounts", permission: "community.manage" },
  air: { label: "The station going off air", permission: "radio.manage" },
  notice: { label: "Team notices", permission: "dashboard.view" },
} as const satisfies Record<string, { label: string; permission: Permission }>;

export type NotificationKind = keyof typeof NOTIFICATION_KINDS;

const KEPT = 200;
const SHOWN = 20;
const SCANNED = 60;

const READ_KEY = "notifications.read";
const EMAIL_KEY = "notifications.email";
const userScope = (userId: string) => `user:${userId}`;

const noticeSchema = z.object({ title: z.string(), href: z.string(), roles: z.array(z.string()).optional(), except: z.string().optional() });

export interface Notice {
  id: string;
  kind: NotificationKind;
  title: string;
  href: string;
  createdAt: string;
  unread: boolean;
  roles?: string[];
  except?: string;
}

export interface Audience {
  /** Only these roles, plus owners. Left out, everyone who can open the page is told. */
  roles?: UserRole[];
  /** Someone who does not need telling, such as whoever posted it. */
  except?: string;
}

const emailPreferencesSchema = z.partialRecord(z.enum(Object.keys(NOTIFICATION_KINDS) as [NotificationKind, ...NotificationKind[]]), z.boolean());

export type EmailPreferences = z.infer<typeof emailPreferencesSchema>;

export async function loadEmailPreferences(db: DatabaseAdapter, userId: string): Promise<EmailPreferences> {
  const saved = await db.settings.get(userScope(userId), EMAIL_KEY);
  const parsed = emailPreferencesSchema.safeParse(saved?.value ?? {});
  return parsed.success ? parsed.data : {};
}

export async function saveEmailPreferences(db: DatabaseAdapter, user: User, input: unknown): Promise<FormResult> {
  const parsed = emailPreferencesSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "Those settings could not be read." };
  await db.settings.set(userScope(user.id), EMAIL_KEY, parsed.data);
  return { ok: true, message: "Saved." };
}

async function pruneOld(db: DatabaseAdapter, stationId: string) {
  const filter = { stationId, kind: "notification" as const };
  const total = await db.records.count(filter);
  if (total <= KEPT) return;
  const { items } = await db.records.list(filter, { page: Math.floor(KEPT / 100) + 1, perPage: 100 });
  await Promise.all(items.map((item) => db.records.delete(item.id)));
}

/** Owners always count, so a notice for some roles still reaches the people running the station. */
const meantFor = (roles: string[] | undefined, role: UserRole) => !roles || role === "owner" || roles.includes(role);

async function emailStaff(db: DatabaseAdapter, station: Station, kind: NotificationKind, title: string, href: string, { roles, except }: Audience) {
  const { permission } = NOTIFICATION_KINDS[kind];
  const { items: users } = await db.users.list({ perPage: 100 });
  const message = renderEmail(
    { name: station.name, primaryColor: station.branding.primaryColor },
    { subject: `${station.name}: ${title}`, heading: title, paragraphs: [], action: { label: "Open the dashboard", url: siteLink(href) }, footer: "You chose to get this email. Change that under Your account." },
  );
  for (const user of users) {
    if (user.status !== "active" || user.id === except || !can(user.role, permission) || !meantFor(roles, user.role)) continue;
    if ((await loadEmailPreferences(db, user.id))[kind]) await queueEmail(db, station.id, user.email, message);
  }
}

/** A failed alert must never cost a listener their message, so this reports nothing back. */
export async function notify(db: DatabaseAdapter, stationId: string, kind: NotificationKind, title: string, href: string, audience: Audience = {}): Promise<void> {
  const { roles, except } = audience;
  try {
    await db.records.create({ stationId, kind: "notification", value: kind, status: "new", data: { title: title.slice(0, 200), href, ...(roles ? { roles } : {}), ...(except ? { except } : {}) } });
    await pruneOld(db, stationId);
    const station = await db.stations.findById(stationId);
    if (station) await emailStaff(db, station, kind, title.slice(0, 200), href, audience);
  } catch {
    // Alerts are a convenience. What triggered this has already been saved.
  }
}

function toNotice(record: StationRecord, readAt: number): Notice | null {
  const parsed = noticeSchema.safeParse(record.data);
  if (!parsed.success || !record.value || !(record.value in NOTIFICATION_KINDS)) return null;
  return { id: record.id, kind: record.value as NotificationKind, ...parsed.data, createdAt: record.createdAt.toISOString(), unread: record.createdAt.getTime() > readAt };
}

export async function listNotifications(db: DatabaseAdapter, stationId: string, user: User): Promise<{ unread: number; items: Notice[] }> {
  const [{ items }, read] = await Promise.all([db.records.list({ stationId, kind: "notification" }, { perPage: SCANNED }), db.settings.get(userScope(user.id), READ_KEY)]);
  const readAt = typeof read?.value === "string" ? new Date(read.value).getTime() : 0;
  const allowed = items.flatMap((record) => {
    const notice = toNotice(record, readAt);
    return notice && notice.except !== user.id && can(user.role, NOTIFICATION_KINDS[notice.kind].permission) && meantFor(notice.roles, user.role) ? [notice] : [];
  });
  return { unread: allowed.filter((notice) => notice.unread).length, items: allowed.slice(0, SHOWN) };
}

export async function markNotificationsRead(db: DatabaseAdapter, userId: string): Promise<void> {
  await db.settings.set(userScope(userId), READ_KEY, new Date().toISOString());
}

/** Off air only after a clear change, so one bad reading at start-up cannot raise an alert. */
export function airChange(previous: boolean | undefined, isOnline: boolean): "off" | "on" | null {
  if (previous === undefined || previous === isOnline) return null;
  return isOnline ? "on" : "off";
}

import { userRoleSchema, type DatabaseAdapter, type StationRecord, type User, type UserRole } from "@auvyra/database";
import { z } from "zod";
import { can } from "../auth/permissions";
import { fieldErrors, type FormResult } from "../forms";
import { notify } from "./notifications";

const DISMISSED_KEY = "notices.dismissed";
const MOST_DISMISSED = 100;
const SHOWN = 5;

const noticeInput = z.object({
  title: z.string().trim().min(1, "Give it a title").max(120),
  body: z.string().trim().max(2000),
  /** Empty means the whole team. */
  roles: z.array(userRoleSchema).max(6),
  expiresAt: z.iso.datetime({ offset: true }).nullable(),
});

const noticeData = noticeInput.extend({ author: z.string().default("") });

export type Notice = z.infer<typeof noticeData> & { id: string; createdAt: Date };

export function readNotice(record: StationRecord): Notice | null {
  const parsed = noticeData.safeParse(record.data);
  return parsed.success && record.kind === "notice" ? { ...parsed.data, id: record.id, createdAt: record.createdAt } : null;
}

interface Context {
  db: DatabaseAdapter;
  user: User;
  stationId: string;
}

const DENIED: FormResult = { ok: false, message: "You do not have permission to post notices." };

async function findNotice(db: DatabaseAdapter, stationId: string, id: string) {
  const record = await db.records.findById(id);
  return record?.stationId === stationId && record.kind === "notice" ? record : null;
}

export async function saveNotice({ db, user, stationId }: Context, id: string | null, input: unknown): Promise<FormResult> {
  if (!can(user.role, "station.manage")) return DENIED;
  const parsed = noticeInput.safeParse(input);
  if (!parsed.success) return fieldErrors(parsed.error);
  const data = { ...parsed.data, roles: [...new Set(parsed.data.roles)], author: user.name };
  if (id) {
    const existing = await findNotice(db, stationId, id);
    if (!existing) return { ok: false, message: "That notice no longer exists." };
    await db.records.update(id, { data });
    return { ok: true, id, message: "Notice saved." };
  }
  const record = await db.records.create({ stationId, kind: "notice", status: "posted", data });
  await notify(db, stationId, "notice", `New notice: ${data.title}`, "/dashboard", { roles: data.roles.length > 0 ? data.roles : undefined, except: user.id });
  return { ok: true, id: record.id, message: "Notice posted." };
}

export async function deleteNotice({ db, user, stationId }: Context, id: string): Promise<FormResult> {
  if (!can(user.role, "station.manage")) return DENIED;
  const existing = await findNotice(db, stationId, id);
  if (!existing) return { ok: false, message: "That notice no longer exists." };
  await db.records.delete(id);
  return { ok: true };
}

const isLive = (notice: Notice, now: Date) => !notice.expiresAt || new Date(notice.expiresAt) > now;
const isFor = (notice: Notice, role: UserRole) => role === "owner" || notice.roles.length === 0 || notice.roles.includes(role);

async function dismissedBy(db: DatabaseAdapter, userId: string): Promise<string[]> {
  const saved = await db.settings.get(`user:${userId}`, DISMISSED_KEY);
  return Array.isArray(saved?.value) ? saved.value.filter((value): value is string => typeof value === "string") : [];
}

/** What this person should see on their dashboard: current, meant for their role, and not dismissed. */
export async function noticesFor(db: DatabaseAdapter, stationId: string, user: Pick<User, "id" | "role">, now = new Date()): Promise<Notice[]> {
  const [{ items }, dismissed] = await Promise.all([db.records.list({ stationId, kind: "notice" }, { perPage: 50 }), dismissedBy(db, user.id)]);
  return items
    .flatMap((record) => readNotice(record) ?? [])
    .filter((notice) => isLive(notice, now) && isFor(notice, user.role) && !dismissed.includes(notice.id))
    .slice(0, SHOWN);
}

export async function dismissNotice(db: DatabaseAdapter, user: Pick<User, "id">, id: string): Promise<void> {
  const dismissed = await dismissedBy(db, user.id);
  if (dismissed.includes(id)) return;
  await db.settings.set(`user:${user.id}`, DISMISSED_KEY, [id, ...dismissed].slice(0, MOST_DISMISSED));
}

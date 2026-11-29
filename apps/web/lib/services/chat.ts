import type { DatabaseAdapter, StationRecord, User } from "@auvyra/database";
import { z } from "zod";
import { can } from "../auth/permissions";
import { fieldErrors, type FormResult } from "../forms";
import type { SystemConfig } from "../system-config";
import { createTtlCache } from "../ttl-cache";
import { containsBlockedWord } from "./community";

export const CHAT_MESSAGE_LENGTH = 280;
const SHOWN = 60;
const KEPT = 300;
const DAY_MS = 24 * 60 * 60 * 1000;
const MUTE_MS = DAY_MS;
const GAP_MS = 3000;
const CACHE_MS = 2000;

export interface ChatMessage {
  id: string;
  name: string;
  message: string;
  staff: boolean;
  createdAt: string;
}

const dataSchema = z.object({ name: z.string(), message: z.string(), staff: z.boolean().default(false), sender: z.string().default("") });
const muteSchema = z.object({ until: z.string() });

// Next builds route handlers and server actions separately, so module state would not be shared between them.
const shared = globalThis as typeof globalThis & { __auvyraChat?: { feeds: ReturnType<typeof createTtlCache<ChatMessage[]>>; lastPost: Map<string, number> } };
const chatState = (shared.__auvyraChat ??= {
  /** Everyone in the room asks every few seconds, so a busy chat still costs one read every two seconds. */
  feeds: createTtlCache<ChatMessage[]>(CACHE_MS),
  /** Kept in memory only. It forgets on a restart, which costs nothing but a few seconds. */
  lastPost: new Map(),
});
const { feeds, lastPost } = chatState;

function toMessage(record: StationRecord): ChatMessage | null {
  const parsed = dataSchema.safeParse(record.data);
  return parsed.success ? { id: record.id, name: parsed.data.name, message: parsed.data.message, staff: parsed.data.staff, createdAt: record.createdAt.toISOString() } : null;
}

/** The latest day of messages, oldest first. */
export function readChat(db: DatabaseAdapter, stationId: string): Promise<ChatMessage[]> {
  return feeds.get(stationId, async () => {
    const { items } = await db.records.list({ stationId, kind: "chat_message", status: "visible" }, { perPage: SHOWN });
    const cutoff = Date.now() - DAY_MS;
    return items
      .filter((record) => record.createdAt.getTime() > cutoff)
      .flatMap((record) => toMessage(record) ?? [])
      .reverse();
  });
}

async function pruneOld(db: DatabaseAdapter, stationId: string) {
  const filter = { stationId, kind: "chat_message" as const };
  if ((await db.records.count(filter)) <= KEPT) return;
  const { items } = await db.records.list(filter, { page: Math.floor(KEPT / 100) + 1, perPage: 100 });
  await Promise.all(items.map((item) => db.records.delete(item.id)));
}

async function isMuted(db: DatabaseAdapter, stationId: string, sender: string): Promise<boolean> {
  const mute = await db.records.findByUniqueKey(stationId, "chat_mute", sender);
  const parsed = mute ? muteSchema.safeParse(mute.data) : null;
  return Boolean(parsed?.success && new Date(parsed.data.until).getTime() > Date.now());
}

const chatInput = z.object({
  name: z.string().trim().min(1, "Enter your name").max(40),
  message: z.string().trim().min(1, "Write a message").max(CHAT_MESSAGE_LENGTH),
  /** A field hidden from people. Bots that fill in every input give themselves away. */
  website: z.string().max(200).default(""),
});

async function publish(db: DatabaseAdapter, stationId: string, data: z.infer<typeof dataSchema>) {
  await db.records.create({ stationId, kind: "chat_message", status: "visible", data });
  feeds.delete(stationId);
  await pruneOld(db, stationId);
}

/** `sender` is the browser's anonymous digest, so a muted person stays muted without anyone knowing who they are. */
export async function postChat(db: DatabaseAdapter, stationId: string, input: unknown, sender: string, moderation: SystemConfig["moderation"]): Promise<FormResult> {
  const parsed = chatInput.safeParse(input);
  if (!parsed.success) return fieldErrors(parsed.error);
  const { name, message, website } = parsed.data;
  if (website) return { ok: true };
  if (containsBlockedWord(`${name} ${message}`, moderation.blockedWords)) return { ok: false, message: "That message cannot be posted." };
  if (await isMuted(db, stationId, sender)) return { ok: false, message: "You cannot post in the chat right now." };

  const now = Date.now();
  const last = lastPost.get(sender);
  if (last && now - last < GAP_MS) return { ok: false, message: "Slow down a little, then try again." };
  if (lastPost.size > 10_000) lastPost.clear();
  lastPost.set(sender, now);

  await publish(db, stationId, { name, message, staff: false, sender });
  return { ok: true };
}

interface StaffContext {
  db: DatabaseAdapter;
  user: User;
  stationId: string;
}

const DENIED: FormResult = { ok: false, message: "You do not have permission to moderate the chat." };

/** A reply from the studio, marked so listeners know it is the station talking. */
export async function postStaffChat({ db, user, stationId }: StaffContext, message: unknown): Promise<FormResult> {
  if (!can(user.role, "community.moderate")) return DENIED;
  const parsed = chatInput.shape.message.safeParse(message);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Write a message" };
  await publish(db, stationId, { name: user.name, message: parsed.data, staff: true, sender: `staff:${user.id}` });
  return { ok: true };
}

async function findMessage(db: DatabaseAdapter, stationId: string, id: string) {
  const record = await db.records.findById(id);
  return record?.stationId === stationId && record.kind === "chat_message" ? record : null;
}

export async function hideChatMessage({ db, user, stationId }: StaffContext, id: string): Promise<FormResult> {
  if (!can(user.role, "community.moderate")) return DENIED;
  const record = await findMessage(db, stationId, id);
  if (!record) return { ok: false, message: "That message has already gone." };
  await db.records.update(record.id, { status: "hidden" });
  feeds.delete(stationId);
  return { ok: true };
}

/** Hides everything this sender said today, and keeps them out for a day. */
export async function muteChatSender({ db, user, stationId }: StaffContext, id: string): Promise<FormResult> {
  if (!can(user.role, "community.moderate")) return DENIED;
  const record = await findMessage(db, stationId, id);
  const data = record ? dataSchema.safeParse(record.data) : null;
  if (!record || !data?.success) return { ok: false, message: "That message has already gone." };
  if (data.data.staff || !data.data.sender) return { ok: false, message: "That message came from the team." };

  const sender = data.data.sender;
  const until = new Date(Date.now() + MUTE_MS).toISOString();
  const existing = await db.records.findByUniqueKey(stationId, "chat_mute", sender);
  if (existing) await db.records.update(existing.id, { data: { until } });
  else await db.records.create({ stationId, kind: "chat_mute", uniqueKey: sender, status: "active", data: { until } });

  const { items } = await db.records.list({ stationId, kind: "chat_message", status: "visible" }, { perPage: 100 });
  await Promise.all(items.filter((item) => item.data.sender === sender).map((item) => db.records.update(item.id, { status: "hidden" })));
  feeds.delete(stationId);
  return { ok: true, message: "Muted for 24 hours." };
}

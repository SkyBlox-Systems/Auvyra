import { botRuntime } from "./discord-bot";
import { randomInt } from "node:crypto";
import { emailSchema, isConflictError, type DatabaseAdapter, type RecordKind, type Station, type StationRecord, type User } from "@auvyra/database";
import { z } from "zod";
import { can } from "../auth/permissions";
import { fieldErrors, type FormResult } from "../forms";
import { toSlug } from "../slug";
import type { SystemConfig } from "../system-config";
import { isEmailReady, mayRepeatEmail, queueSubscriptionConfirmation } from "./email";
import { notify } from "./notifications";

const text = (max: number) => z.string().trim().max(max);
/** Forms send an empty string, and saved records hold null. Both mean no date. */
const optionalDate = z.union([z.literal(""), z.null(), z.iso.datetime({ offset: true })]).transform((value) => value || null);
const optionalUrl = z.union([z.literal(""), z.string().trim().max(2048).refine((value) => /^\/(?![/\\])/.test(value) || (/^https?:\/\//i.test(value) && URL.canParse(value)), "Use a path, or a full address starting with https://")]);

export const pollDataSchema = z.object({
  question: text(200).min(1, "Ask a question"),
  options: z
    .array(z.object({ id: z.string().min(1).max(12), label: text(120).min(1, "Name every option") }))
    .min(2, "Add at least two options")
    .max(10, "Ten options at most"),
  closesAt: optionalDate,
});

export const competitionDataSchema = z.object({
  title: text(160).min(1, "Give it a title"),
  summary: text(300),
  description: text(4000),
  prize: text(200),
  imageUrl: optionalUrl,
  question: text(200),
  closesAt: optionalDate,
  rules: text(4000),
  winners: z.array(z.object({ entryId: z.string(), name: z.string() })).default([]),
});

export const eventDataSchema = z.object({
  title: text(160).min(1, "Give it a title"),
  summary: text(300),
  description: text(4000),
  imageUrl: optionalUrl,
  location: text(200),
  startsAt: z.iso.datetime({ offset: true, error: "Choose a start time" }),
  endsAt: optionalDate,
  ticketUrl: optionalUrl,
  ticketLabel: text(40),
});

const shoutoutDataSchema = z.object({ name: text(60), message: text(280), submittedAt: z.string() });
const commentDataSchema = z.object({ name: text(60), body: text(1000) });
const entryDataSchema = z.object({ name: text(120), email: z.string(), answer: text(1000) });
const subscriberDataSchema = z.object({ email: z.string(), consentedAt: z.string() });

export type PollData = z.output<typeof pollDataSchema>;
export type CompetitionData = z.output<typeof competitionDataSchema>;
export type EventData = z.output<typeof eventDataSchema>;
export type ShoutoutData = z.output<typeof shoutoutDataSchema>;
export type CommentData = z.output<typeof commentDataSchema>;
export type EntryData = z.output<typeof entryDataSchema>;
export type SubscriberData = z.output<typeof subscriberDataSchema>;

export interface Context {
  db: DatabaseAdapter;
  user: User;
  stationId: string;
}

const STATUSES: Partial<Record<RecordKind, string[]>> = {
  poll: ["draft", "open", "closed"],
  competition: ["draft", "open", "closed"],
  event: ["draft", "published"],
  shoutout: ["pending", "approved", "hidden"],
  comment: ["pending", "approved", "hidden"],
};

const MODERATED: RecordKind[] = ["shoutout", "comment"];

function allowed(user: User, kind: RecordKind): boolean {
  return can(user.role, MODERATED.includes(kind) ? "community.moderate" : "community.manage");
}

const DENIED: FormResult = { ok: false, message: "You do not have permission to do that." };
const GONE: FormResult = { ok: false, message: "That no longer exists." };

/** A record's data, or null if it is malformed. One bad row should not take down a page. */
export function readData<Schema extends z.ZodType>(schema: Schema, record: StationRecord): z.output<Schema> | null {
  const parsed = schema.safeParse(record.data);
  return parsed.success ? parsed.data : null;
}

async function findOwned(db: DatabaseAdapter, stationId: string, id: string, kind: RecordKind): Promise<StationRecord | null> {
  const record = await db.records.findById(id);
  return record?.stationId === stationId && record.kind === kind ? record : null;
}

async function record(context: Context, action: string, summary: string) {
  await context.db.activityLogs.record({ stationId: context.stationId, actorId: context.user.id, action, summary });
}

export async function setRecordStatus(context: Context, kind: RecordKind, id: string, status: unknown): Promise<FormResult> {
  if (!allowed(context.user, kind)) return DENIED;
  if (typeof status !== "string" || !STATUSES[kind]?.includes(status)) return { ok: false, message: "Unknown status." };
  if (!(await findOwned(context.db, context.stationId, id, kind))) return GONE;
  await context.db.records.update(id, { status });
  return { ok: true };
}

/**
 * What can be deleted from the community pages. Everything else stored as a record (staff notices,
 * the mail queue, listeners' sessions and sign-in links, chat mutes) has its own rules and screens,
 * and isn't reachable from here whatever kind is asked for.
 */
const DELETABLE: RecordKind[] = ["poll", "competition", "event", "shoutout", "comment", "subscriber"];

/** Removes the record and everything attached to it, such as a poll's votes. */
export async function deleteRecord(context: Context, kind: RecordKind, id: string): Promise<FormResult> {
  if (!DELETABLE.includes(kind)) return DENIED;
  if (!allowed(context.user, kind)) return DENIED;
  if (!(await findOwned(context.db, context.stationId, id, kind))) return GONE;
  await context.db.records.deleteByParent(context.stationId, id);
  await context.db.records.delete(id);
  return { ok: true };
}

export async function savePoll(context: Context, id: string | null, input: unknown): Promise<FormResult> {
  if (!allowed(context.user, "poll")) return DENIED;
  const parsed = pollDataSchema.safeParse(input);
  if (!parsed.success) return fieldErrors(parsed.error);
  if (id) {
    if (!(await findOwned(context.db, context.stationId, id, "poll"))) return GONE;
    await context.db.records.update(id, { data: parsed.data });
    return { ok: true, id, message: "Poll saved." };
  }
  const created = await context.db.records.create({ stationId: context.stationId, kind: "poll", status: "draft", data: parsed.data });
  await record(context, "poll.created", `${context.user.name} created a poll`);
  return { ok: true, id: created.id };
}

export async function saveCompetition(context: Context, id: string | null, input: unknown): Promise<FormResult> {
  if (!allowed(context.user, "competition")) return DENIED;
  const parsed = competitionDataSchema.safeParse(input);
  if (!parsed.success) return fieldErrors(parsed.error);
  if (id) {
    const existing = await findOwned(context.db, context.stationId, id, "competition");
    if (!existing) return GONE;
    const winners = readData(competitionDataSchema, existing)?.winners ?? [];
    await context.db.records.update(id, { data: { ...parsed.data, winners } });
    return { ok: true, id, message: "Competition saved." };
  }
  const created = await context.db.records.create({ stationId: context.stationId, kind: "competition", status: "draft", data: parsed.data });
  await record(context, "competition.created", `${context.user.name} created a competition`);
  return { ok: true, id: created.id };
}

async function uniqueEventSlug(db: DatabaseAdapter, stationId: string, title: string, id: string | null): Promise<string> {
  const base = toSlug(title, "event").slice(0, 150);
  for (let suffix = 1; suffix < 200; suffix += 1) {
    const slug = suffix === 1 ? base : `${base}-${suffix}`;
    const taken = await db.records.list({ stationId, kind: "event", value: slug }, { perPage: 1 });
    if (taken.items.length === 0 || taken.items[0]?.id === id) return slug;
  }
  throw new Error("Could not find a free slug");
}

export async function saveEvent(context: Context, id: string | null, input: unknown): Promise<FormResult> {
  if (!allowed(context.user, "event")) return DENIED;
  const parsed = eventDataSchema.safeParse(input);
  if (!parsed.success) return fieldErrors(parsed.error);
  if (parsed.data.endsAt && parsed.data.endsAt <= parsed.data.startsAt) return { ok: false, fields: { endsAt: "End after it starts" }, message: "Check the highlighted fields." };
  const value = await uniqueEventSlug(context.db, context.stationId, parsed.data.title, id);
  if (id) {
    if (!(await findOwned(context.db, context.stationId, id, "event"))) return GONE;
    await context.db.records.update(id, { data: parsed.data, value });
    return { ok: true, id, message: "Event saved." };
  }
  const created = await context.db.records.create({ stationId: context.stationId, kind: "event", status: "draft", value, data: parsed.data });
  await record(context, "event.created", `${context.user.name} created an event`);
  return { ok: true, id: created.id };
}

export interface PollResults {
  id: string;
  question: string;
  open: boolean;
  total: number;
  /** The option this visitor chose, when they have voted. */
  voted: string | null;
  options: { id: string; label: string; votes: number; percent: number }[];
}

export async function pollResults(db: DatabaseAdapter, poll: StationRecord, voter: string | null): Promise<PollResults | null> {
  const data = readData(pollDataSchema, poll);
  if (!data) return null;
  const [counts, vote] = await Promise.all([
    db.records.countByValue({ stationId: poll.stationId, kind: "poll_vote", parentId: poll.id }),
    voter ? db.records.findByUniqueKey(poll.stationId, "poll_vote", `${poll.id}:${voter}`) : null,
  ]);
  const votes = new Map(counts.map((item) => [item.value, item.count]));
  const total = counts.reduce((sum, item) => sum + item.count, 0);
  return {
    id: poll.id,
    question: data.question,
    open: poll.status === "open" && (!data.closesAt || new Date(data.closesAt) > new Date()),
    total,
    voted: vote?.value ?? null,
    options: data.options.map((option) => {
      const count = votes.get(option.id) ?? 0;
      return { id: option.id, label: option.label, votes: count, percent: total === 0 ? 0 : Math.round((count / total) * 100) };
    }),
  };
}

/** One vote per browser. A repeat just shows the results they already have. */
export async function castVote(db: DatabaseAdapter, stationId: string, pollId: string, optionId: unknown, voter: string): Promise<{ ok: boolean; message?: string; results?: PollResults }> {
  const poll = await findOwned(db, stationId, pollId, "poll");
  const before = poll ? await pollResults(db, poll, voter) : null;
  if (!poll || !before) return { ok: false, message: "That poll no longer exists." };
  if (!before.open) return { ok: false, message: "This poll has closed.", results: before };
  if (before.voted) return { ok: true, results: before };
  if (!before.options.some((option) => option.id === optionId)) return { ok: false, message: "Choose one of the options." };
  try {
    await db.records.create({ stationId, kind: "poll_vote", parentId: poll.id, uniqueKey: `${poll.id}:${voter}`, value: String(optionId), status: "counted" });
  } catch (error) {
    if (!isConflictError(error)) throw error;
  }
  return { ok: true, results: (await pollResults(db, poll, voter)) ?? before };
}

const nameField = text(60).min(1, "Enter your name");
/** A field hidden from people. Bots that fill in every input give themselves away. */
const honeypot = z.string().max(200).default("");

/** Lowercased whole words, so "class" is not caught by a blocked "ass". */
export function containsBlockedWord(value: string, blockedWords: string): boolean {
  const words = new Set(value.toLowerCase().split(/[^\p{L}\p{N}]+/u));
  return blockedWords
    .split(/[\s,]+/)
    .map((word) => word.trim().toLowerCase())
    .some((word) => word !== "" && words.has(word));
}

const firstStatus = (moderation: SystemConfig["moderation"], value: string) => (containsBlockedWord(value, moderation.blockedWords) ? "hidden" : moderation.autoApprove ? "approved" : "pending");

const shoutoutInput = z.object({ name: nameField, message: text(280).min(3, "Write a little more"), website: honeypot });

export async function submitShoutout(db: DatabaseAdapter, stationId: string, input: unknown, moderation: SystemConfig["moderation"]): Promise<FormResult> {
  const parsed = shoutoutInput.safeParse(input);
  if (!parsed.success) return fieldErrors(parsed.error);
  const { website, name, message } = parsed.data;
  if (website) return { ok: true };
  const status = firstStatus(moderation, `${name} ${message}`);
  const created = await db.records.create({ stationId, kind: "shoutout", status, data: { name, message, submittedAt: new Date().toISOString() } });
  // The station's Discord bot shows it to the team, with Approve and Hide while it waits.
  if (status !== "hidden") void botRuntime()?.shoutout({ id: created.id, name, message, status });
  if (status === "pending") await notify(db, stationId, "shoutout", `${name} sent a shoutout`, "/dashboard/shoutouts");
  return { ok: true, message: status === "approved" ? "Your shoutout is live." : "Thanks. Your shoutout is on its way to the team." };
}

const commentInput = z.object({ name: nameField, body: text(1000).min(2, "Write a little more"), website: honeypot });

export async function submitComment(db: DatabaseAdapter, stationId: string, target: { kind: "news" | "articles"; id: string }, input: unknown, moderation: SystemConfig["moderation"]): Promise<FormResult> {
  const parsed = commentInput.safeParse(input);
  if (!parsed.success) return fieldErrors(parsed.error);
  const { website, name, body } = parsed.data;
  if (website) return { ok: true };
  const post = await db[target.kind].findById(target.id);
  // Drafts and stories not out yet don't exist as far as visitors can tell, so they can't be commented on.
  const visible = post?.status === "published" && post.publishedAt !== null && post.publishedAt <= new Date();
  if (post?.stationId !== stationId || !visible) return { ok: false, message: "That post no longer exists." };
  const status = firstStatus(moderation, `${name} ${body}`);
  await db.records.create({ stationId, kind: "comment", parentId: target.id, value: target.kind, status, data: { name, body } });
  if (status === "pending") await notify(db, stationId, "comment", `${name} commented on ${post.title}`, "/dashboard/shoutouts?kind=comment");
  return { ok: true, message: status === "approved" ? "Your comment is live." : "Thanks. Your comment will appear once it has been approved." };
}

const entryInput = z.object({ name: text(120).min(1, "Enter your name"), email: emailSchema, answer: text(1000), website: honeypot });

export async function enterCompetition(db: DatabaseAdapter, stationId: string, id: string, input: unknown): Promise<FormResult> {
  const parsed = entryInput.safeParse(input);
  if (!parsed.success) return fieldErrors(parsed.error);
  const { website, name, email, answer } = parsed.data;
  if (website) return { ok: true };
  const competition = await findOwned(db, stationId, id, "competition");
  const data = competition ? readData(competitionDataSchema, competition) : null;
  if (!competition || !data) return { ok: false, message: "That competition no longer exists." };
  if (competition.status !== "open" || (data.closesAt && new Date(data.closesAt) <= new Date())) return { ok: false, message: "This competition has closed." };
  if (data.question && !answer) return { ok: false, fields: { answer: "Answer the question" }, message: "Check the highlighted fields." };
  try {
    await db.records.create({ stationId, kind: "competition_entry", parentId: id, uniqueKey: `${id}:${email}`, status: "entered", data: { name, email, answer } });
  } catch (error) {
    if (!isConflictError(error)) throw error;
    // The same reply either way, so this form can't be used to find out who has entered.
  }
  return { ok: true, message: "You are in. Good luck!" };
}

/** Picks fairly from everyone who has not already won. Staff can draw again for a runner-up. */
export async function drawWinner(context: Context, id: string): Promise<FormResult> {
  if (!allowed(context.user, "competition")) return DENIED;
  const competition = await findOwned(context.db, context.stationId, id, "competition");
  const data = competition ? readData(competitionDataSchema, competition) : null;
  if (!competition || !data) return GONE;
  const filter = { stationId: context.stationId, kind: "competition_entry" as const, parentId: id };
  const total = await context.db.records.count(filter);
  const winners = new Set(data.winners.map((winner) => winner.entryId));
  if (total <= winners.size) return { ok: false, message: total === 0 ? "Nobody has entered yet." : "Everyone who entered has already been drawn." };

  const entries: StationRecord[] = [];
  for (let page = 1; (page - 1) * 100 < total; page += 1) entries.push(...(await context.db.records.list(filter, { page, perPage: 100 })).items);
  const eligible = entries.filter((entry) => !winners.has(entry.id));
  const winner = eligible[randomInt(eligible.length)]!;
  const name = readData(entryDataSchema, winner)?.name ?? "Unknown";
  await context.db.records.update(id, { data: { ...data, winners: [...data.winners, { entryId: winner.id, name }] } });
  await record(context, "competition.drawn", `${context.user.name} drew a competition winner`);
  return { ok: true, message: `Winner: ${name}.` };
}

const subscribeInput = z.object({
  email: emailSchema,
  consent: z.literal(true, { error: "Tick the box to sign up" }),
  website: honeypot,
});

/** With email set up, an address has to confirm itself, so nobody can sign up someone else. */
export async function subscribe(db: DatabaseAdapter, station: Station, input: unknown): Promise<FormResult> {
  const parsed = subscribeInput.safeParse(input);
  if (!parsed.success) return fieldErrors(parsed.error);
  const { website, email } = parsed.data;
  if (website) return { ok: true };
  const stationId = station.id;
  const confirming = await isEmailReady(db, stationId);
  try {
    const record = await db.records.create({ stationId, kind: "subscriber", uniqueKey: email, status: confirming ? "pending" : "subscribed", data: { email, consentedAt: new Date().toISOString() } });
    if (confirming) await queueSubscriptionConfirmation(db, station, record, email);
  } catch (error) {
    if (!isConflictError(error)) throw error;
    const existing = confirming ? await db.records.findByUniqueKey(stationId, "subscriber", email) : null;
    if (existing?.status === "pending" && mayRepeatEmail(`subscribe:${stationId}`, email)) await queueSubscriptionConfirmation(db, station, existing, email);
  }
  // The same reply either way, so this form cannot reveal who has signed up.
  return { ok: true, message: confirming ? "Check your inbox to confirm." : "Thanks for signing up." };
}

export async function removeSubscriber(context: Context, id: string): Promise<FormResult> {
  return deleteRecord(context, "subscriber", id);
}

export const shoutoutData = (record: StationRecord) => readData(shoutoutDataSchema, record);
export const commentData = (record: StationRecord) => readData(commentDataSchema, record);
export const entryData = (record: StationRecord) => readData(entryDataSchema, record);
export const subscriberData = (record: StationRecord) => readData(subscriberDataSchema, record);
export const pollData = (record: StationRecord) => readData(pollDataSchema, record);
export const competitionData = (record: StationRecord) => readData(competitionDataSchema, record);
export const eventData = (record: StationRecord) => readData(eventDataSchema, record);

/** Every subscriber as a CSV file. Starting a value with `'` stops spreadsheets running it as a formula. */
export function subscribersCsv(records: StationRecord[]): string {
  const cell = (value: string) => `"${(/^[=+\-@]/.test(value) ? `'${value}` : value).replace(/"/g, '""')}"`;
  const rows = records.flatMap((item) => {
    const data = item.status === "subscribed" ? subscriberData(item) : null;
    return data ? [`${cell(data.email)},${cell(data.consentedAt)}`] : [];
  });
  return `email,consented_at\n${rows.join("\n")}\n`;
}

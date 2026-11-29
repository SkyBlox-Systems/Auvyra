import "server-only";
import { existsSync } from "node:fs";
import { AzuraCastError } from "@auvyra/azuracast";
import { decryptSecret, encryptSecret } from "@auvyra/config";
import { DATABASE_ENGINES, type DatabaseAdapter, type Station, type User } from "@auvyra/database";
import { z } from "zod";
import { version } from "@/package.json";
import { connectStation } from "../azuracast";
import { getEnv } from "../env";
import { fieldErrors, type FormResult } from "../forms";
import { recentErrors, scrub, type RecentError } from "../recent-errors";
import { loadSiteConfig } from "../site-config";
import { loadSystemConfig, maintenanceStatus } from "../system-config";
import { isEmailReady } from "./email";
import { DEBUG_PATH, grantDebugAccess, labelDebugAccess, removeDebugAccess } from "./support-access";
import { loadSecurityPolicy } from "./two-factor";

/**
 * Get help: a support report for the Auvyra team. The station's admin sees all of it first, can leave
 * parts out, and nothing leaves the server until they press Send. It never holds a password, key,
 * connection string, or anything about listeners.
 */
export interface ReportItem {
  label: string;
  value: string;
}

export interface ReportSection {
  title: string;
  items: ReportItem[];
}

export interface SupportPreview {
  station: { name: string; url: string; auvyraVersion: string };
  sections: ReportSection[];
  errors: RecentError[];
}

interface Context {
  db: DatabaseAdapter;
  user: User;
  station: Station;
}

const yesNo = (value: boolean) => (value ? "Yes" : "No");

function duration(seconds: number): string {
  const hours = Math.floor(seconds / 3600);
  return hours >= 24 ? `${Math.floor(hours / 24)} days` : hours >= 1 ? `${hours} hours` : `${Math.max(1, Math.floor(seconds / 60))} minutes`;
}

/** Just the scheme and host: a path can carry a key, and the host is enough to look into a problem. */
function origin(url: string): string {
  try {
    return new URL(url).origin;
  } catch {
    return "Not a valid address";
  }
}

/** One part of the report. If checking it fails, the report says so instead of failing as a whole. */
async function section(title: string, collect: () => Promise<ReportItem[]>): Promise<ReportSection> {
  try {
    return { title, items: await collect() };
  } catch (error) {
    return { title, items: [{ label: "Couldn't check", value: scrub(error instanceof Error ? error.message : String(error)) }] };
  }
}

async function azuracastItems(stationId: string): Promise<ReportItem[]> {
  const connection = await connectStation(stationId);
  if (!connection) return [{ label: "Connected", value: "No" }];
  const items: ReportItem[] = [
    { label: "Connected", value: "Yes" },
    { label: "Address", value: origin(connection.config.baseUrl) },
    { label: "AzuraCast station", value: `${connection.config.stationName} (ID ${connection.config.stationId})` },
    { label: "API key stored", value: yesNo(connection.hasApiKey) },
    { label: "Private networks allowed", value: yesNo(getEnv().AZURACAST_ALLOW_PRIVATE_NETWORKS) },
  ];
  const started = Date.now();
  try {
    const report = await connection.client.testConnection();
    items.push(
      { label: "Reachable now", value: `Yes, in ${Date.now() - started} ms` },
      { label: "Says it's online", value: yesNo(report.status.online) },
      { label: "API key", value: { valid: "Accepted", invalid: "Refused", not_provided: "None" }[report.apiKey] },
      { label: "Station still there", value: yesNo(report.stations.some((station) => station.id === connection.config.stationId)) },
    );
  } catch (error) {
    // These messages are written for dashboard users and never quote AzuraCast's own reply.
    items.push({ label: "Reachable now", value: error instanceof AzuraCastError ? `No (${error.code}): ${error.message}` : "No" });
  }
  return items;
}

/** Gathers the report for the admin to look over. Nothing is sent from here. */
export async function prepareSupportReport({ db, station }: Pick<Context, "db" | "station">): Promise<SupportPreview> {
  const env = getEnv();
  const sections = await Promise.all([
    section("Auvyra", async () => [
      { label: "Version", value: version },
      { label: "Node.js", value: process.versions.node },
      { label: "System", value: `${process.platform} ${process.arch}` },
      { label: "In Docker", value: yesNo(existsSync("/.dockerenv")) },
      { label: "Running for", value: duration(process.uptime()) },
      { label: "Memory in use", value: `${Math.round(process.memoryUsage().rss / 1024 / 1024)} MB` },
    ]),
    section("Database", async () => {
      const health = await db.ping();
      return [
        { label: "Engine", value: DATABASE_ENGINES.find((engine) => engine.provider === db.provider)?.label ?? db.provider },
        { label: "Server version", value: health.serverVersion ?? "Unknown" },
        { label: "Reachable", value: yesNo(health.ok) },
        { label: "Response time", value: `${health.latencyMs} ms` },
      ];
    }),
    section("AzuraCast", () => azuracastItems(station.id)),
    section("Website", async () => {
      const [system, site] = await Promise.all([loadSystemConfig(db, station.id), loadSiteConfig(db, station.id)]);
      const on = Object.entries(site.features)
        .filter(([, enabled]) => enabled)
        .map(([name]) => name);
      return [
        { label: "Address", value: origin(env.APP_URL) },
        { label: "HTTPS", value: yesNo(env.APP_URL.startsWith("https://")) },
        { label: "Behind a proxy", value: yesNo(env.TRUST_PROXY) },
        { label: "Time zone", value: station.timezone },
        { label: "Maintenance mode", value: { off: "Off", scheduled: "Scheduled", on: "On", ended: "Ended" }[maintenanceStatus(system.maintenance)] },
        { label: "Features on", value: on.join(", ") || "None" },
      ];
    }),
    section("Email", async () => {
      const [ready, waiting, failed] = await Promise.all([
        isEmailReady(db, station.id),
        db.records.list({ stationId: station.id, kind: "email", status: "queued" }, { perPage: 1 }),
        db.records.list({ stationId: station.id, kind: "email", status: "failed" }, { perPage: 1 }),
      ]);
      return [
        { label: "Mail server set up", value: yesNo(ready) },
        { label: "Emails waiting", value: String(waiting.total) },
        { label: "Emails that failed", value: String(failed.total) },
      ];
    }),
    section("Team", async () => {
      const [users, policy] = await Promise.all([db.users.list({ perPage: 1 }), loadSecurityPolicy(db)]);
      return [
        { label: "Team accounts", value: String(users.total) },
        { label: "Two-factor required", value: yesNo(policy.requireTwoFactor) },
      ];
    }),
  ]);
  return {
    station: { name: station.name, url: origin(env.APP_URL), auvyraVersion: version },
    sections,
    errors: recentErrors(),
  };
}

const short = (max: number) => z.string().trim().max(max);

const sendSchema = z.object({
  message: z.string().trim().min(10, "Tell us a bit more: what happened, and what you expected instead.").max(5000, "Keep it under 5,000 characters."),
  contactName: z.string().trim().min(1, "Enter your name.").max(100),
  contactEmail: z.string().trim().toLowerCase().max(254).email("Enter the email address we should reply to."),
  /** Only while Auvyra is in testing: from launch, any station can ask for help. */
  testerEmail: z.union([z.literal(""), z.string().trim().toLowerCase().max(254).email("Enter the email you signed up to test Auvyra with.")]).default(""),
  inviteCode: short(20).default(""),
  sections: z.array(z.object({ title: short(80).min(1), items: z.array(z.object({ label: short(80).min(1), value: short(1000) })).max(60) })).max(20).default([]),
  errors: z.array(z.object({ at: short(40), where: short(200), message: short(1000) })).max(50).default([]),
  /** Lets the Auvyra team open the read-only debug page for a few days, with a code sent in the report. */
  allowDebug: z.boolean().default(false),
});

export type SupportInput = z.input<typeof sendSchema>;
/** `conversation`: the report can be followed and answered on this page. */
export type SupportResult = FormResult & { reference?: string; conversation?: boolean };

/** Posts the report. Returns the status and the parsed reply, or throws if auvyra.org can't be reached. */
export type Deliver = (url: string, body: unknown) => Promise<{ status: number; body: unknown }>;

const deliverWithin = (ms: number): Deliver => async (url, body) => {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", "User-Agent": `Auvyra/${version}` },
    body: JSON.stringify(body),
    redirect: "error",
    signal: AbortSignal.timeout(ms),
  });
  return { status: response.status, body: await response.json().catch(() => null) };
};
const defaultDeliver = deliverWithin(15_000);
/** For the Get help page asking which conversations are still open: it shouldn't hold the page up. */
const quickDeliver = deliverWithin(5_000);

/** The website writes its refusals for people to read. They're still checked before being shown. */
function replyMessage(body: unknown): string | null {
  const message = (body as { message?: unknown } | null)?.message;
  return typeof message === "string" && message.length > 0 && message.length <= 300 ? message : null;
}

/** Sends what the admin saw and kept, to the Auvyra team. */
export async function sendSupportReport({ db, user, station }: Context, input: unknown, deliver: Deliver = defaultDeliver): Promise<SupportResult> {
  const parsed = sendSchema.safeParse(input);
  if (!parsed.success) return fieldErrors(parsed.error);
  const data = parsed.data;
  const env = getEnv();
  const debug = data.allowDebug ? await grantDebugAccess(db, user) : null;
  const body = {
    version: 1,
    ...(data.testerEmail ? { tester: { email: data.testerEmail, code: data.inviteCode } } : {}),
    contact: { name: data.contactName, email: data.contactEmail },
    station: { name: station.name, url: origin(env.APP_URL), auvyraVersion: version },
    message: data.message,
    sections: data.sections,
    // Scrubbed again, in case the list changed between looking and sending.
    errors: data.errors.map((error) => ({ ...error, where: scrub(error.where), message: scrub(error.message) })),
    ...(debug ? { debug: { url: `${origin(env.APP_URL)}${DEBUG_PATH}`, code: debug.code, expiresAt: debug.expiresAt.toISOString() } } : {}),
  };

  let reply: { status: number; body: unknown };
  try {
    reply = await deliver(env.AUVYRA_SUPPORT_URL, body);
  } catch {
    if (debug) await removeDebugAccess(db);
    return { ok: false, message: "Couldn't reach Auvyra's support. Check this server can make connections to the internet, then try again." };
  }
  const reference = (reply.body as { reference?: unknown } | null)?.reference;
  if (reply.status === 201 && typeof reference === "string" && /^SUP-[A-Z0-9-]{4,20}$/.test(reference)) {
    await db.activityLogs.record({ stationId: station.id, actorId: user.id, action: "support.sent", summary: `Sent support report ${reference}` });
    if (debug) {
      await labelDebugAccess(db, reference);
      await db.activityLogs.record({ stationId: station.id, actorId: user.id, action: "support.debug_granted", summary: `Gave the Auvyra team debug access for ${reference}, until ${debug.expiresAt.toISOString().slice(0, 16).replace("T", " ")} UTC` });
    }
    const conversation = (reply.body as { conversation?: unknown } | null)?.conversation;
    const following = typeof conversation === "string" && /^[\w-]{40,100}$/.test(conversation);
    if (following) await keepConversation(db, reference, conversation, data.message);
    return { ok: true, reference, conversation: following, message: `Sent. Your reference is ${reference}.` };
  }
  // Not accepted, so nobody has the code: it goes.
  if (debug) await removeDebugAccess(db);
  if (reply.status === 403) {
    return { ok: false, fields: { testerEmail: replyMessage(reply.body) ?? "That isn't a tester's email and invite code." }, message: "Check your testing email and invite code." };
  }
  return { ok: false, message: replyMessage(reply.body) ?? `Auvyra's support didn't accept the report (${reply.status}). Try again later.` };
}

/**
 * Conversations with the Auvyra team. When auvyra.org has Chatwoot, a report becomes a conversation,
 * and the station is given a key to read and answer it. The key is kept encrypted, like the station's
 * other secrets, and only the station's own server ever sends it.
 */
const CONVERSATIONS_KEY = "support.conversations";
const MOST_CONVERSATIONS = 20;

const storedConversation = z.object({ reference: z.string(), secret: z.string(), sentAt: z.string(), about: z.string() });
type StoredConversation = z.infer<typeof storedConversation>;

export interface SupportConversation {
  reference: string;
  sentAt: string;
  /** The start of what they wrote, to tell conversations apart. */
  about: string;
}

const secretContext = (reference: string) => `support-conversation:${reference}`;

async function storedConversations(db: DatabaseAdapter): Promise<StoredConversation[]> {
  const parsed = z.array(storedConversation).safeParse((await db.settings.get("system", CONVERSATIONS_KEY))?.value ?? []);
  return parsed.success ? parsed.data : [];
}

async function keepConversation(db: DatabaseAdapter, reference: string, key: string, message: string): Promise<void> {
  const kept = await storedConversations(db);
  const entry: StoredConversation = {
    reference,
    secret: encryptSecret(key, getEnv().ENCRYPTION_KEY, secretContext(reference)),
    sentAt: new Date().toISOString(),
    about: message.replace(/\s+/g, " ").trim().slice(0, 90),
  };
  await db.settings.set("system", CONVERSATIONS_KEY, [entry, ...kept.filter((item) => item.reference !== reference)].slice(0, MOST_CONVERSATIONS));
}

/** This station's conversations with the Auvyra team, newest first. */
export async function listSupportConversations(db: DatabaseAdapter): Promise<SupportConversation[]> {
  return (await storedConversations(db)).map(({ reference, sentAt, about }) => ({ reference, sentAt, about }));
}

/**
 * The conversations still open, newest first. Each is asked of auvyra.org, and the ones the team has
 * resolved are left out. One that can't be asked about just now is kept, so nothing goes missing.
 */
export async function openSupportConversations(db: DatabaseAdapter, deliver: Deliver = quickDeliver): Promise<SupportConversation[]> {
  const all = await listSupportConversations(db);
  const states = await Promise.all(all.map((conversation) => talkToSupport(db, conversation.reference, null, deliver).catch(() => null)));
  return all.filter((_, index) => {
    const result = states[index];
    return !(result?.ok && result.state === "resolved");
  });
}

export interface SupportMessage {
  id: number;
  from: "you" | "team";
  name: string;
  text: string;
  at: string;
}

const messagesSchema = z.object({
  /** "resolved" once the team has closed it. Writing again reopens it. Older auvyra.org versions don't send it. */
  state: z.enum(["open", "resolved"]).default("open"),
  messages: z
    .array(z.object({ id: z.number(), from: z.enum(["you", "team"]), name: z.string().max(80), text: z.string().max(10_000), at: z.string().max(40) }))
    .max(500),
});

export type ConversationResult = { ok: true; state: "open" | "resolved"; messages: SupportMessage[] } | { ok: false; message: string };

/** Reads a conversation, adding this station's message first if there is one. */
export async function talkToSupport(db: DatabaseAdapter, reference: string, text: string | null, deliver: Deliver = defaultDeliver): Promise<ConversationResult> {
  const entry = (await storedConversations(db)).find((item) => item.reference === reference);
  if (!entry) return { ok: false, message: "That conversation isn't on this station." };
  const words = text?.trim() ?? "";
  if (text !== null && words.length === 0) return { ok: false, message: "Write something first." };
  if (words.length > 5000) return { ok: false, message: "Keep it under 5,000 characters." };
  let key: string;
  try {
    key = decryptSecret(entry.secret, getEnv().ENCRYPTION_KEY, secretContext(reference));
  } catch {
    return { ok: false, message: "This station's ENCRYPTION_KEY has changed, so this conversation can't be opened here any more. Send a new report." };
  }
  let reply: { status: number; body: unknown };
  try {
    reply = await deliver(`${getEnv().AUVYRA_SUPPORT_URL.replace(/\/+$/, "")}/conversation`, { reference, key, ...(words ? { text: words } : {}) });
  } catch {
    return { ok: false, message: "Couldn't reach Auvyra's support. Try again in a minute." };
  }
  const parsed = messagesSchema.safeParse(reply.body);
  if (reply.status === 200 && parsed.success) return { ok: true, state: parsed.data.state, messages: parsed.data.messages };
  return { ok: false, message: replyMessage(reply.body) ?? `Auvyra's support didn't answer (${reply.status}). Try again in a minute.` };
}

export interface DebugDetails extends SupportPreview {
  activity: { at: string; summary: string }[];
}

/** Everything on the debug page: the report, fresh, with the activity history. Read-only. */
export async function debugDetails(db: DatabaseAdapter): Promise<DebugDetails | null> {
  const { items: stations } = await db.stations.list({ perPage: 1 });
  const station = stations[0];
  if (!station) return null;
  const [preview, activity] = await Promise.all([prepareSupportReport({ db, station }), db.activityLogs.list({}, { perPage: 30 })]);
  return { ...preview, activity: activity.items.map((entry) => ({ at: entry.createdAt.toISOString(), summary: scrub(entry.summary) })) };
}

import { createHmac, timingSafeEqual } from "node:crypto";
import { isIP, type LookupFunction } from "node:net";
import { AzuraCastError, createGuardedLookup, isAddressAllowed } from "@auvyra/azuracast";
import { decryptSecret, encryptSecret } from "@auvyra/config";
import { emailSchema, isConflictError, isNotFoundError, type DatabaseAdapter, type Integration, type Station, type StationRecord, type User } from "@auvyra/database";
import nodemailer from "nodemailer";
import { z } from "zod";
import { can } from "../auth/permissions";
import { readableInk } from "../branding";
import { getEnv } from "../env";
import { fieldErrors, type FormResult } from "../forms";
import { sanitizeRichText } from "../sanitize";

const BATCHES_PER_MINUTE = 12;
const BATCH_PAUSE_MS = 60_000 / BATCHES_PER_MINUTE;
const MOST_ATTEMPTS = 3;
const TIMEOUT_MS = 10_000;

export const EMAIL_SECURITY = { starttls: "STARTTLS, usually port 587", tls: "TLS, usually port 465", none: "None, for a relay on your own network" };

export const emailSettingsSchema = z.object({
  host: z.string().trim().min(1, "Enter your mail server").max(253),
  port: z.number().int().min(1).max(65_535),
  security: z.enum(["starttls", "tls", "none"]),
  username: z.string().trim().max(254),
  fromName: z.string().trim().min(1, "Enter a sender name").max(120),
  fromEmail: emailSchema,
  /** Most providers limit how fast you can send, and go quiet if you exceed it. */
  perMinute: z.number().int().min(1).max(6000),
});

export type EmailSettings = z.infer<typeof emailSettingsSchema>;

interface Context {
  db: DatabaseAdapter;
  user: User;
  station: Station;
}

interface Connection {
  settings: EmailSettings;
  password: string | null;
}

/** Binds ciphertext to its record, so it cannot be replayed onto another station. */
const secretContext = (stationId: string) => `integration:${stationId}:smtp`;

function readConnection(integration: Integration | null): Connection | null {
  const parsed = emailSettingsSchema.safeParse(integration?.config);
  if (!integration || !parsed.success) return null;
  try {
    const password = integration.secret ? decryptSecret(integration.secret, getEnv().ENCRYPTION_KEY, secretContext(integration.stationId)) : null;
    return { settings: parsed.data, password };
  } catch {
    // The encryption key has changed, so the password has to be entered again.
    return null;
  }
}

/** What the settings screen shows. The password stays on the server. */
export async function loadEmailSettings(db: DatabaseAdapter, stationId: string) {
  const integration = await db.integrations.find(stationId, "smtp");
  const parsed = emailSettingsSchema.safeParse(integration?.config);
  return parsed.success ? { ...parsed.data, hasPassword: Boolean(integration?.secret), status: integration!.status } : null;
}

export async function isEmailReady(db: DatabaseAdapter, stationId: string): Promise<boolean> {
  return (await db.integrations.find(stationId, "smtp")) !== null;
}

export interface OutgoingEmail {
  to: string;
  subject: string;
  text: string;
  html: string;
  headers?: Record<string, string>;
}

export type Deliver = (message: OutgoingEmail) => Promise<void>;

// Remembered for the whole process: Next gives each route and action file its own copy of this module.
const repeats = globalThis as typeof globalThis & { __auvyraRepeatMail?: Map<string, number> };
const REPEAT_MS = 60 * 60 * 1000;

/**
 * Whether a repeat email about the same thing may go to this address: once an hour. Signing up or
 * subscribing again with an address already in use would otherwise send it an email every time, which
 * anyone could use to fill a stranger's inbox from this station's address.
 */
export function mayRepeatEmail(purpose: string, address: string, now = Date.now()): boolean {
  const sent = (repeats.__auvyraRepeatMail ??= new Map());
  const key = `${purpose}:${address.toLowerCase()}`;
  const last = sent.get(key);
  if (last !== undefined && now - last < REPEAT_MS) return false;
  if (sent.size > 10_000) sent.delete(sent.keys().next().value!);
  sent.set(key, now);
  return true;
}

/**
 * The mail server's address, checked like every other outgoing connection: private and reserved
 * networks are refused unless AZURACAST_ALLOW_PRIVATE_NETWORKS=true, so the mail settings can't be
 * used to reach the database or other services next to Auvyra. The address checked is the one
 * connected to, so a DNS answer can't change in between.
 */
export async function mailServerAddress(host: string, allowPrivateNetworks = getEnv().AZURACAST_ALLOW_PRIVATE_NETWORKS): Promise<string> {
  const bare = host.replace(/^\[|\]$/g, "");
  if (isIP(bare) !== 0) {
    if (!isAddressAllowed(bare, { allowPrivateNetworks })) throw new AzuraCastError("blocked_url", "That mail server is on a private network.");
    return bare;
  }
  const lookup: LookupFunction = createGuardedLookup({ allowPrivateNetworks });
  return new Promise((resolve, reject) => lookup(bare, {}, (error, address) => (error ? reject(error) : resolve(String(address)))));
}

async function openTransport({ settings, password }: Connection) {
  const address = await mailServerAddress(settings.host);
  const transport = nodemailer.createTransport({
    // One connection for a whole batch, which providers prefer to a new one per email.
    pool: true,
    maxConnections: 1,
    host: address,
    // The certificate is still checked against the server's name, not the address.
    tls: { servername: settings.host },
    port: settings.port,
    secure: settings.security === "tls",
    requireTLS: settings.security === "starttls",
    ignoreTLS: settings.security === "none",
    auth: settings.username ? { user: settings.username, pass: password ?? "" } : undefined,
    connectionTimeout: TIMEOUT_MS,
    greetingTimeout: TIMEOUT_MS,
    socketTimeout: TIMEOUT_MS * 3,
  });
  const from = { name: settings.fromName, address: settings.fromEmail };
  const deliver: Deliver = async (message) => {
    await transport.sendMail({ ...message, from });
  };
  return { deliver, close: () => transport.close() };
}

/** Mail servers quote addresses and internals in their replies, so only these wordings are shown. */
export function describeFailure(error: unknown): string {
  const { code, message = "" } = (error ?? {}) as { code?: string; message?: string };
  if (code === "EAUTH") return "The mail server refused that username or password.";
  if (/certificate/i.test(message)) return "The mail server's security certificate is not trusted. Check the server name with your provider.";
  if (code === "ETLS" || /SSL routines/.test(message)) return "Could not start a secure connection. Check the security setting and port.";
  if (code === "EENVELOPE") return "The mail server refused the sender or recipient address.";
  return "Could not reach the mail server. Check the address and port.";
}

/** The server is down, busy or refusing everyone, so no email is at fault. */
function isServerProblem(error: unknown): boolean {
  const { code, responseCode } = (error ?? {}) as { code?: string; responseCode?: number };
  return responseCode === 421 || ["ECONNECTION", "ETIMEDOUT", "ESOCKET", "EDNS", "EAUTH", "ETLS"].includes(code ?? "");
}

const DENIED: FormResult = { ok: false, message: "You do not have permission to change email settings." };

const saveInput = emailSettingsSchema.extend({ password: z.string().max(500) });

export async function saveEmailSettings({ db, user, station }: Context, input: unknown): Promise<FormResult> {
  if (!can(user.role, "integrations.manage")) return DENIED;
  const parsed = saveInput.safeParse(input);
  if (!parsed.success) return fieldErrors(parsed.error);
  const { password, ...config } = parsed.data;
  const existing = await db.integrations.find(station.id, "smtp");
  // A blank password box means keep the saved one, which the form never receives. Only for the same
  // server, port, security and username: otherwise anyone who can change these settings could send
  // the saved password to a server of their own, just by pressing Send test.
  const before = emailSettingsSchema.safeParse(existing?.config);
  const sameServer =
    before.success && before.data.host.toLowerCase() === config.host.toLowerCase() && before.data.port === config.port && before.data.security === config.security && before.data.username === config.username;
  if (!password && existing?.secret && config.username && !sameServer) {
    return { ok: false, fields: { password: "Enter the password again: the server or username has changed." } };
  }
  const secret = password ? encryptSecret(password, getEnv().ENCRYPTION_KEY, secretContext(station.id)) : sameServer ? (existing?.secret ?? null) : null;
  await db.integrations.upsert({ stationId: station.id, type: "smtp", config, secret, status: "unverified" });
  await db.activityLogs.record({ stationId: station.id, actorId: user.id, action: "email.settings_updated", summary: `${user.name} updated the email settings` });
  return { ok: true, message: "Email settings saved." };
}

export async function removeEmailSettings({ db, user, station }: Context): Promise<FormResult> {
  if (!can(user.role, "integrations.manage")) return DENIED;
  const existing = await db.integrations.find(station.id, "smtp");
  if (existing) await db.integrations.delete(existing.id);
  return { ok: true, message: "Email turned off." };
}

export interface EmailBrand {
  name: string;
  primaryColor: string;
}

export interface EmailContent {
  subject: string;
  heading: string;
  paragraphs: string[];
  action?: { label: string; url: string };
  /** Rich text from the newsletter editor. Sanitized here, whatever the caller did. */
  richHtml?: string;
  footer?: string;
}

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);

/** Keeps where links go, because a text-only reader still needs the way to unsubscribe. */
const toPlainText = (html: string) =>
  html
    .replace(/<a\s[^>]*href="([^"]*)"[^>]*>(.*?)<\/a>/gi, "$2: $1")
    .replace(/<\/(p|h[1-6]|li|div)>|<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCharCode(Number(code)))
    .replace(/&amp;/g, "&")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

export function renderEmail(brand: EmailBrand, content: EmailContent): Omit<OutgoingEmail, "to"> {
  const rich = content.richHtml ? sanitizeRichText(content.richHtml).replace(/<img /g, '<img style="max-width:100%;height:auto" ') : "";
  const paragraphs = content.paragraphs.map((paragraph) => `<p style="margin:0 0 16px;line-height:1.5">${escapeHtml(paragraph)}</p>`).join("");
  const action = content.action
    ? `<p style="margin:24px 0"><a href="${escapeHtml(content.action.url)}" style="display:inline-block;padding:12px 20px;border-radius:8px;background:${brand.primaryColor};color:${readableInk(brand.primaryColor)};font-weight:600;text-decoration:none">${escapeHtml(content.action.label)}</a></p>`
    : "";
  const footer = content.footer ? `<p style="margin:24px 0 0;font-size:13px;color:#667085">${content.footer}</p>` : "";
  const html = `<!doctype html><html><body style="margin:0;padding:24px;background:#f4f4f7;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#101018"><div style="max-width:560px;margin:0 auto;padding:32px;border-radius:12px;background:#ffffff"><p style="margin:0 0 24px;font-weight:700;color:#667085">${escapeHtml(brand.name)}</p><h1 style="margin:0 0 16px;font-size:22px;line-height:1.3">${escapeHtml(content.heading)}</h1>${paragraphs}${rich}${action}${footer}</div></body></html>`;

  const lines = [content.heading, "", ...content.paragraphs, ...(rich ? [toPlainText(rich)] : []), ...(content.action ? [`${content.action.label}: ${content.action.url}`] : [])];
  if (content.footer) lines.push("", toPlainText(content.footer));
  return { subject: content.subject, text: lines.join("\n"), html };
}

const queueState = globalThis as typeof globalThis & { __auvyraEmailQueue?: { running: boolean; paused: boolean } };
const queue = (queueState.__auvyraEmailQueue ??= { running: false, paused: false });

/** Tests send batches themselves, so nothing happens behind their back. */
export const pauseEmailQueue = (paused: boolean) => {
  queue.paused = paused;
};

/** Sends until the queue is empty, a batch at a time, so a page never waits on a mail server. */
export function wakeEmailQueue(db: DatabaseAdapter): void {
  if (queue.running || queue.paused) return;
  queue.running = true;
  const run = async () => {
    try {
      for (;;) {
        const { remaining, stalled } = await sendQueuedEmails(db);
        if (remaining === 0 || stalled) return;
        await new Promise((resolve) => setTimeout(resolve, BATCH_PAUSE_MS));
      }
    } catch {
      // The next wake, or the worker's next pass, picks up whatever is left.
    } finally {
      queue.running = false;
    }
  };
  void run();
}

/** Returns false when no mail server is set up, so callers can fall back. */
export async function queueEmail(db: DatabaseAdapter, stationId: string, to: string, message: Omit<OutgoingEmail, "to">): Promise<boolean> {
  if (!(await isEmailReady(db, stationId))) return false;
  await db.records.create({ stationId, kind: "email", status: "queued", data: { to, subject: message.subject, text: message.text, html: message.html } });
  wakeEmailQueue(db);
  return true;
}

const queuedEmailSchema = z.object({ to: z.string(), subject: z.string(), text: z.string(), html: z.string() });
const campaignSchema = z.object({
  subject: z.string().trim().min(1, "Write a subject").max(200),
  html: z.string().max(200_000),
});
const campaignDataSchema = campaignSchema.extend({
  sentCount: z.number().default(0),
  failedCount: z.number().default(0),
  sentAt: z.string().nullable().default(null),
});

export const campaignData = (record: StationRecord) => {
  const parsed = campaignDataSchema.safeParse(record.data);
  return parsed.success ? parsed.data : null;
};

const signLink = (purpose: string, id: string) => createHmac("sha256", getEnv().ENCRYPTION_KEY).update(`email-link:${purpose}:${id}`).digest("base64url");

/** Signed, so a link cannot be guessed or changed to point at someone else's address. */
export function checkEmailLink(purpose: "confirm" | "unsubscribe", id: string, token: string): boolean {
  const expected = Buffer.from(signLink(purpose, id));
  const given = Buffer.from(token);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

function emailLink(path: string, purpose: "confirm" | "unsubscribe", id: string): string {
  const base = getEnv().APP_URL.replace(/\/$/, "");
  return `${base}${path}?id=${encodeURIComponent(id)}&token=${signLink(purpose, id)}`;
}

/** The newsletter asks people to confirm, so nobody can sign up someone else's address. */
export async function queueSubscriptionConfirmation(db: DatabaseAdapter, station: Station, subscriber: StationRecord, email: string): Promise<void> {
  const message = renderEmail(
    { name: station.name, primaryColor: station.branding.primaryColor },
    {
      subject: `Confirm your sign-up to ${station.name}`,
      heading: "One more step",
      paragraphs: [`Someone asked to get emails from ${station.name} at this address. If that was you, confirm below. If not, you can ignore this email.`],
      action: { label: "Confirm my sign-up", url: emailLink("/newsletter/confirm", "confirm", subscriber.id) },
    },
  );
  await queueEmail(db, station.id, email, message);
}

/** A page can link to /news/today, but an email needs the whole address. */
const withFullLinks = (html: string) => html.replace(/(href|src)="\/(?!\/)/g, (_, attribute: string) => `${attribute}="${siteLink("/")}`);

function newsletterMessage(station: Station, campaign: z.infer<typeof campaignSchema>, subscriberId: string, to: string): OutgoingEmail {
  const unsubscribe = emailLink("/newsletter/unsubscribe", "unsubscribe", subscriberId);
  const oneClick = `${getEnv().APP_URL.replace(/\/$/, "")}/api/newsletter/unsubscribe?id=${encodeURIComponent(subscriberId)}&token=${signLink("unsubscribe", subscriberId)}`;
  const rendered = renderEmail(
    { name: station.name, primaryColor: station.branding.primaryColor },
    {
      subject: campaign.subject,
      heading: campaign.subject,
      paragraphs: [],
      richHtml: withFullLinks(campaign.html),
      footer: `You are getting this because you signed up at ${escapeHtml(station.name)}. <a href="${escapeHtml(unsubscribe)}">Unsubscribe</a>`,
    },
  );
  return { ...rendered, to, headers: { "List-Unsubscribe": `<${oneClick}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" } };
}

/** Newsletters also wait here for a mail server, so an outage only pauses them. */
async function finishCampaign(db: DatabaseAdapter, record: StationRecord) {
  const filter = { stationId: record.stationId, kind: "email" as const, parentId: record.id };
  if ((await db.records.count({ ...filter, status: "queued" })) > 0) return;
  const [sentCount, failedCount] = await Promise.all([db.records.count({ ...filter, status: "sent" }), db.records.count({ ...filter, status: "failed" })]);
  await db.records.update(record.id, { status: "sent", data: { ...record.data, sentCount, failedCount, sentAt: new Date().toISOString() } });
  await db.records.deleteByParent(record.stationId, record.id);
}

interface QueueTotals {
  sent: number;
  failed: number;
  remaining: number;
  stalled: boolean;
}

async function sendBatch(db: DatabaseAdapter, station: Station, connection: Connection, totals: QueueTotals, overrideDeliver?: Deliver) {
  const perPage = Math.min(100, Math.ceil(connection.settings.perMinute / BATCHES_PER_MINUTE));
  const { items, total } = await db.records.list({ stationId: station.id, kind: "email", status: "queued" }, { perPage });
  if (items.length === 0) return;

  const transport = overrideDeliver ? null : await openTransport(connection).catch(() => null);
  if (!overrideDeliver && !transport) {
    // The mail server's address is refused or can't be found: nothing is sent, and the emails wait.
    totals.stalled = true;
    return;
  }
  const deliver = overrideDeliver ?? transport!.deliver;
  const campaigns = new Map<string, StationRecord | null>();
  const prepared = async (item: StationRecord): Promise<OutgoingEmail | null> => {
    if (!item.parentId) return queuedEmailSchema.parse(item.data);
    // The newsletter may have been deleted since this batch began, which stops the rest of it.
    if (!(await db.records.findById(item.id))) return null;
    if (!campaigns.has(item.parentId)) campaigns.set(item.parentId, await db.records.findById(item.parentId));
    const campaign = campaigns.get(item.parentId);
    const subscriber = item.value ? await db.records.findById(item.value) : null;
    const address = typeof subscriber?.data.email === "string" ? subscriber.data.email : null;
    const content = campaign ? campaignData(campaign) : null;
    // Someone who unsubscribed after the send began is simply passed over.
    return content && address && subscriber?.status === "subscribed" ? newsletterMessage(station, content, subscriber.id, address) : null;
  };

  let handled = 0;
  try {
    for (const item of items) {
      try {
        const message = await prepared(item);
        if (message) await deliver(message);
        handled += 1;
        if (message) totals.sent += 1;
        if (!message) await db.records.update(item.id, { status: "skipped" });
        else if (item.parentId) await db.records.update(item.id, { status: "sent" });
        else await db.records.delete(item.id);
      } catch (error) {
        if (isNotFoundError(error)) continue;
        // The rest of the batch would only fail too, and this email has done nothing wrong.
        if (isServerProblem(error)) {
          totals.stalled = true;
          break;
        }
        const attempts = Number(item.data.attempts ?? 0) + 1;
        const giveUp = attempts >= MOST_ATTEMPTS;
        await db.records.update(item.id, { status: giveUp ? "failed" : "queued", data: { ...item.data, attempts } });
        if (giveUp) {
          handled += 1;
          totals.failed += 1;
        }
      }
    }
  } finally {
    transport?.close();
  }
  totals.remaining += total - handled;
}

/**
 * One pass over the queue. A password-reset link should not sit in the database
 * after it has gone, so one-off emails are deleted. Newsletter rows hold no address.
 */
export async function sendQueuedEmails(db: DatabaseAdapter, overrideDeliver?: Deliver): Promise<QueueTotals> {
  const totals: QueueTotals = { sent: 0, failed: 0, remaining: 0, stalled: false };
  const { items: stations } = await db.stations.list({ perPage: 100 });

  for (const station of stations) {
    const connection = readConnection(await db.integrations.find(station.id, "smtp"));
    if (connection) await sendBatch(db, station, connection, totals, overrideDeliver);
    // Checked on every pass, so one still finishes if a restart came just after its last email.
    const { items: sending } = await db.records.list({ stationId: station.id, kind: "campaign", status: "sending" }, { perPage: 20 });
    for (const campaign of sending) await finishCampaign(db, campaign);
  }
  return totals;
}

export async function sendTestEmail({ db, user, station }: Context): Promise<FormResult> {
  if (!can(user.role, "integrations.manage")) return DENIED;
  const integration = await db.integrations.find(station.id, "smtp");
  const connection = readConnection(integration);
  if (!integration || !connection) return { ok: false, message: "Save your email settings first." };
  let transport: Awaited<ReturnType<typeof openTransport>>;
  try {
    transport = await openTransport(connection);
  } catch (error) {
    await db.integrations.markChecked(integration.id, "error");
    return {
      ok: false,
      message:
        error instanceof AzuraCastError || (error as { code?: string })?.code === "blocked_url"
          ? "That mail server is on a private network. Set AZURACAST_ALLOW_PRIVATE_NETWORKS=true if it's on your own network."
          : "Could not find the mail server. Check its address.",
    };
  }
  const message = renderEmail(
    { name: station.name, primaryColor: station.branding.primaryColor },
    { subject: `Test email from ${station.name}`, heading: "Your email settings work", paragraphs: ["Auvyra can now send email for your station."] },
  );
  try {
    await transport.deliver({ ...message, to: user.email });
    await db.integrations.markChecked(integration.id, "connected");
    return { ok: true, message: `Test email sent to ${user.email}.` };
  } catch (error) {
    await db.integrations.markChecked(integration.id, "error");
    return { ok: false, message: describeFailure(error) };
  } finally {
    transport.close();
  }
}

const NO_NEWSLETTER: FormResult = { ok: false, message: "You do not have permission to send newsletters." };
const GONE: FormResult = { ok: false, message: "That newsletter no longer exists." };

async function findCampaign(db: DatabaseAdapter, stationId: string, id: string) {
  const record = await db.records.findById(id);
  return record?.stationId === stationId && record.kind === "campaign" ? record : null;
}

export async function saveCampaign({ db, user, station }: Context, id: string | null, input: unknown): Promise<FormResult> {
  if (!can(user.role, "community.manage")) return NO_NEWSLETTER;
  const parsed = campaignSchema.safeParse(input);
  if (!parsed.success) return fieldErrors(parsed.error);
  const fields = { subject: parsed.data.subject, html: sanitizeRichText(parsed.data.html) };
  if (!id) return { ok: true, id: (await db.records.create({ stationId: station.id, kind: "campaign", status: "draft", data: fields })).id };
  const existing = await findCampaign(db, station.id, id);
  if (!existing) return GONE;
  if (existing.status !== "draft") return { ok: false, message: "This newsletter has already gone out." };
  await db.records.update(id, { data: fields });
  return { ok: true, id, message: "Saved." };
}

export async function sendCampaignTest({ db, user, station }: Context, id: string): Promise<FormResult> {
  if (!can(user.role, "community.manage")) return NO_NEWSLETTER;
  const record = await findCampaign(db, station.id, id);
  const content = record ? campaignData(record) : null;
  if (!content) return GONE;
  const message = newsletterMessage(station, content, id, user.email);
  const queued = await queueEmail(db, station.id, user.email, { subject: `Test: ${message.subject}`, text: message.text, html: message.html });
  return queued ? { ok: true, message: `Test sent to ${user.email}.` } : { ok: false, message: "Set up email under Integrations first." };
}

/** One queue row per subscriber, and the key means nobody gets it twice whatever goes wrong. */
export async function sendCampaign({ db, user, station }: Context, id: string): Promise<FormResult> {
  if (!can(user.role, "community.manage")) return NO_NEWSLETTER;
  const record = await findCampaign(db, station.id, id);
  const content = record ? campaignData(record) : null;
  if (!record || !content) return GONE;
  if (record.status !== "draft") return { ok: false, message: "This newsletter has already gone out." };
  if (!toPlainText(content.html) && !content.html.includes("<img")) return { ok: false, message: "Write your newsletter first." };
  if (!(await isEmailReady(db, station.id))) return { ok: false, message: "Set up email under Integrations first." };

  const stationId = station.id;
  let total = 0;
  for (let page = 1, totalPages = 1; page <= totalPages; page += 1) {
    const result = await db.records.list({ stationId, kind: "subscriber", status: "subscribed" }, { page, perPage: 100 });
    totalPages = result.totalPages;
    for (const subscriber of result.items) {
      total += 1;
      await db.records.create({ stationId, kind: "email", parentId: record.id, uniqueKey: `${record.id}:${subscriber.id}`, value: subscriber.id, status: "queued" }).catch((error: unknown) => {
        if (!isConflictError(error)) throw error;
      });
    }
  }
  if (total === 0) return { ok: false, message: "You have no confirmed subscribers yet." };
  await db.records.update(record.id, { status: "sending" });
  await db.activityLogs.record({ stationId, actorId: user.id, action: "newsletter.sent", summary: `${user.name} sent a newsletter to ${total} ${total === 1 ? "subscriber" : "subscribers"}` });
  wakeEmailQueue(db);
  return { ok: true, message: `Sending to ${total} ${total === 1 ? "subscriber" : "subscribers"}.` };
}

export async function campaignProgress(db: DatabaseAdapter, record: StationRecord) {
  const filter = { stationId: record.stationId, kind: "email" as const, parentId: record.id };
  const [queued, sent, failed] = await Promise.all([db.records.count({ ...filter, status: "queued" }), db.records.count({ ...filter, status: "sent" }), db.records.count({ ...filter, status: "failed" })]);
  return { queued, sent, failed };
}

export async function deleteCampaign({ db, user, station }: Context, id: string): Promise<FormResult> {
  if (!can(user.role, "community.manage")) return NO_NEWSLETTER;
  const record = await findCampaign(db, station.id, id);
  if (!record) return GONE;
  await db.records.deleteByParent(station.id, id);
  await db.records.delete(id);
  return { ok: true };
}

export async function confirmSubscription(db: DatabaseAdapter, stationId: string, id: string, token: string): Promise<FormResult> {
  const record = checkEmailLink("confirm", id, token) ? await db.records.findById(id) : null;
  if (record?.stationId !== stationId || record.kind !== "subscriber") return { ok: false, message: "That link is not valid. Try signing up again." };
  await db.records.update(id, { status: "subscribed", data: { ...record.data, consentedAt: new Date().toISOString() } });
  return { ok: true, message: "You are signed up. Thanks!" };
}

/** Deletes the address outright, because nothing here needs it once someone has left. */
export async function unsubscribe(db: DatabaseAdapter, stationId: string, id: string, token: string): Promise<FormResult> {
  if (!checkEmailLink("unsubscribe", id, token)) return { ok: false, message: "That link is not valid." };
  const record = await db.records.findById(id);
  if (record?.stationId === stationId && record.kind === "subscriber") await db.records.delete(id);
  return { ok: true, message: "You have been unsubscribed." };
}

/** Links in account emails, built in one place so they all use the public address. */
export const siteLink = (path: string) => `${getEnv().APP_URL.replace(/\/$/, "")}${path}`;

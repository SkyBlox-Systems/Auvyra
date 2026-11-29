import { randomUUID } from "node:crypto";
import { guardedPost, isAddressAllowed, literalHost } from "@auvyra/azuracast";
import { decryptSecret, encryptSecret } from "@auvyra/config";
import type { DatabaseAdapter, Station, User } from "@auvyra/database";
import { z } from "zod";
import { can } from "../auth/permissions";
import { getEnv } from "../env";
import { fieldErrors, type FormResult } from "../forms";

import { WEBHOOK_EVENTS, type WebhookEvent } from "../webhook-events";
import { botRuntime } from "./discord-bot";

export { WEBHOOK_EVENTS, WEBHOOK_FORMATS, type WebhookEvent } from "../webhook-events";

const MOST_HOOKS = 5;
const TIMEOUT_MS = 5000;

const eventSchema = z.enum(Object.keys(WEBHOOK_EVENTS) as [WebhookEvent, ...WebhookEvent[]]);
const hookSchema = z.object({
  id: z.string().regex(/^[\w-]{1,40}$/),
  name: z.string().trim().min(1, "Give it a name").max(60),
  format: z.enum(["discord", "json"]),
  events: z.array(eventSchema).max(Object.keys(WEBHOOK_EVENTS).length),
  /** Posts published before a hook existed are never announced to it. */
  since: z.string(),
});
const configSchema = z.object({ hooks: z.array(hookSchema).max(MOST_HOOKS) });

export type Webhook = z.infer<typeof hookSchema>;

const secretContext = (stationId: string) => `integration:${stationId}:webhooks`;

async function load(db: DatabaseAdapter, stationId: string) {
  const integration = await db.integrations.find(stationId, "webhooks");
  const config = configSchema.safeParse(integration?.config);
  let urls: Record<string, string> = {};
  try {
    if (integration?.secret) urls = z.record(z.string(), z.string()).parse(JSON.parse(decryptSecret(integration.secret, getEnv().ENCRYPTION_KEY, secretContext(stationId))));
  } catch {
    // The encryption key changed, so each address has to be entered again.
  }
  return { integration, hooks: config.success ? config.data.hooks : [], urls };
}

/** What the settings screen shows. Webhook addresses act as passwords, so they stay on the server. */
export async function listWebhooks(db: DatabaseAdapter, stationId: string) {
  const { hooks, urls } = await load(db, stationId);
  return hooks.map((hook) => ({ ...hook, hasUrl: Boolean(urls[hook.id]) }));
}

/**
 * An address on the public internet, or on a private network only when that is allowed. A host name is
 * checked again, against what it resolves to, each time something is sent.
 */
function checkUrl(value: string): string | null {
  if (!URL.canParse(value)) return "Enter the full address, starting with https://";
  const url = new URL(value);
  if (url.protocol !== "https:" && url.protocol !== "http:") return "Use an http or https address";
  if (url.username || url.password) return "Leave the username and password out of the address";
  const host = literalHost(url);
  if (host === null) return null;
  if (!isAddressAllowed(host, { allowPrivateNetworks: true })) return "Auvyra never sends to that address";
  if (!isAddressAllowed(host, { allowPrivateNetworks: getEnv().AZURACAST_ALLOW_PRIVATE_NETWORKS })) {
    return "That address is on a private network. Set AZURACAST_ALLOW_PRIVATE_NETWORKS=true to send there";
  }
  return null;
}

const saveInput = z.object({
  id: z.string().nullable(),
  name: z.string(),
  format: z.enum(["discord", "json"]),
  events: z.array(eventSchema),
  url: z.string().trim().max(2048),
});

interface Context {
  db: DatabaseAdapter;
  user: User;
  station: Station;
}

const DENIED: FormResult = { ok: false, message: "You do not have permission to change webhooks." };

async function store(db: DatabaseAdapter, stationId: string, hooks: Webhook[], urls: Record<string, string>) {
  const secret = encryptSecret(JSON.stringify(urls), getEnv().ENCRYPTION_KEY, secretContext(stationId));
  await db.integrations.upsert({ stationId, type: "webhooks", config: { hooks }, secret, status: "unverified" });
}

export async function saveWebhook({ db, user, station }: Context, input: unknown): Promise<FormResult> {
  if (!can(user.role, "integrations.manage")) return DENIED;
  const parsed = saveInput.safeParse(input);
  if (!parsed.success) return fieldErrors(parsed.error);
  const { hooks, urls } = await load(db, station.id);
  const existing = parsed.data.id ? hooks.find((hook) => hook.id === parsed.data.id) : undefined;
  if (parsed.data.id && !existing) return { ok: false, message: "That webhook no longer exists." };
  if (!existing && hooks.length >= MOST_HOOKS) return { ok: false, message: `You can have up to ${MOST_HOOKS} webhooks.` };

  const id = existing?.id ?? randomUUID();
  const url = parsed.data.url || urls[id] || "";
  const urlError = url ? checkUrl(url) : "Paste the webhook address";
  const hook = hookSchema.safeParse({ id, name: parsed.data.name, format: parsed.data.format, events: [...new Set(parsed.data.events)], since: existing?.since ?? new Date().toISOString() });
  if (!hook.success || urlError) return { ok: false, fields: { ...(hook.success ? {} : ((fieldErrors(hook.error) as { fields?: Record<string, string> }).fields ?? {})), ...(urlError ? { url: urlError } : {}) }, message: "Check the highlighted fields." };

  await store(db, station.id, existing ? hooks.map((other) => (other.id === id ? hook.data : other)) : [...hooks, hook.data], { ...urls, [id]: url });
  await db.activityLogs.record({ stationId: station.id, actorId: user.id, action: "webhooks.updated", summary: `${user.name} saved the ${hook.data.name} webhook` });
  return { ok: true, id, message: "Webhook saved." };
}

export async function removeWebhook({ db, user, station }: Context, id: string): Promise<FormResult> {
  if (!can(user.role, "integrations.manage")) return DENIED;
  const { integration, hooks, urls } = await load(db, station.id);
  const remaining = hooks.filter((hook) => hook.id !== id);
  if (remaining.length === 0 && integration) await db.integrations.delete(integration.id);
  else await store(db, station.id, remaining, Object.fromEntries(Object.entries(urls).filter(([key]) => key !== id)));
  return { ok: true, message: "Webhook removed." };
}

export interface Announcement {
  title: string;
  description?: string;
  url?: string;
  imageUrl?: string | null;
}

export type Deliver = (url: string, body: unknown) => Promise<number>;

const defaultDeliver: Deliver = (url, body) => guardedPost(url, body, { allowPrivateNetworks: getEnv().AZURACAST_ALLOW_PRIVATE_NETWORKS, timeoutMs: TIMEOUT_MS });

const clip = (value: string, length: number) => (value.length > length ? `${value.slice(0, length - 1)}…` : value);

/** Discord's own format, with mentions switched off so a post title can never ping everyone. */
export function formatAnnouncement(hook: Pick<Webhook, "format">, station: Pick<Station, "name" | "branding">, event: WebhookEvent | "test", announcement: Announcement) {
  if (hook.format === "json") {
    return { event, station: station.name, title: announcement.title, description: announcement.description ?? "", url: announcement.url ?? null, imageUrl: announcement.imageUrl ?? null, sentAt: new Date().toISOString() };
  }
  const color = Number.parseInt(station.branding.primaryColor.replace("#", ""), 16);
  return {
    username: clip(station.name, 80),
    allowed_mentions: { parse: [] },
    embeds: [
      {
        title: clip(announcement.title, 256),
        ...(announcement.description ? { description: clip(announcement.description, 2000) } : {}),
        ...(announcement.url ? { url: announcement.url } : {}),
        ...(announcement.imageUrl ? { thumbnail: { url: announcement.imageUrl } } : {}),
        ...(Number.isFinite(color) ? { color } : {}),
        timestamp: new Date().toISOString(),
      },
    ],
  };
}

/**
 * Tells every webhook that asked for this event. One failing address never stops the rest,
 * and nothing it sends back is shown or stored.
 */
export async function sendEvent(db: DatabaseAdapter, station: Station, event: WebhookEvent, announcement: Announcement, options: { publishedAt?: Date; deliver?: Deliver } = {}): Promise<number> {
  // The station's own Discord bot posts it too, in its channel, if it's set to.
  await botRuntime()?.announce(event, announcement);
  const { hooks, urls } = await load(db, station.id);
  const deliver = options.deliver ?? defaultDeliver;
  let sent = 0;
  for (const hook of hooks) {
    const url = urls[hook.id];
    if (!url || !hook.events.includes(event)) continue;
    if (options.publishedAt && options.publishedAt < new Date(hook.since)) continue;
    try {
      const status = await deliver(url, formatAnnouncement(hook, station, event, announcement));
      if (status >= 200 && status < 300) sent += 1;
    } catch {
      // A channel that is down misses this one, and the next announcement tries again.
    }
  }
  return sent;
}

export async function hasEvent(db: DatabaseAdapter, stationId: string, event: WebhookEvent): Promise<boolean> {
  return (await load(db, stationId)).hooks.some((hook) => hook.events.includes(event));
}

export async function testWebhook({ db, user, station }: Context, id: string, deliver: Deliver = defaultDeliver): Promise<FormResult> {
  if (!can(user.role, "integrations.manage")) return DENIED;
  const { integration, hooks, urls } = await load(db, station.id);
  const hook = hooks.find((item) => item.id === id);
  const url = urls[id];
  if (!integration || !hook || !url) return { ok: false, message: "Save this webhook first." };
  try {
    const status = await deliver(url, formatAnnouncement(hook, station, "test", { title: `${station.name} is connected`, description: "This is a test from Auvyra. Announcements you chose will arrive here." }));
    const ok = status >= 200 && status < 300;
    await db.integrations.markChecked(integration.id, ok ? "connected" : "error");
    return ok ? { ok: true, message: "Sent. Check your channel." } : { ok: false, message: `That address turned the message away (status ${status}).` };
  } catch (error) {
    await db.integrations.markChecked(integration.id, "error");
    // Matched by code, since errors from packages are not always the same class here.
    if ((error as { code?: unknown })?.code === "blocked_url") return { ok: false, message: "Auvyra will not send to that address, because it is on a private or reserved network." };
    return { ok: false, message: "Could not reach that address." };
  }
}

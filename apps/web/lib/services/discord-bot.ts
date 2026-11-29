import "server-only";
import { decryptSecret, encryptSecret } from "@auvyra/config";
import type { DatabaseAdapter, User } from "@auvyra/database";
import { z } from "zod";
import { getEnv } from "../env";
import { fieldErrors, type FormResult } from "../forms";
import { WEBHOOK_EVENTS, type WebhookEvent } from "../webhook-events";

/**
 * The station's own Discord bot, run by the station's server. The station makes a bot in the
 * Discord Developer Portal and pastes its token here; the token is encrypted and never leaves the
 * server. The bot plays the station in voice channels, answers commands, shows the song in its
 * status, keeps a live "now playing" message, posts shows starting and live DJs in a channel, and
 * gives the team a staff channel where shoutouts can be approved.
 */
const SCOPE = "system";
const KEY = "discord.bot";
const STATE_KEY = "discord.bot.state";
const secretContext = "system:discord-bot:token";

/** View Channel, Send Messages, Embed Links, Read Message History, Connect and Speak: all the bot needs. */
export const BOT_PERMISSIONS = 1024 + 2048 + 16384 + 65536 + 1048576 + 2097152;

interface Stored {
  enabled?: boolean;
  token?: string;
  applicationId?: string;
  botName?: string;
  channelId?: string;
  events?: WebhookEvent[];
  presence?: boolean;
  nowPlayingChannelId?: string;
  voiceChannelId?: string;
  staffChannelId?: string;
}

interface Channels {
  /** Where shows starting, live DJs and the rest are posted. */
  channelId: string;
  events: WebhookEvent[];
  presence: boolean;
  /** Where the bot keeps one message up to date with the song on air. */
  nowPlayingChannelId: string;
  /** A voice channel the bot stays in, playing the station, all day. */
  voiceChannelId: string;
  /** Where the team sees shoutouts and song requests, and approves shoutouts. */
  staffChannelId: string;
}

export interface DiscordBotSettings extends Channels {
  enabled: boolean;
  hasToken: boolean;
  applicationId: string;
  botName: string;
}

/** What the bot runs with: the settings and the token itself. Server only. */
export interface DiscordBotConfig extends Channels {
  token: string;
  applicationId: string;
}

async function stored(db: DatabaseAdapter): Promise<Stored> {
  return ((await db.settings.get(SCOPE, KEY))?.value as Stored | undefined) ?? {};
}

const channelsOf = (saved: Stored): Channels => ({
  channelId: saved.channelId ?? "",
  events: saved.events ?? ["show.started", "live.started"],
  presence: saved.presence !== false,
  nowPlayingChannelId: saved.nowPlayingChannelId ?? "",
  voiceChannelId: saved.voiceChannelId ?? "",
  staffChannelId: saved.staffChannelId ?? "",
});

export async function loadDiscordBot(db: DatabaseAdapter): Promise<DiscordBotSettings> {
  const saved = await stored(db);
  return { enabled: saved.enabled === true && Boolean(saved.token), hasToken: Boolean(saved.token), applicationId: saved.applicationId ?? "", botName: saved.botName ?? "", ...channelsOf(saved) };
}

/** The bot's settings with its token, or null while it's off or the token can't be read. */
export async function discordBotConfig(db: DatabaseAdapter): Promise<DiscordBotConfig | null> {
  const saved = await stored(db);
  if (saved.enabled !== true || !saved.token || !saved.applicationId) return null;
  try {
    return { token: decryptSecret(saved.token, getEnv().ENCRYPTION_KEY, secretContext), applicationId: saved.applicationId, ...channelsOf(saved) };
  } catch {
    // ENCRYPTION_KEY changed: the dashboard asks for the token again.
    return null;
  }
}

const snowflake = z.union([z.literal(""), z.string().trim().regex(/^\d{15,22}$/, "Paste the channel's ID: right-click the channel in Discord, then Copy Channel ID.")]);
const settingsSchema = z.object({
  enabled: z.boolean(),
  /** Empty keeps the saved one. */
  token: z.string().trim().max(200).default(""),
  channelId: snowflake.default(""),
  events: z.array(z.enum(Object.keys(WEBHOOK_EVENTS) as [WebhookEvent, ...WebhookEvent[]])).default([]),
  presence: z.boolean().default(true),
  nowPlayingChannelId: snowflake.default(""),
  voiceChannelId: snowflake.default(""),
  staffChannelId: snowflake.default(""),
});

export type Fetcher = (url: string, init?: RequestInit) => Promise<Response>;
const discordApi = () => (process.env.DISCORD_API_URL || "https://discord.com/api/v10").replace(/\/$/, "");

/** Asks Discord who the token belongs to: the bot's ID (which is its application's) and name. */
export async function checkBotToken(token: string, fetcher: Fetcher = fetch): Promise<{ ok: true; id: string; name: string } | { ok: false; message: string }> {
  let response: Response;
  try {
    response = await fetcher(`${discordApi()}/users/@me`, { headers: { Authorization: `Bot ${token}` }, signal: AbortSignal.timeout(8000) });
  } catch {
    return { ok: false, message: "Couldn't reach Discord to check the token. Try again in a moment." };
  }
  if (response.status === 401) return { ok: false, message: "Discord didn't accept that token. Copy it again from your bot's page (Bot, then Reset Token)." };
  if (!response.ok) return { ok: false, message: `Discord answered ${response.status}. Try again in a moment.` };
  const body = (await response.json().catch(() => null)) as { id?: string; username?: string; bot?: boolean } | null;
  if (!body?.id || body.bot !== true) return { ok: false, message: "That token isn't a bot's. Use the token from your application's Bot page." };
  return { ok: true, id: body.id, name: body.username ?? "Bot" };
}

export async function saveDiscordBot({ db, user, stationId }: { db: DatabaseAdapter; user: User; stationId: string }, input: unknown, fetcher: Fetcher = fetch): Promise<FormResult> {
  const parsed = settingsSchema.safeParse(input);
  if (!parsed.success) return fieldErrors(parsed.error);
  const { enabled, token, ...channels } = parsed.data;
  const saved = await stored(db);
  if (enabled && !token && !saved.token) return { ok: false, fields: { token: "Paste your bot's token to turn the bot on." } };

  const next: Stored = { ...saved, enabled, ...channels };
  if (token) {
    const check = await checkBotToken(token, fetcher);
    if (!check.ok) return { ok: false, fields: { token: check.message } };
    next.token = encryptSecret(token, getEnv().ENCRYPTION_KEY, secretContext);
    next.applicationId = check.id;
    next.botName = check.name;
  }
  await db.settings.set(SCOPE, KEY, JSON.parse(JSON.stringify(next)) as Parameters<DatabaseAdapter["settings"]["set"]>[2]);
  if ((saved.enabled === true) !== enabled) {
    await db.activityLogs.record({ stationId, actorId: user.id, action: "discord.bot", summary: enabled ? "Turned the Discord bot on" : "Turned the Discord bot off" });
  }
  // The running bot picks the change up straight away.
  botRuntime()?.refresh();
  return { ok: true, message: enabled ? "Discord bot settings saved. It connects in a few seconds." : "Discord bot settings saved." };
}

/** Where the station's owner adds the bot to their server. */
export function botInviteUrl(applicationId: string): string {
  return `https://discord.com/oauth2/authorize?client_id=${applicationId}&scope=bot%20applications.commands&permissions=${BOT_PERMISSIONS}`;
}

/** A reminder someone asked for with /remind: a direct message shortly before a show starts. */
export interface Reminder {
  userId: string;
  show: string;
  startsAt: string;
}

/** What the bot remembers between restarts: its live message, and the reminders people asked for. */
export interface BotState {
  nowPlaying?: { channelId: string; messageId: string };
  reminders?: Reminder[];
}

export const MAX_REMINDERS = 500;
/** So one person can't use up everyone's. */
export const MAX_REMINDERS_EACH = 5;

export async function loadBotState(db: DatabaseAdapter): Promise<BotState> {
  return ((await db.settings.get(SCOPE, STATE_KEY))?.value as BotState | undefined) ?? {};
}

export async function saveBotState(db: DatabaseAdapter, state: BotState): Promise<void> {
  await db.settings.set(SCOPE, STATE_KEY, JSON.parse(JSON.stringify(state)) as Parameters<DatabaseAdapter["settings"]["set"]>[2]);
}

/** Adds a reminder, unless that person already has one for that show. False when the list is full. */
export async function addReminder(db: DatabaseAdapter, reminder: Reminder): Promise<"added" | "exists" | "full" | "too-many"> {
  const state = await loadBotState(db);
  const reminders = state.reminders ?? [];
  if (reminders.some((item) => item.userId === reminder.userId && item.startsAt === reminder.startsAt && item.show === reminder.show)) return "exists";
  if (reminders.filter((item) => item.userId === reminder.userId).length >= MAX_REMINDERS_EACH) return "too-many";
  if (reminders.length >= MAX_REMINDERS) return "full";
  await saveBotState(db, { ...state, reminders: [...reminders, reminder] });
  return "added";
}

/** The reminders now due (their show starts within the lead time), removed from the list. Past ones are dropped. */
export async function takeDueReminders(db: DatabaseAdapter, now: Date, leadMs: number): Promise<Reminder[]> {
  const state = await loadBotState(db);
  const reminders = state.reminders ?? [];
  const due = reminders.filter((item) => new Date(item.startsAt).getTime() - now.getTime() <= leadMs);
  if (due.length === 0) return [];
  await saveBotState(db, { ...state, reminders: reminders.filter((item) => !due.includes(item)) });
  // One that's already started (the station was down) isn't worth sending.
  return due.filter((item) => new Date(item.startsAt).getTime() > now.getTime());
}

/** The running bot, as the runtime publishes it on globalThis, so loading these settings never loads discord.js. */
export interface BotRuntime {
  status(): { state: "off" | "connecting" | "ready" | "error"; servers: number; message: string };
  refresh(): void;
  announce(event: WebhookEvent, announcement: { title: string; description?: string; url?: string; imageUrl?: string | null }): Promise<void>;
  /** A new shoutout, for the staff channel: with Approve and Hide buttons while it's waiting. */
  shoutout(shoutout: { id: string; name: string; message: string; status: string }): Promise<void>;
  /** A song someone requested, for the staff channel. */
  songRequested(song: { title: string; artist: string }): Promise<void>;
}

export function botRuntime(): BotRuntime | null {
  return (globalThis as typeof globalThis & { __auvyraDiscordBot?: BotRuntime }).__auvyraDiscordBot ?? null;
}

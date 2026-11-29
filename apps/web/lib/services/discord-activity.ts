import "server-only";
import { decryptSecret, encryptSecret } from "@auvyra/config";
import type { DatabaseAdapter, User } from "@auvyra/database";
import { z } from "zod";
import { getEnv } from "../env";
import { fieldErrors, type FormResult } from "../forms";

/**
 * The station as a Discord Activity: its player, inside Discord, where people in a call can listen
 * together. Each station makes its own Discord application and enters its ID and client secret
 * here. The secret is encrypted, and only used on the server to finish Discord's sign-in, so the
 * Activity can show "Listening to" on the listener's profile.
 *
 * Discord loads the Activity from the station's home page with frame_id, instance_id and platform
 * in the address; proxy.ts sends that to /discord-activity.
 */
const SCOPE = "system";
const KEY = "discord.activity";
const secretContext = "system:discord-activity:client-secret";
const TOKEN_URL = "https://discord.com/api/oauth2/token";
/** What Discord's URL mappings call the stream. */
export const STREAM_PREFIX = "/stream";

interface Stored {
  enabled?: boolean;
  applicationId?: string;
  clientSecret?: string;
}

export interface DiscordActivitySettings {
  enabled: boolean;
  applicationId: string;
  hasSecret: boolean;
}

async function stored(db: DatabaseAdapter): Promise<Stored> {
  return ((await db.settings.get(SCOPE, KEY))?.value as Stored | undefined) ?? {};
}

export async function loadDiscordActivity(db: DatabaseAdapter): Promise<DiscordActivitySettings> {
  const saved = await stored(db);
  return { enabled: saved.enabled === true && Boolean(saved.applicationId), applicationId: saved.applicationId ?? "", hasSecret: Boolean(saved.clientSecret) };
}

const settingsSchema = z.object({
  enabled: z.boolean(),
  applicationId: z.union([z.literal(""), z.string().trim().regex(/^\d{15,22}$/, "Paste the Application ID from the Discord Developer Portal. It's a long number.")]),
  /** Empty keeps the saved one. */
  clientSecret: z.string().trim().max(200).default(""),
});

export async function saveDiscordActivity({ db, user, stationId }: { db: DatabaseAdapter; user: User; stationId: string }, input: unknown): Promise<FormResult> {
  const parsed = settingsSchema.safeParse(input);
  if (!parsed.success) return fieldErrors(parsed.error);
  const { enabled, applicationId, clientSecret } = parsed.data;
  const saved = await stored(db);
  if (enabled && !applicationId) return { ok: false, fields: { applicationId: "Enter your Discord application's ID to turn the Activity on." } };
  const next: Stored = {
    enabled,
    applicationId,
    clientSecret: clientSecret ? encryptSecret(clientSecret, getEnv().ENCRYPTION_KEY, secretContext) : saved.clientSecret,
  };
  await db.settings.set(SCOPE, KEY, JSON.parse(JSON.stringify(next)) as Parameters<DatabaseAdapter["settings"]["set"]>[2]);
  if ((saved.enabled === true) !== enabled) {
    await db.activityLogs.record({ stationId, actorId: user.id, action: "discord.activity", summary: enabled ? "Turned the Discord Activity on" : "Turned the Discord Activity off" });
  }
  return { ok: true, message: "Discord Activity settings saved." };
}

export type Fetcher = (url: string, init?: RequestInit) => Promise<Response>;

/**
 * Finishes Discord's sign-in for the Activity: swaps the one-time code for an access token, which
 * the Activity needs to show what the listener is hearing on their profile. Only the token goes
 * back to the browser, never the secret.
 */
export async function exchangeDiscordCode(db: DatabaseAdapter, code: string, fetcher: Fetcher = fetch): Promise<{ ok: true; accessToken: string } | { ok: false; status: number }> {
  const saved = await stored(db);
  if (saved.enabled !== true || !saved.applicationId || !saved.clientSecret) return { ok: false, status: 404 };
  let secret: string;
  try {
    secret = decryptSecret(saved.clientSecret, getEnv().ENCRYPTION_KEY, secretContext);
  } catch {
    return { ok: false, status: 503 };
  }
  let response: Response;
  try {
    response = await fetcher(TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: saved.applicationId, client_secret: secret, grant_type: "authorization_code", code }),
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    return { ok: false, status: 502 };
  }
  const body = (await response.json().catch(() => null)) as { access_token?: unknown } | null;
  if (!response.ok || typeof body?.access_token !== "string") return { ok: false, status: response.status === 400 || response.status === 401 ? 400 : 502 };
  return { ok: true, accessToken: body.access_token };
}

/** The address Discord's URL mapping should point at, without the scheme, as the Developer Portal wants it. */
export function mappingTarget(url: string): string | null {
  try {
    const parsed = new URL(url);
    return parsed.host;
  } catch {
    return null;
  }
}

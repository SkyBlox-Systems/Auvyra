import type { DatabaseAdapter } from "@auvyra/database";
import { z } from "zod";

export const APP_OPTIONS_KEY = "app.config";

// The dashboard's form runs in the browser, so this file can only import database types.

const hexColor = z.union([z.literal(""), z.string().regex(/^#[0-9a-fA-F]{6}$/, "Use a six-digit colour such as #8B5CF6")]);
/** Links open outside the app, so only real web addresses: never a script or a link into another app. */
const webAddress = z
  .string()
  .trim()
  .max(500)
  .refine((value) => /^https:\/\//i.test(value) && URL.canParse(value), "Use a full address starting with https://");

export const APP_LINK_ICONS = { globe: "Website", heart: "Support us", cart: "Shop", ticket: "Tickets", chat: "Chat", mail: "Contact" } as const;
export type AppLinkIcon = keyof typeof APP_LINK_ICONS;

export const MOST_APP_LINKS = 4;

/** How the Auvyra listener app looks and behaves for this station. Read by the app through its API. */
export const appOptionsSchema = z.object({
  /** Buttons and highlights. Empty uses the station's own colour. */
  accent: hexColor.default(""),
  /** A line under the station's name on the Listen screen. Empty uses the station's tagline. */
  welcome: z.string().trim().max(120).default(""),
  /** What someone new to the station starts with. "ask" lets them choose on their first visit. */
  startIn: z.enum(["ask", "simple", "advanced"]).default("ask"),
  /** The tabs beside Listen. Requests follows the website's own switch for song requests. */
  schedule: z.boolean().default(true),
  news: z.boolean().default(true),
  /** What sits on the Listen screen. */
  recentlyPlayed: z.boolean().default(true),
  listenerCount: z.boolean().default(true),
  visualiser: z.boolean().default(true),
  /** Buttons at the bottom of the Listen screen, such as a shop or a donation page. */
  links: z
    .array(z.object({ label: z.string().trim().min(1, "Enter a label").max(24), url: webAddress, icon: z.enum(["globe", "heart", "cart", "ticket", "chat", "mail"]).default("globe") }))
    .max(MOST_APP_LINKS)
    .default([]),
});

export type AppOptions = z.infer<typeof appOptionsSchema>;

/** A malformed saved value must never break the app for listeners. */
export async function loadAppOptions(db: DatabaseAdapter, stationId: string): Promise<AppOptions> {
  const saved = await db.settings.get(stationId, APP_OPTIONS_KEY);
  const parsed = appOptionsSchema.safeParse(saved?.value ?? {});
  return parsed.success ? parsed.data : appOptionsSchema.parse({});
}

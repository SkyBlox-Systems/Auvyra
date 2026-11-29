import type { DatabaseAdapter } from "@auvyra/database";
import type { CSSProperties } from "react";
import { z } from "zod";
import { contrastRatio, readableInk } from "./branding";

export const SEASONAL_KEY = "site.seasonal";

// The seasonal form runs in the browser, so this file can only import database types.
const moment = z.union([z.literal(""), z.iso.datetime({ offset: true })]);

/** Each scheme has a pair for dark sites and a pair for light ones, so the text stays readable on both. */
export const SEASONAL_SCHEMES = {
  classic: { label: "Red, green and gold", dark: { primary: "#d42a3c", accent: "#f5c451" }, light: { primary: "#b3122a", accent: "#17633a" } },
  frost: { label: "Icy blue and white", dark: { primary: "#7dd3fc", accent: "#e0f2fe" }, light: { primary: "#0369a1", accent: "#0c4a6e" } },
} as const;

export type SeasonalScheme = keyof typeof SEASONAL_SCHEMES;

export const seasonalSchema = z
  .object({
    enabled: z.boolean().default(false),
    /** Optional. Empty means straight away. */
    startsAt: moment.default(""),
    /** Optional. The site goes back to its usual look by itself then. */
    endsAt: moment.default(""),
    snow: z.object({ enabled: z.boolean().default(true), amount: z.number().int().min(10).max(100).default(40) }).prefault({}),
    colours: z.object({ enabled: z.boolean().default(true), scheme: z.enum(["classic", "frost"]).default("classic") }).prefault({}),
    decorations: z.object({ lights: z.boolean().default(true), hat: z.boolean().default(true), cardSnow: z.boolean().default(false) }).prefault({}),
    countdown: z.boolean().default(true),
    greeting: z.object({ enabled: z.boolean().default(false), text: z.string().trim().max(160).default("") }).prefault({}),
  })
  .refine((value) => !value.startsAt || !value.endsAt || value.endsAt > value.startsAt, { path: ["endsAt"], message: "Finish after it starts" });

export type SeasonalConfig = z.infer<typeof seasonalSchema>;

export type SeasonalStatus = "off" | "scheduled" | "on" | "ended";

/** Switched on only counts inside its dates, so January takes the decorations down without anyone touching it. */
export function seasonalStatus(config: Pick<SeasonalConfig, "enabled" | "startsAt" | "endsAt">, now = new Date()): SeasonalStatus {
  if (!config.enabled) return "off";
  if (config.startsAt && new Date(config.startsAt) > now) return "scheduled";
  if (config.endsAt && new Date(config.endsAt) <= now) return "ended";
  return "on";
}

/** The festive colours as CSS variables, laid over the station's own. Its backgrounds and fonts stay as they are. */
export function seasonalColours(scheme: SeasonalScheme, background: string): CSSProperties {
  const dark = contrastRatio(background, "#ffffff") >= contrastRatio(background, "#000000");
  const { primary, accent } = SEASONAL_SCHEMES[scheme][dark ? "dark" : "light"];
  return { "--primary": primary, "--primary-foreground": readableInk(primary), "--secondary": accent, "--ring": accent } as CSSProperties;
}

/** Whole days until 25 December where the station is. Zero on the day, and null once it has passed. */
export function daysUntilChristmas(now: Date, timeZone: string): number | null {
  let parts: string;
  try {
    parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  } catch {
    parts = now.toISOString().slice(0, 10);
  }
  const [year, month, day] = parts.split("-").map(Number) as [number, number, number];
  const days = Math.round((Date.UTC(year, 11, 25) - Date.UTC(year, month - 1, day)) / 86_400_000);
  return days >= 0 ? days : null;
}

export function countdownText(days: number): string {
  if (days === 0) return "Merry Christmas!";
  if (days === 1) return "It's Christmas Eve: 1 day until Christmas";
  return `${days} days until Christmas`;
}

/** 1 December to 6 January around the coming Christmas, as the browser's local midnight. */
export function usualSeason(now = new Date()): { startsAt: string; endsAt: string } {
  // From 7 January the next Christmas is this year's.
  const year = now.getMonth() === 0 && now.getDate() < 7 ? now.getFullYear() - 1 : now.getFullYear();
  return { startsAt: new Date(year, 11, 1).toISOString(), endsAt: new Date(year + 1, 0, 6).toISOString() };
}

/** A malformed saved value must never break the public website. */
export async function loadSeasonal(db: DatabaseAdapter, stationId: string): Promise<SeasonalConfig> {
  const saved = await db.settings.get(stationId, SEASONAL_KEY);
  const parsed = seasonalSchema.safeParse(saved?.value ?? {});
  return parsed.success ? parsed.data : seasonalSchema.parse({});
}

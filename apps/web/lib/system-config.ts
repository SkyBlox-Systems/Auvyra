import type { DatabaseAdapter } from "@auvyra/database";
import { z } from "zod";

export const SYSTEM_CONFIG_KEY = "system.config";

// The system form runs in the browser, so this file can only import database types.
const optionalImage = z.union([z.literal(""), z.url({ protocol: /^https?$/ })]);

export const RETENTION_DAYS = [30, 90, 180, 365] as const;

/** How much the Media Library may hold, in GB. 0 is no limit. */
export const STORAGE_LIMITS_GB = [1, 2, 5, 10, 20, 50, 0] as const;

const moment = z.union([z.literal(""), z.iso.datetime({ offset: true })]);

const maintenanceSchema = z
  .object({
    enabled: z.boolean().default(false),
    message: z.string().trim().max(280).default(""),
    /** Optional. Empty means straight away. */
    startsAt: moment.default(""),
    /** Optional. The site reopens by itself then, and visitors are told when. */
    endsAt: moment.default(""),
    /** Visitors can still listen live while the website is closed. */
    keepPlayer: z.boolean().default(true),
  })
  .refine((value) => !value.startsAt || !value.endsAt || value.endsAt > value.startsAt, { path: ["endsAt"], message: "Finish after it starts" });

export const systemConfigSchema = z.object({
  maintenance: maintenanceSchema.default({ enabled: false, message: "", startsAt: "", endsAt: "", keepPlayer: true }),
  seo: z
    .object({ description: z.string().trim().max(200).default(""), shareImageUrl: optionalImage.default(""), allowIndexing: z.boolean().default(true) })
    .default({ description: "", shareImageUrl: "", allowIndexing: true }),
  /** Only an identifier is stored, so these fields cannot be used to inject a script. */
  analytics: z
    .object({
      plausibleDomain: z.union([z.literal(""), z.string().trim().regex(/^[a-z0-9.-]+\.[a-z]{2,}$/i, "Enter a domain such as example.com")]).default(""),
      googleId: z.union([z.literal(""), z.string().trim().regex(/^G-[A-Z0-9]{4,20}$/, "Enter a measurement ID such as G-ABC123")]).default(""),
    })
    .default({ plausibleDomain: "", googleId: "" }),
  retention: z
    .object({
      listenerDays: z.union([z.literal(30), z.literal(90), z.literal(180), z.literal(365)]).default(90),
      playDays: z.union([z.literal(30), z.literal(90), z.literal(180), z.literal(365)]).default(365),
    })
    .default({ listenerDays: 90, playDays: 365 }),
  moderation: z
    .object({
      /** Public text goes live without review. Blocked words are still held back. */
      autoApprove: z.boolean().default(false),
      blockedWords: z.string().max(4000).default(""),
    })
    .default({ autoApprove: false, blockedWords: "" }),
  streaming: z
    .object({
      /**
       * On a website served over https, browsers won't play a stream from a plain http AzuraCast.
       * Then the stream is passed through this website instead, so it plays.
       */
      passThrough: z.boolean().default(true),
    })
    .default({ passThrough: true }),
  storage: z
    .object({
      mediaLimitGb: z
        .number()
        .int()
        .refine((value) => (STORAGE_LIMITS_GB as readonly number[]).includes(value), "Choose one of the sizes offered")
        .default(5),
    })
    .default({ mediaLimitGb: 5 }),
});

export type SystemConfig = z.infer<typeof systemConfigSchema>;

export type MaintenanceStatus = "off" | "scheduled" | "on" | "ended";

/** Switched on only counts inside its window, so a finished window reopens the site without anyone touching it. */
export function maintenanceStatus(maintenance: SystemConfig["maintenance"], now = new Date()): MaintenanceStatus {
  if (!maintenance.enabled) return "off";
  if (maintenance.startsAt && new Date(maintenance.startsAt) > now) return "scheduled";
  if (maintenance.endsAt && new Date(maintenance.endsAt) <= now) return "ended";
  return "on";
}

/** A malformed saved value must never take the public website down. */
export async function loadSystemConfig(db: DatabaseAdapter, stationId: string): Promise<SystemConfig> {
  const saved = await db.settings.get(stationId, SYSTEM_CONFIG_KEY);
  const parsed = systemConfigSchema.safeParse(saved?.value ?? {});
  return parsed.success ? parsed.data : systemConfigSchema.parse({});
}

export async function saveSystemConfig(db: DatabaseAdapter, stationId: string, config: SystemConfig): Promise<void> {
  await db.settings.set(stationId, SYSTEM_CONFIG_KEY, config);
}

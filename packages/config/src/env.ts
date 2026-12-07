import { z } from "zod";

const flag = z
  .enum(["true", "false", "1", "0"])
  .default("false")
  .transform((value) => value === "true" || value === "1");

export const serverEnvSchema = z.object({
  DATABASE_PROVIDER: z.string().min(1).default("mongodb"),
  DATABASE_URL: z.string().min(1, "is required"),
  ENCRYPTION_KEY: z
    .string()
    .regex(/^[0-9a-fA-F]{64}$/, "must be 64 hexadecimal characters (32 bytes)"),
  SETUP_TOKEN: z.string().min(24, "must be at least 24 characters"),
  APP_URL: z.url().default("http://localhost:3000"),
  AZURACAST_ALLOW_PRIVATE_NETWORKS: flag,
  TRUST_PROXY: flag,
  /** How many proxies are in front of Auvyra, when TRUST_PROXY is on. One, unless a CDN sits in front of your web server. */
  TRUSTED_PROXY_HOPS: z.coerce.number().int().min(1).max(5).default(1),
  /** Where the dashboard's Get help page sends a support report, when the station's admin presses Send. */
  AUVYRA_SUPPORT_URL: z.url().default("https://auvyra.org/api/support"),
  /** Where the station checks for, and downloads, new versions of Auvyra. */
  /** Where the station sends its promotions, for auvyra.org's promotions page. */
  AUVYRA_PROMOTIONS_URL: z.url().default("https://auvyra.org/api/promotions"),
  AUVYRA_UPDATES_URL: z.url().default("https://auvyra.org/api/updates"),
  /** false turns automatic updates off on this server, whatever the Updates page says. Update now still works. */
  AUVYRA_AUTO_UPDATES: z
    .enum(["true", "false", "1", "0"])
    .default("true")
    .transform((value) => value === "true" || value === "1"),
  /** dev, test or public: which kind of build this server says it runs. Empty uses apps/web/build.json. */
  AUVYRA_CHANNEL: z.preprocess((value) => (value === "" ? undefined : value), z.enum(["dev", "test", "public"]).optional()),
  /** demo turns this server into the public demo: it sets itself up, locks risky settings, and resets every hour. */
  AUVYRA_MODE: z.enum(["normal", "demo"]).default("normal"),
  /** For the demo: the AzuraCast to show, read without an API key, and which of its stations. */
  AUVYRA_DEMO_AZURACAST_URL: z.string().default(""),
  AUVYRA_DEMO_STATION: z.string().default(""),
  /** For the demo: a Discord application, so the demo also opens as a Discord Activity. Both, or neither. */
  AUVYRA_DEMO_DISCORD_APP_ID: z.string().default(""),
  AUVYRA_DEMO_DISCORD_SECRET: z.string().default(""),
  /** For the demo: another station on the same AzuraCast, played instead on Christmas Day, UK time. */
  AUVYRA_DEMO_CHRISTMAS_STATION: z.string().default(""),
  /**
   * For the demo: the demo's real owner, made on every reset alongside the shared login. Nothing is locked
   * for them, and they can make what they've set up the demo's starting point. Both, or neither.
   */
  AUVYRA_DEMO_OWNER_EMAIL: z.string().trim().toLowerCase().default(""),
  AUVYRA_DEMO_OWNER_PASSWORD: z.string().default(""),
  /** Shared with the updater container. Docker Compose sets it; without it, updates are only announced. */
  UPDATES_DIR: z.string().default(""),
}).superRefine((env, context) => {
  if (env.AUVYRA_MODE === "demo" && env.DATABASE_PROVIDER !== "sqlite") {
    context.addIssue({ code: "custom", path: ["AUVYRA_MODE"], message: "demo needs DATABASE_PROVIDER=sqlite, because every reset starts a fresh database file" });
  }
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;

export class EnvironmentError extends Error {
  constructor(public readonly issues: string[]) {
    super(`Invalid environment configuration:\n${issues.map((issue) => `  - ${issue}`).join("\n")}`);
    this.name = "EnvironmentError";
  }
}

/** Issues name the variable and the rule, never the value, so secrets stay out of logs. */
export function parseServerEnv(source: Record<string, string | undefined>): ServerEnv {
  const result = serverEnvSchema.safeParse(source);
  if (result.success) return result.data;
  throw new EnvironmentError(
    result.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`),
  );
}

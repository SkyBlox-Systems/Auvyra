import "server-only";
import build from "@/build.json";
import { getEnv } from "./env";

/**
 * What kind of build this is, shown under the version. build.json says "test" while Auvyra is in
 * testing, and "public" once it's released. A server can say otherwise with AUVYRA_CHANNEL, and
 * `pnpm dev` is always a dev build.
 */
export type BuildChannel = "dev" | "test" | "public";

export const CHANNEL_LABELS: Record<BuildChannel, string> = { dev: "Dev build", test: "Test build", public: "Public build" };

export function buildChannel(): BuildChannel {
  const chosen = getEnv().AUVYRA_CHANNEL;
  if (chosen) return chosen;
  if (process.env.NODE_ENV !== "production") return "dev";
  return build.channel === "public" || build.channel === "dev" ? build.channel : "test";
}

import { afterEach, describe, expect, it, vi } from "vitest";
import build from "@/build.json";

const load = async () => {
  vi.resetModules();
  return import("./build-channel");
};

describe("the build channel", () => {
  afterEach(() => vi.unstubAllEnvs());

  const base = () => {
    vi.stubEnv("DATABASE_URL", "mongodb://127.0.0.1:27017/unused");
    vi.stubEnv("ENCRYPTION_KEY", "12".repeat(32));
    vi.stubEnv("SETUP_TOKEN", "a-setup-token-of-a-sensible-length");
  };

  it("is what build.json says in a production build, and dev while developing", async () => {
    base();
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("AUVYRA_CHANNEL", "");
    // "test" in the private repository while Auvyra is in testing, "public" in the public one.
    expect((await load()).buildChannel()).toBe(build.channel);
    vi.stubEnv("NODE_ENV", "development");
    expect((await load()).buildChannel()).toBe("dev");
  });

  it("can be set for a server with AUVYRA_CHANNEL", async () => {
    base();
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("AUVYRA_CHANNEL", "public");
    const { buildChannel, CHANNEL_LABELS } = await load();
    expect(CHANNEL_LABELS[buildChannel()]).toBe("Public build");
  });
});

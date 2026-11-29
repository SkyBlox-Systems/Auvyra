import { afterEach, describe, expect, it, vi } from "vitest";

const withAppUrl = async (appUrl: string) => {
  vi.resetModules();
  vi.stubEnv("DATABASE_URL", "mongodb://127.0.0.1:27017/unused");
  vi.stubEnv("ENCRYPTION_KEY", "34".repeat(32));
  vi.stubEnv("SETUP_TOKEN", "a-setup-token-of-a-sensible-length");
  vi.stubEnv("APP_URL", appUrl);
  return (await import("./azuracast")).secureArt;
};

describe("album art", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("is left out when browsers would block it: http pictures on an https station", async () => {
    const secureArt = await withAppUrl("https://radio.example.com");
    expect(secureArt("http://203.0.113.10/api/station/1/art/abc.jpg")).toBeNull();
    expect(secureArt("https://azura.example.com/art/abc.jpg")).toBe("https://azura.example.com/art/abc.jpg");
    expect(secureArt(null)).toBeNull();
  });

  it("is kept on a station that isn't on https, where browsers allow it", async () => {
    const secureArt = await withAppUrl("http://localhost:3000");
    expect(secureArt("http://203.0.113.10/api/station/1/art/abc.jpg")).toBe("http://203.0.113.10/api/station/1/art/abc.jpg");
  });
});

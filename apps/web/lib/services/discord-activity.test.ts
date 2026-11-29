import { createDatabase, type DatabaseAdapter, type Station, type User } from "@auvyra/database";
import { MongoMemoryServer } from "mongodb-memory-server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { pauseEmailQueue } from "./email";
import { exchangeDiscordCode, loadDiscordActivity, mappingTarget, saveDiscordActivity, type Fetcher } from "./discord-activity";

let server: MongoMemoryServer;
let db: DatabaseAdapter;
let station: Station;
let owner: User;

beforeAll(async () => {
  server = await MongoMemoryServer.create();
  vi.stubEnv("DATABASE_PROVIDER", "mongodb");
  vi.stubEnv("DATABASE_URL", server.getUri("auvyra-discord"));
  vi.stubEnv("ENCRYPTION_KEY", "4d".repeat(32));
  vi.stubEnv("SETUP_TOKEN", "a-setup-token-of-a-sensible-length");
  pauseEmailQueue(true);
  db = await createDatabase({ provider: "mongodb", url: server.getUri("auvyra-discord") });
  await db.connect();
  await db.initialize();
  station = await db.stations.create({ name: "Test FM", slug: "test-fm" });
  owner = await db.users.create({ email: "owner@example.com", name: "Olu", passwordHash: "x", role: "owner" });
});

afterAll(async () => {
  vi.unstubAllEnvs();
  pauseEmailQueue(false);
  await db.disconnect();
  await server.stop();
});

describe("the Discord Activity", () => {
  const context = () => ({ db, user: owner, stationId: station.id });

  it("is off until it has an application ID, and keeps the secret encrypted", async () => {
    expect(await loadDiscordActivity(db)).toEqual({ enabled: false, applicationId: "", hasSecret: false });
    expect(await saveDiscordActivity(context(), { enabled: true, applicationId: "" })).toMatchObject({ ok: false, fields: { applicationId: expect.any(String) } });
    expect(await saveDiscordActivity(context(), { enabled: true, applicationId: "12345" })).toMatchObject({ ok: false });
    expect(await saveDiscordActivity(context(), { enabled: true, applicationId: "123456789012345678", clientSecret: "the-client-secret" })).toMatchObject({ ok: true });
    expect(await loadDiscordActivity(db)).toEqual({ enabled: true, applicationId: "123456789012345678", hasSecret: true });
    expect(JSON.stringify((await db.settings.get("system", "discord.activity"))?.value)).not.toContain("the-client-secret");
    // Saving again without a secret keeps the one there.
    await saveDiscordActivity(context(), { enabled: true, applicationId: "123456789012345678" });
    expect((await loadDiscordActivity(db)).hasSecret).toBe(true);
  });

  it("swaps Discord's code for a token on the server, with the secret, and hands back only the token", async () => {
    const sent: { url: string; body: string }[] = [];
    const discord: Fetcher = async (url, init) => {
      sent.push({ url, body: String(init?.body) });
      return Response.json({ access_token: "the-access-token", token_type: "Bearer", scope: "identify rpc.activities.write" });
    };
    expect(await exchangeDiscordCode(db, "a-discord-code", discord)).toEqual({ ok: true, accessToken: "the-access-token" });
    expect(sent[0]?.url).toBe("https://discord.com/api/oauth2/token");
    expect(Object.fromEntries(new URLSearchParams(sent[0]!.body))).toEqual({
      client_id: "123456789012345678",
      client_secret: "the-client-secret",
      grant_type: "authorization_code",
      code: "a-discord-code",
    });
    expect(await exchangeDiscordCode(db, "a-used-code", async () => Response.json({ error: "invalid_grant" }, { status: 400 }))).toEqual({ ok: false, status: 400 });

    await saveDiscordActivity(context(), { enabled: false, applicationId: "123456789012345678" });
    expect(await exchangeDiscordCode(db, "a-discord-code", discord)).toEqual({ ok: false, status: 404 });
  });

  it("gives Discord's URL mappings the host, as the Developer Portal wants it", () => {
    expect(mappingTarget("https://radio.example.com")).toBe("radio.example.com");
    expect(mappingTarget("https://azura.example.com:8000/listen/station/radio.mp3")).toBe("azura.example.com:8000");
    expect(mappingTarget("not a url")).toBeNull();
  });
});

import { createDatabase, type DatabaseAdapter, type Station, type User } from "@auvyra/database";
import { MongoMemoryServer } from "mongodb-memory-server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { addReminder, botInviteUrl, checkBotToken, discordBotConfig, loadBotState, loadDiscordBot, MAX_REMINDERS, saveBotState, saveDiscordBot, takeDueReminders, type Fetcher } from "./discord-bot";
import { pauseEmailQueue } from "./email";

let server: MongoMemoryServer;
let db: DatabaseAdapter;
let station: Station;
let owner: User;

const TOKEN = "MTIzNDU2Nzg5MDEyMzQ1Njc4.Gh-abc.the-bot-token";

/** A stand-in for Discord's "who am I" endpoint. */
const discord: Fetcher = async (url, init) => {
  if (!url.endsWith("/users/@me")) return new Response(null, { status: 404 });
  const auth = (init?.headers as Record<string, string>).Authorization;
  if (auth === `Bot ${TOKEN}`) return Response.json({ id: "123456789012345678", username: "Night Harbor Bot", bot: true });
  if (auth === "Bot a-person-token") return Response.json({ id: "1", username: "someone", bot: false });
  return new Response(null, { status: 401 });
};

beforeAll(async () => {
  server = await MongoMemoryServer.create();
  vi.stubEnv("DATABASE_PROVIDER", "mongodb");
  vi.stubEnv("DATABASE_URL", server.getUri("auvyra-discord-bot"));
  vi.stubEnv("ENCRYPTION_KEY", "4d".repeat(32));
  vi.stubEnv("SETUP_TOKEN", "a-setup-token-of-a-sensible-length");
  pauseEmailQueue(true);
  db = await createDatabase({ provider: "mongodb", url: server.getUri("auvyra-discord-bot") });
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

describe("the Discord bot's settings", () => {
  const context = () => ({ db, user: owner, stationId: station.id });

  it("checks a token with Discord: a bot's, not a person's", async () => {
    expect(await checkBotToken(TOKEN, discord)).toEqual({ ok: true, id: "123456789012345678", name: "Night Harbor Bot" });
    expect(await checkBotToken("wrong", discord)).toMatchObject({ ok: false, message: expect.stringContaining("didn't accept") });
    expect(await checkBotToken("a-person-token", discord)).toMatchObject({ ok: false, message: expect.stringContaining("isn't a bot's") });
    const offline: Fetcher = () => Promise.reject(new Error("offline"));
    expect(await checkBotToken(TOKEN, offline)).toMatchObject({ ok: false, message: expect.stringContaining("Couldn't reach Discord") });
  });

  it("is off until it has a token Discord accepts, and keeps the token encrypted", async () => {
    expect(await loadDiscordBot(db)).toMatchObject({ enabled: false, hasToken: false, events: ["show.started", "live.started"], presence: true });
    expect(await discordBotConfig(db)).toBeNull();
    expect(await saveDiscordBot(context(), { enabled: true }, discord)).toMatchObject({ ok: false, fields: { token: expect.any(String) } });
    expect(await saveDiscordBot(context(), { enabled: true, token: "wrong" }, discord)).toMatchObject({ ok: false });
    expect(await saveDiscordBot(context(), { enabled: true, token: TOKEN, channelId: "not-a-channel" }, discord)).toMatchObject({ ok: false, fields: { channelId: expect.any(String) } });
    expect(await saveDiscordBot(context(), { enabled: true, token: TOKEN, channelId: "234567890123456789", events: ["show.started"], presence: false }, discord)).toMatchObject({ ok: true });

    const channels = { channelId: "234567890123456789", events: ["show.started"], presence: false, nowPlayingChannelId: "", voiceChannelId: "", staffChannelId: "" };
    expect(await loadDiscordBot(db)).toEqual({ enabled: true, hasToken: true, applicationId: "123456789012345678", botName: "Night Harbor Bot", ...channels });
    expect(JSON.stringify((await db.settings.get("system", "discord.bot"))?.value)).not.toContain(TOKEN);
    expect(await discordBotConfig(db)).toEqual({ token: TOKEN, applicationId: "123456789012345678", ...channels });

    // The live message, all-day voice and staff channels are saved, and checked like the first.
    expect(await saveDiscordBot(context(), { enabled: true, staffChannelId: "nope" }, discord)).toMatchObject({ ok: false, fields: { staffChannelId: expect.any(String) } });
    expect(await saveDiscordBot(context(), { enabled: true, ...channels, nowPlayingChannelId: "345678901234567890", voiceChannelId: "456789012345678901", staffChannelId: "567890123456789012" }, discord)).toMatchObject({ ok: true });
    expect(await discordBotConfig(db)).toMatchObject({ nowPlayingChannelId: "345678901234567890", voiceChannelId: "456789012345678901", staffChannelId: "567890123456789012" });

    // Saving again without the token keeps it; turning the bot off stops it.
    expect(await saveDiscordBot(context(), { enabled: false, channelId: "234567890123456789" }, discord)).toMatchObject({ ok: true });
    expect(await discordBotConfig(db)).toBeNull();
    expect((await loadDiscordBot(db)).hasToken).toBe(true);
  });

  it("invites the bot with only the permissions it uses", () => {
    const url = new URL(botInviteUrl("123456789012345678"));
    expect(url.searchParams.get("client_id")).toBe("123456789012345678");
    expect(url.searchParams.get("scope")).toBe("bot applications.commands");
    // View Channel, Send Messages, Embed Links, Read Message History, Connect and Speak.
    expect(Number(url.searchParams.get("permissions"))).toBe(1024 + 2048 + 16384 + 65536 + 1048576 + 2097152);
  });

  it("keeps reminders until 15 minutes before the show, once each, and drops ones that are too late", async () => {
    const now = new Date("2026-11-20T18:00:00Z");
    const soon = { userId: "1", show: "Harbour Lights", startsAt: "2026-11-20T18:10:00Z" };
    const later = { userId: "1", show: "Late Transit", startsAt: "2026-11-20T23:00:00Z" };
    const missed = { userId: "2", show: "Morning Fog", startsAt: "2026-11-20T06:00:00Z" };
    expect(await addReminder(db, soon)).toBe("added");
    expect(await addReminder(db, soon)).toBe("exists");
    expect(await addReminder(db, later)).toBe("added");
    expect(await addReminder(db, missed)).toBe("added");
    expect(await takeDueReminders(db, now, 15 * 60_000)).toEqual([soon]);
    expect((await loadBotState(db)).reminders).toEqual([later]);
    expect(await takeDueReminders(db, now, 15 * 60_000)).toEqual([]);

    // Five each at most, so one person can't fill the list.
    for (const hour of [1, 2, 3, 4]) expect(await addReminder(db, { userId: "1", show: `Show ${hour}`, startsAt: `2026-11-21T0${hour}:00:00Z` })).toBe("added");
    expect(await addReminder(db, { userId: "1", show: "One more", startsAt: "2026-11-21T09:00:00Z" })).toBe("too-many");
    expect(await addReminder(db, { userId: "3", show: "One more", startsAt: "2026-11-21T09:00:00Z" })).toBe("added");

    await saveBotState(db, { reminders: Array.from({ length: MAX_REMINDERS }, (_, index) => ({ userId: String(index), show: "x", startsAt: later.startsAt })) });
    expect(await addReminder(db, soon)).toBe("full");
  });
});

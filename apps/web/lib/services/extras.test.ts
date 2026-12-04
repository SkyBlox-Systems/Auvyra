import { randomUUID } from "node:crypto";
import { createDatabase, type DatabaseAdapter, type Station, type User, type UserRole } from "@auvyra/database";
import { MongoMemoryServer } from "mongodb-memory-server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { registerListener, setShowReminder } from "./accounts";
import { runAnnouncements } from "./announcer";
import { appDevicesFor, notifyAppDevices, saveAppDevice } from "./app-push";
import { hideChatMessage, muteChatSender, postChat, postStaffChat, readChat } from "./chat";
import { mailServerAddress, pauseEmailQueue, saveEmailSettings, sendQueuedEmails, type OutgoingEmail } from "./email";
import { dismissNotice, noticesFor, saveNotice } from "./notices";
import { listNotifications } from "./notifications";
import { flushViews, mostRead, recordView, viewsByPost } from "./views";
import { formatAnnouncement, listWebhooks, removeWebhook, saveWebhook, sendEvent, testWebhook } from "./webhooks";

const MODERATION = { autoApprove: true, blockedWords: "spam" };
const BROWSER = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/150 Safari/537.36";
const EMAIL = { host: "mail.example.com", port: 587, security: "starttls", username: "", password: "", fromName: "Test FM", fromEmail: "hello@example.com", perMinute: 600 };

let server: MongoMemoryServer;
let db: DatabaseAdapter;
let station: Station;

const makeUser = (role: UserRole): Promise<User> => db.users.create({ email: `${randomUUID()}@example.com`, name: `${role} person`, passwordHash: "x", role });
const staff = async (role: UserRole = "owner") => ({ db, user: await makeUser(role), stationId: station.id, station });
const sender = () => "a".repeat(32) + randomUUID().replaceAll("-", "");

beforeAll(async () => {
  vi.stubEnv("DATABASE_PROVIDER", "mongodb");
  vi.stubEnv("DATABASE_URL", "mongodb://127.0.0.1:27017/unused");
  vi.stubEnv("ENCRYPTION_KEY", "34".repeat(32));
  vi.stubEnv("SETUP_TOKEN", "a-setup-token-of-a-sensible-length");
  vi.stubEnv("APP_URL", "https://radio.example.com");
  pauseEmailQueue(true);
  server = await MongoMemoryServer.create();
  db = await createDatabase({ provider: "mongodb", url: server.getUri("auvyra-extras") });
  await db.connect();
  await db.initialize();
});

afterAll(async () => {
  vi.unstubAllEnvs();
  pauseEmailQueue(false);
  await db.disconnect();
  await server.stop();
});

beforeEach(async () => {
  const { items } = await db.stations.list({ perPage: 100 });
  for (const item of items) {
    for (const type of ["smtp", "webhooks"] as const) {
      const integration = await db.integrations.find(item.id, type);
      if (integration) await db.integrations.delete(integration.id);
    }
  }
  station = await db.stations.create({ name: "Test FM", slug: randomUUID() });
});

describe("live chat", () => {
  it("shows messages oldest first, and keeps out bots and blocked words", async () => {
    expect(await postChat(db, station.id, { name: "Kit", message: "Hello!", website: "" }, sender(), MODERATION)).toEqual({ ok: true });
    expect(await postChat(db, station.id, { name: "Bot", message: "Buy now", website: "http://spam" }, sender(), MODERATION)).toEqual({ ok: true });
    expect(await postChat(db, station.id, { name: "Sam", message: "cheap spam here", website: "" }, sender(), MODERATION)).toMatchObject({ ok: false });
    expect(await postChat(db, station.id, { name: "", message: "", website: "" }, sender(), MODERATION)).toMatchObject({ ok: false, fields: expect.any(Object) });
    await postChat(db, station.id, { name: "Ana", message: "Second", website: "" }, sender(), MODERATION);
    expect((await readChat(db, station.id)).map((message) => message.message)).toEqual(["Hello!", "Second"]);
  });

  it("asks someone to slow down", async () => {
    const me = sender();
    await postChat(db, station.id, { name: "Kit", message: "One", website: "" }, me, MODERATION);
    expect(await postChat(db, station.id, { name: "Kit", message: "Two", website: "" }, me, MODERATION)).toMatchObject({ ok: false, message: expect.stringContaining("Slow down") });
  });

  it("marks replies from the studio", async () => {
    const presenter = await staff("presenter");
    expect(await postStaffChat(presenter, "Thanks for listening")).toEqual({ ok: true });
    expect((await readChat(db, station.id)).at(-1)).toMatchObject({ name: "presenter person", message: "Thanks for listening", staff: true });
    expect(await postStaffChat(await staff("writer"), "Hi")).toMatchObject({ ok: false });
  });

  it("lets the team hide a message, or mute its sender for a day", async () => {
    const troll = sender();
    await postChat(db, station.id, { name: "Troll", message: "First", website: "" }, troll, MODERATION);
    await postChat(db, station.id, { name: "Kit", message: "Nice track", website: "" }, sender(), MODERATION);
    const [first] = await readChat(db, station.id);
    expect(await hideChatMessage(await staff("viewer"), first!.id)).toMatchObject({ ok: false });
    expect(await muteChatSender(await staff("presenter"), first!.id)).toMatchObject({ ok: true });
    expect((await readChat(db, station.id)).map((message) => message.message)).toEqual(["Nice track"]);
    expect(await postChat(db, station.id, { name: "Troll", message: "Back again", website: "" }, troll, MODERATION)).toMatchObject({ ok: false, message: "You cannot post in the chat right now." });

    const [kept] = await readChat(db, station.id);
    await hideChatMessage(await staff("editor"), kept!.id);
    expect(await readChat(db, station.id)).toEqual([]);
  });

  it("never mutes the team", async () => {
    await postStaffChat(await staff(), "Hello");
    const [message] = await readChat(db, station.id);
    expect(await muteChatSender(await staff(), message!.id)).toMatchObject({ ok: false });
  });
});

describe("webhooks", () => {
  const hook = { id: null, name: "Discord", format: "discord", events: ["show.started", "post.published"], url: "https://discord.com/api/webhooks/1/secret-token" };

  it("keeps the address secret, and needs permission", async () => {
    expect(await saveWebhook(await staff("editor"), hook)).toMatchObject({ ok: false });
    expect(await saveWebhook(await staff(), hook)).toMatchObject({ ok: true });
    const stored = await db.integrations.find(station.id, "webhooks");
    expect(JSON.stringify(stored)).not.toContain("secret-token");
    const [listed] = await listWebhooks(db, station.id);
    expect(listed).toMatchObject({ name: "Discord", hasUrl: true });
    expect(JSON.stringify(listed)).not.toContain("secret-token");
  });

  it("checks the address", async () => {
    expect(await saveWebhook(await staff(), { ...hook, url: "javascript:alert(1)" })).toMatchObject({ ok: false, fields: { url: expect.any(String) } });
    expect(await saveWebhook(await staff(), { ...hook, url: "https://user:pass@example.com/hook" })).toMatchObject({ ok: false, fields: { url: expect.any(String) } });
    expect(await saveWebhook(await staff(), { ...hook, url: "" })).toMatchObject({ ok: false, fields: { url: expect.any(String) } });
  });

  it("refuses private and reserved addresses written as numbers", async () => {
    for (const url of ["http://127.0.0.1:9/hook", "http://2130706433/hook", "http://[::ffff:7f00:1]/hook", "http://10.1.2.3/hook"]) {
      expect(await saveWebhook(await staff(), { ...hook, url }), url).toMatchObject({ ok: false, fields: { url: expect.stringContaining("private network") } });
    }
    for (const url of ["http://169.254.169.254/latest/meta-data", "http://[fd00:ec2::254]/", "http://0.0.0.0/"]) {
      expect(await saveWebhook(await staff(), { ...hook, url }), url).toMatchObject({ ok: false, fields: { url: "Auvyra never sends to that address" } });
    }
    expect(await saveWebhook(await staff(), { ...hook, url: "https://203.0.113.9/hook" })).toMatchObject({ ok: true });
  });

  it("only tells the hooks that asked, in their own format", async () => {
    const owner = await staff();
    await saveWebhook(owner, hook);
    await saveWebhook(owner, { ...hook, name: "Zapier", format: "json", events: ["station.air"], url: "https://hooks.example.com/abc" });
    const sent: { url: string; body: unknown }[] = [];
    const deliver = async (url: string, body: unknown) => {
      sent.push({ url, body });
      return 204;
    };
    expect(await sendEvent(db, station, "show.started", { title: "Breakfast is on air now" }, { deliver })).toBe(1);
    expect(sent[0]).toMatchObject({ url: "https://discord.com/api/webhooks/1/secret-token", body: { allowed_mentions: { parse: [] }, embeds: [{ title: "Breakfast is on air now" }] } });
    expect(await sendEvent(db, station, "station.air", { title: "Off air" }, { deliver })).toBe(1);
    expect(sent[1]).toMatchObject({ url: "https://hooks.example.com/abc", body: { event: "station.air", station: "Test FM", title: "Off air" } });
  });

  it("keeps going when one channel fails", async () => {
    const owner = await staff();
    await saveWebhook(owner, hook);
    await saveWebhook(owner, { ...hook, name: "Second", url: "https://discord.com/api/webhooks/2/x" });
    let calls = 0;
    const flaky = async () => {
      calls += 1;
      if (calls === 1) throw new Error("down");
      return 200;
    };
    expect(await sendEvent(db, station, "show.started", { title: "x" }, { deliver: flaky })).toBe(1);
  });

  it("tests one hook, and reports a refusal without repeating the reply", async () => {
    const owner = await staff();
    const saved = await saveWebhook(owner, hook);
    const id = (saved as { id: string }).id;
    expect(await testWebhook(owner, id, async () => 204)).toMatchObject({ ok: true });
    expect((await db.integrations.find(station.id, "webhooks"))?.status).toBe("connected");
    expect(await testWebhook(owner, id, async () => 404)).toMatchObject({ ok: false, message: expect.stringContaining("404") });
    const blocked = async () => {
      throw Object.assign(new Error("blocked"), { code: "blocked_url" });
    };
    expect(await testWebhook(owner, id, blocked)).toMatchObject({ ok: false, message: expect.stringContaining("private or reserved network") });
    expect(await removeWebhook(owner, id)).toMatchObject({ ok: true });
    expect(await listWebhooks(db, station.id)).toEqual([]);
  });

  it("formats a long title safely for Discord", () => {
    const body = formatAnnouncement({ format: "discord" }, { name: "Test FM", branding: { primaryColor: "#8b5cf6" } as Station["branding"] }, "show.started", { title: "@everyone ".repeat(60) }) as { embeds: { title: string; color: number }[] };
    expect(body.embeds[0]!.title.length).toBeLessThanOrEqual(256);
    expect(body.embeds[0]!.color).toBe(0x8b5cf6);
  });
});

describe("announcements", () => {
  async function capture() {
    const sent: { title: string }[] = [];
    const deliver = async (_url: string, body: unknown) => {
      sent.push({ title: (body as { embeds: { title: string }[] }).embeds[0]!.title });
      return 204;
    };
    return { sent, deliver };
  }

  async function subscribe(events: string[]) {
    await saveWebhook(await staff(), { id: null, name: "Discord", format: "discord", events, url: "https://discord.com/api/webhooks/1/x" });
  }

  it("announces a show as it starts, once", async () => {
    await subscribe(["show.started"]);
    const now = new Date("2030-06-12T10:01:00.000Z");
    await db.shows.create({ stationId: station.id, name: "Breakfast", slug: randomUUID(), timezone: "UTC", startDate: "2030-06-12", startTime: "10:00", durationMinutes: 60, status: "active" });
    await db.shows.create({ stationId: station.id, name: "Later", slug: randomUUID(), timezone: "UTC", startDate: "2030-06-12", startTime: "14:00", durationMinutes: 60, status: "active" });
    const { sent, deliver } = await capture();
    await runAnnouncements(db, { now, deliver });
    await runAnnouncements(db, { now: new Date(now.getTime() + 60_000), deliver });
    expect(sent.map((item) => item.title)).toEqual(["Breakfast is on air now"]);
  });

  it("announces what has just been published, and never old stories", async () => {
    await subscribe(["post.published"]);
    // A story from before the channel was connected is never sent to it.
    await db.news.create({ stationId: station.id, title: "Before", slug: "before", status: "published", publishedAt: new Date(Date.now() - 60_000) });
    await db.news.create({ stationId: station.id, title: "Just out", slug: "just-out", status: "published", publishedAt: new Date(Date.now() + 5) });
    await new Promise((resolve) => setTimeout(resolve, 20));
    const now = new Date();
    await db.news.create({ stationId: station.id, title: "Last week", slug: "last-week", status: "published", publishedAt: new Date(now.getTime() - 7 * 86_400_000) });
    await db.news.create({ stationId: station.id, title: "A draft", slug: "a-draft" });
    const { sent, deliver } = await capture();
    await runAnnouncements(db, { now, deliver });
    await runAnnouncements(db, { now, deliver });
    expect(sent.map((item) => item.title)).toEqual(["Just out"]);
  });

  it("announces a live DJ when they connect, not on start-up", async () => {
    await subscribe(["live.started"]);
    const { sent, deliver } = await capture();
    const states = [
      { isLive: true, streamerName: "DJ Kit" },
      { isLive: false, streamerName: "" },
      { isLive: true, streamerName: "DJ Ana" },
      { isLive: true, streamerName: "DJ Ana" },
    ];
    for (const [index, state] of states.entries()) await runAnnouncements(db, { now: new Date(Date.UTC(2030, 0, 1, 12, index)), deliver, live: async () => state });
    expect(sent.map((item) => item.title)).toEqual(["DJ Ana is live on Test FM"]);
  });

  it("reminds a listener before a show they saved, once", async () => {
    const { listener } = await registerListener(db, station, { name: "Robin", email: "robin@example.com", password: "a-long-listener-password", website: "" });
    await saveEmailSettings({ db, station, user: await makeUser("owner") }, EMAIL);
    // Reminders only go to an address its listener has confirmed.
    const account = (await db.records.findById(listener!.id))!;
    await db.records.update(account.id, { data: { ...account.data, verifiedAt: new Date().toISOString() } });
    const now = new Date("2030-06-12T09:50:00.000Z");
    const show = await db.shows.create({ stationId: station.id, name: "Breakfast", slug: randomUUID(), timezone: "UTC", startDate: "2030-06-12", startTime: "10:00", durationMinutes: 60, status: "active" });
    await setShowReminder(db, station.id, listener!.id, show.id, { title: "Breakfast" }, true);

    await runAnnouncements(db, { now });
    await runAnnouncements(db, { now: new Date(now.getTime() + 60_000) });
    const mail: OutgoingEmail[] = [];
    await sendQueuedEmails(db, async (message) => {
      mail.push(message);
    });
    expect(mail).toEqual([expect.objectContaining({ to: "robin@example.com", subject: "Breakfast starts at 10:00" })]);
    expect(mail[0]!.html).toContain("https://radio.example.com/listen");
  });

  it("leaves alone a listener who did not ask", async () => {
    const { listener } = await registerListener(db, station, { name: "Sam", email: "sam@example.com", password: "a-long-listener-password", website: "" });
    await saveEmailSettings({ db, station, user: await makeUser("owner") }, EMAIL);
    const show = await db.shows.create({ stationId: station.id, name: "Breakfast", slug: randomUUID(), timezone: "UTC", startDate: "2030-06-12", startTime: "10:00", durationMinutes: 60, status: "active" });
    await setShowReminder(db, station.id, listener!.id, show.id, { title: "Breakfast" }, false);
    await runAnnouncements(db, { now: new Date("2030-06-12T09:50:00.000Z") });
    expect(await db.records.count({ stationId: station.id, kind: "email" })).toBe(0);
  });
});

describe("most read", () => {
  it("counts reads without counting bots or refreshes", async () => {
    const post = await db.news.create({ stationId: station.id, title: "Big news", slug: randomUUID(), status: "published", publishedAt: new Date(Date.now() - 1000) });
    const view = { stationId: station.id, kind: "news" as const, postId: post.id, userAgent: BROWSER };
    expect(recordView(db, { ...view, visitor: "one" })).toBe(true);
    expect(recordView(db, { ...view, visitor: "one" })).toBe(false);
    expect(recordView(db, { ...view, visitor: "two" })).toBe(true);
    expect(recordView(db, { ...view, visitor: "three", userAgent: "Googlebot/2.1" })).toBe(false);
    expect((await viewsByPost(db, station.id, 7)).get(post.id)).toEqual({ kind: "news", views: 2 });
    recordView(db, { ...view, visitor: "four" });
    await flushViews(db);
    expect((await viewsByPost(db, station.id, 7)).get(post.id)?.views).toBe(3);
    expect(await db.records.count({ stationId: station.id, kind: "post_views" })).toBe(1);
  });

  it("ranks what is live, and drops what is not", async () => {
    const [popular, quiet, hidden] = await Promise.all(
      ["Popular", "Quiet", "Taken down"].map((title) => db.articles.create({ stationId: station.id, title, slug: randomUUID(), status: "published", publishedAt: new Date(Date.now() - 1000) })),
    );
    for (const [post, readers] of [[popular!, 3], [quiet!, 1], [hidden!, 5]] as const) {
      for (let index = 0; index < readers; index += 1) recordView(db, { stationId: station.id, kind: "articles", postId: post.id, visitor: `${post.id}-${index}`, userAgent: BROWSER });
    }
    await db.articles.update(hidden!.id, { status: "draft" });
    expect((await mostRead(db, station.id, { days: 7, limit: 5 })).map((item) => [item.title, item.views])).toEqual([
      ["Popular", 3],
      ["Quiet", 1],
    ]);
  });
});

describe("team notices", () => {
  const input = { title: "Studio closed Friday", body: "Use the backup studio.", roles: [], expiresAt: null };

  it("is posted by managers, and shown to the people it is for", async () => {
    expect(await saveNotice(await staff("editor"), null, input)).toMatchObject({ ok: false });
    await saveNotice(await staff(), null, input);
    await saveNotice(await staff(), null, { ...input, title: "Presenters only", roles: ["presenter"] });
    const titles = async (role: UserRole) => (await noticesFor(db, station.id, await makeUser(role))).map((notice) => notice.title);
    expect(await titles("presenter")).toEqual(["Presenters only", "Studio closed Friday"]);
    expect(await titles("writer")).toEqual(["Studio closed Friday"]);
    expect(await titles("owner")).toEqual(["Presenters only", "Studio closed Friday"]);
  });

  it("can be dismissed, and expires", async () => {
    const result = await saveNotice(await staff(), null, input);
    await saveNotice(await staff(), null, { ...input, title: "Old news", expiresAt: new Date(Date.now() - 1000).toISOString() });
    const me = await makeUser("viewer");
    expect((await noticesFor(db, station.id, me)).map((notice) => notice.title)).toEqual(["Studio closed Friday"]);
    await dismissNotice(db, me, (result as { id: string }).id);
    expect(await noticesFor(db, station.id, me)).toEqual([]);
    expect(await noticesFor(db, station.id, await makeUser("viewer"))).toHaveLength(1);
  });

  it("rings the bell only for the people it is meant for", async () => {
    await saveNotice(await staff(), null, { ...input, title: "Presenters only", roles: ["presenter"] });
    expect((await listNotifications(db, station.id, await makeUser("presenter"))).items.map((item) => item.title)).toContain("New notice: Presenters only");
    expect((await listNotifications(db, station.id, await makeUser("writer"))).items).toEqual([]);
  });

  it("does not ring the bell of whoever posted it", async () => {
    const poster = await staff();
    await saveNotice(poster, null, { ...input, title: "Mine" });
    expect((await listNotifications(db, station.id, poster.user)).unread).toBe(0);
    expect((await listNotifications(db, station.id, await makeUser("owner"))).items.map((item) => item.title)).toContain("New notice: Mine");
  });
});

describe("notifications in the app", () => {
  const token = (name: string) => `ExponentPushToken[${name}-xxxxxxxxxxxx]`;

  /** Stands in for Expo: records what was sent, and says a phone is gone when asked to. */
  function expo(gone: string[] = []) {
    const sent: { to: string; title: string; body: string; data: Record<string, string> }[] = [];
    const push = async (_url: string, init: RequestInit) => {
      const batch = JSON.parse(String(init.body)) as typeof sent;
      sent.push(...batch);
      return Response.json({ data: batch.map((item) => (gone.includes(item.to) ? { status: "error", details: { error: "DeviceNotRegistered" } } : { status: "ok" })) });
    };
    return { sent, push };
  }

  it("keeps what a phone follows, changes it, and forgets the phone when it follows nothing", async () => {
    expect((await saveAppDevice(db, station.id, { token: "not-a-token", live: true })).ok).toBe(false);
    expect(await saveAppDevice(db, station.id, { token: token("a"), live: true })).toEqual({ ok: true });
    expect(await saveAppDevice(db, station.id, { token: token("a"), live: false, shows: ["s1", "s1"] })).toEqual({ ok: true });
    const [device] = await appDevicesFor(db, station.id, () => true);
    expect(device).toMatchObject({ live: false, shows: ["s1"] });
    expect(await saveAppDevice(db, station.id, { token: token("a") })).toEqual({ ok: true });
    expect(await appDevicesFor(db, station.id, () => true)).toEqual([]);
  });

  it("tells phones following a show, or every show, when it starts, once", async () => {
    const now = new Date("2030-06-12T10:01:00.000Z");
    const breakfast = await db.shows.create({ stationId: station.id, name: "Breakfast", slug: randomUUID(), timezone: "UTC", startDate: "2030-06-12", startTime: "10:00", durationMinutes: 60, status: "active" });
    await saveAppDevice(db, station.id, { token: token("fan"), shows: [breakfast.id] });
    await saveAppDevice(db, station.id, { token: token("all"), allShows: true });
    await saveAppDevice(db, station.id, { token: token("other"), shows: ["another-show"] });
    const { sent, push } = expo();
    await runAnnouncements(db, { now, push });
    await runAnnouncements(db, { now: new Date(now.getTime() + 60_000), push });
    expect(sent.map((item) => item.to).sort()).toEqual([token("all"), token("fan")]);
    expect(sent[0]).toMatchObject({ title: "Breakfast is on air", data: { station: "https://radio.example.com", screen: "listen" } });
  });

  it("tells phones when a DJ goes live, alongside a webhook reading the same change", async () => {
    await saveWebhook(await staff(), { id: null, name: "Discord", format: "discord", events: ["live.started"], url: "https://discord.com/api/webhooks/1/x" });
    await saveAppDevice(db, station.id, { token: token("live"), live: true });
    const { sent, push } = expo();
    const posted: string[] = [];
    const deliver = async (_url: string, body: unknown) => {
      posted.push((body as { embeds: { title: string }[] }).embeds[0]!.title);
      return 204;
    };
    const states = [
      { isLive: false, streamerName: "" },
      { isLive: true, streamerName: "DJ Ana" },
      { isLive: true, streamerName: "DJ Ana" },
    ];
    for (const [index, state] of states.entries()) await runAnnouncements(db, { now: new Date(Date.UTC(2030, 0, 1, 12, index)), deliver, push, live: async () => state });
    expect(sent.map((item) => item.title)).toEqual(["DJ Ana is live"]);
    expect(posted).toEqual(["DJ Ana is live on Test FM"]);
  });

  it("forgets a phone that has removed the app", async () => {
    await saveAppDevice(db, station.id, { token: token("gone"), live: true });
    await saveAppDevice(db, station.id, { token: token("here"), live: true });
    const devices = await appDevicesFor(db, station.id, () => true);
    const { push } = expo([token("gone")]);
    expect(await notifyAppDevices(db, devices, { title: "t", body: "b", data: {} }, push)).toEqual({ sent: 1, forgotten: 1 });
    expect((await appDevicesFor(db, station.id, () => true)).map((device) => device.token)).toEqual([token("here")]);
  });
});

describe("the mail server's password", () => {
  it("is only kept from a blank box for the same server and account", async () => {
    const context = { db, station, user: await makeUser("owner") };
    expect(await saveEmailSettings(context, { ...EMAIL, username: "news@example.com", password: "the-real-password" })).toMatchObject({ ok: true });
    // Someone who can change the settings points them at their own server, leaving the password blank.
    expect(await saveEmailSettings(context, { ...EMAIL, host: "mail.attacker.example", security: "none", username: "news@example.com", password: "" })).toMatchObject({
      ok: false,
      fields: { password: expect.stringContaining("Enter the password again") },
    });
    expect(await saveEmailSettings(context, { ...EMAIL, username: "news@example.com", fromName: "Renamed", password: "" })).toMatchObject({ ok: true });
    expect((await db.integrations.find(station.id, "smtp"))?.secret).toBeTruthy();
  });

  it("can't be sent to a private or reserved address", async () => {
    await expect(mailServerAddress("127.0.0.1", false)).rejects.toThrow();
    await expect(mailServerAddress("169.254.169.254", false)).rejects.toThrow();
    await expect(mailServerAddress("[::1]", false)).rejects.toThrow();
    expect(await mailServerAddress("127.0.0.1", true)).toBe("127.0.0.1");
    expect(await mailServerAddress("203.0.113.25", false)).toBe("203.0.113.25");
  });
});

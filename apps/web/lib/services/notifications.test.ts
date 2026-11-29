import { randomUUID } from "node:crypto";
import { createDatabase, type DatabaseAdapter, type Station, type User, type UserRole } from "@auvyra/database";
import { MongoMemoryServer } from "mongodb-memory-server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { pauseEmailQueue, saveEmailSettings, sendQueuedEmails, type OutgoingEmail } from "./email";
import { airChange, listNotifications, loadEmailPreferences, markNotificationsRead, notify, saveEmailPreferences } from "./notifications";

let server: MongoMemoryServer;
let db: DatabaseAdapter;
let station: Station;

const makeUser = (role: UserRole): Promise<User> => db.users.create({ email: `${randomUUID()}@example.com`, name: role, passwordHash: "x", role });
/** Times are kept to the millisecond, so two rows made together have no order. */
const nextMillisecond = () => new Promise((resolve) => setTimeout(resolve, 5));

beforeAll(async () => {
  vi.stubEnv("DATABASE_PROVIDER", "mongodb");
  vi.stubEnv("DATABASE_URL", "mongodb://127.0.0.1:27017/unused");
  vi.stubEnv("ENCRYPTION_KEY", "cd".repeat(32));
  vi.stubEnv("SETUP_TOKEN", "a-setup-token-of-a-sensible-length");
  vi.stubEnv("APP_URL", "https://radio.example.com");
  pauseEmailQueue(true);
  server = await MongoMemoryServer.create();
  db = await createDatabase({ provider: "mongodb", url: server.getUri("auvyra-notifications") });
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
  station = await db.stations.create({ name: "Test FM", slug: randomUUID() });
});

describe("the feed", () => {
  it("shows the newest first, with what is unread", async () => {
    const user = await makeUser("owner");
    await notify(db, station.id, "message", "First", "/dashboard/contact");
    await nextMillisecond();
    await notify(db, station.id, "application", "Second", "/dashboard/applications");
    const { unread, items } = await listNotifications(db, station.id, user);
    expect(unread).toBe(2);
    expect(items.map((item) => item.title)).toEqual(["Second", "First"]);
    expect(items[0]).toMatchObject({ kind: "application", href: "/dashboard/applications", unread: true });
  });

  it("only tells people about what they can open", async () => {
    await notify(db, station.id, "application", "Someone applied", "/dashboard/applications");
    await notify(db, station.id, "shoutout", "A shoutout", "/dashboard/shoutouts");
    expect((await listNotifications(db, station.id, await makeUser("owner"))).items).toHaveLength(2);
    const presenter = await listNotifications(db, station.id, await makeUser("presenter"));
    expect(presenter.items.map((item) => item.title)).toEqual(["A shoutout"]);
    expect(presenter.unread).toBe(1);
    expect((await listNotifications(db, station.id, await makeUser("viewer"))).items).toEqual([]);
  });

  it("tracks reading per person", async () => {
    const [me, you] = [await makeUser("owner"), await makeUser("owner")];
    await notify(db, station.id, "message", "Hello", "/dashboard/contact");
    await markNotificationsRead(db, me.id);
    expect((await listNotifications(db, station.id, me)).unread).toBe(0);
    expect((await listNotifications(db, station.id, you)).unread).toBe(1);
    await nextMillisecond();
    await notify(db, station.id, "message", "Again", "/dashboard/contact");
    const { unread, items } = await listNotifications(db, station.id, me);
    expect(unread).toBe(1);
    expect(items.map((item) => item.unread)).toEqual([true, false]);
  });

  it("stays within one station", async () => {
    const other = await db.stations.create({ name: "Other", slug: randomUUID() });
    await notify(db, other.id, "message", "Theirs", "/dashboard/contact");
    expect((await listNotifications(db, station.id, await makeUser("owner"))).items).toEqual([]);
  });

  it("does not fill the database", async () => {
    for (let index = 0; index < 205; index += 1) await db.records.create({ stationId: station.id, kind: "notification", value: "message", status: "new", data: { title: `${index}`, href: "/" } });
    await nextMillisecond();
    await notify(db, station.id, "message", "Newest", "/dashboard/contact");
    expect(await db.records.count({ stationId: station.id, kind: "notification" })).toBe(200);
    expect((await listNotifications(db, station.id, await makeUser("owner"))).items[0]?.title).toBe("Newest");
  });

  it("never costs anyone their message when something goes wrong", async () => {
    const broken = { ...db, records: { ...db.records, create: () => Promise.reject(new Error("down")) } };
    await expect(notify(broken, station.id, "message", "Hello", "/dashboard/contact")).resolves.toBeUndefined();
  });
});

describe("email alerts", () => {
  const SETTINGS = { host: "mail.example.com", port: 587, security: "starttls", username: "", password: "", fromName: "Test FM", fromEmail: "hello@example.com", perMinute: 600 };

  async function delivered(): Promise<OutgoingEmail[]> {
    const sent: OutgoingEmail[] = [];
    await sendQueuedEmails(db, (message) => {
      sent.push(message);
      return Promise.resolve();
    });
    return sent;
  }

  it("goes only to people who asked, for what they asked about", async () => {
    const owner = await makeUser("owner");
    await saveEmailSettings({ db, station, user: owner }, SETTINGS);
    const [keen, quiet] = [await makeUser("owner"), await makeUser("owner")];
    await saveEmailPreferences(db, keen, { application: true });
    await saveEmailPreferences(db, quiet, { message: true });
    await notify(db, station.id, "application", "Someone applied", "/dashboard/applications");
    const sent = await delivered();
    expect(sent.map((message) => message.to)).toEqual([keen.email]);
    expect(sent[0]).toMatchObject({ subject: "Test FM: Someone applied" });
    expect(sent[0]?.text).toContain("https://radio.example.com/dashboard/applications");
  });

  it("skips someone who lost the permission, or the account", async () => {
    const owner = await makeUser("owner");
    await saveEmailSettings({ db, station, user: owner }, SETTINGS);
    const [viewer, disabled] = [await makeUser("viewer"), await makeUser("owner")];
    await db.users.update(disabled.id, { status: "disabled" });
    await saveEmailPreferences(db, viewer, { application: true });
    await saveEmailPreferences(db, disabled, { application: true });
    await notify(db, station.id, "application", "Someone applied", "/dashboard/applications");
    const reached = (await delivered()).map((message) => message.to);
    expect(reached).not.toContain(viewer.email);
    expect(reached).not.toContain(disabled.email);
  });

  it("is off until someone turns it on", async () => {
    const user = await makeUser("owner");
    expect(await loadEmailPreferences(db, user.id)).toEqual({});
    expect(await saveEmailPreferences(db, user, { nonsense: true })).toMatchObject({ ok: false });
  });
});

describe("going off air", () => {
  it("does not raise an alert from the first reading", () => {
    expect(airChange(undefined, false)).toBeNull();
    expect(airChange(undefined, true)).toBeNull();
  });

  it("notices a change, once", () => {
    expect(airChange(true, false)).toBe("off");
    expect(airChange(false, false)).toBeNull();
    expect(airChange(false, true)).toBe("on");
    expect(airChange(true, true)).toBeNull();
  });
});

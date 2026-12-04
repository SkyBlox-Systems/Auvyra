import { randomUUID } from "node:crypto";
import { createDatabase, type DatabaseAdapter, type Station, type User, type UserRole } from "@auvyra/database";
import { MongoMemoryServer } from "mongodb-memory-server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { subscribe } from "./community";
import {
  campaignData,
  campaignProgress,
  checkEmailLink,
  confirmSubscription,
  deleteCampaign,
  describeFailure,
  isEmailReady,
  loadEmailSettings,
  pauseEmailQueue,
  queueEmail,
  removeEmailSettings,
  renderEmail,
  saveCampaign,
  saveEmailSettings,
  sendCampaign,
  sendCampaignTest,
  sendQueuedEmails,
  sendTestEmail,
  unsubscribe,
  type OutgoingEmail,
} from "./email";

const SETTINGS = { host: "mail.example.com", port: 587, security: "starttls", username: "station", password: "smtp-secret", fromName: "Test FM", fromEmail: "hello@example.com", perMinute: 120 };
const BRAND = { name: "Test FM", primaryColor: "#8b5cf6" };
const SIMPLE = { subject: "Hi", text: "Hi", html: "<p>Hi</p>" };

let server: MongoMemoryServer;
let db: DatabaseAdapter;
let station: Station;
let sent: OutgoingEmail[];

const deliver = (message: OutgoingEmail) => {
  sent.push(message);
  return Promise.resolve();
};

const makeUser = (role: UserRole): Promise<User> => db.users.create({ email: `${randomUUID()}@example.com`, name: role, passwordHash: "x", role });
const context = async (role: UserRole = "owner") => ({ db, station, user: await makeUser(role) });

/** Sets up a mail server and signs someone up, which leaves a confirmation in the queue. */
async function confirmedSubscriber(email: string) {
  await subscribe(db, station, { email, consent: true, website: "" });
  const record = (await db.records.findByUniqueKey(station.id, "subscriber", email))!;
  await db.records.update(record.id, { status: "subscribed" });
  return record;
}

beforeAll(async () => {
  vi.stubEnv("DATABASE_PROVIDER", "mongodb");
  vi.stubEnv("DATABASE_URL", "mongodb://127.0.0.1:27017/unused");
  vi.stubEnv("ENCRYPTION_KEY", "ab".repeat(32));
  vi.stubEnv("SETUP_TOKEN", "a-setup-token-of-a-sensible-length");
  vi.stubEnv("APP_URL", "https://radio.example.com/");
  pauseEmailQueue(true);
  server = await MongoMemoryServer.create();
  db = await createDatabase({ provider: "mongodb", url: server.getUri("auvyra-email") });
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
  sent = [];
  // A clean slate, because a pass over the queue covers every station.
  const { items } = await db.stations.list({ perPage: 100 });
  for (const item of items) {
    const integration = await db.integrations.find(item.id, "smtp");
    if (integration) await db.integrations.delete(integration.id);
  }
  station = await db.stations.create({ name: "Test FM", slug: randomUUID() });
});

describe("email settings", () => {
  it("encrypts the password and never hands it back", async () => {
    expect(await saveEmailSettings(await context(), SETTINGS)).toMatchObject({ ok: true });
    const stored = await db.integrations.find(station.id, "smtp");
    expect(JSON.stringify(stored)).not.toContain("smtp-secret");
    const loaded = await loadEmailSettings(db, station.id);
    expect(loaded).toMatchObject({ host: "mail.example.com", hasPassword: true });
    expect(JSON.stringify(loaded)).not.toContain("smtp-secret");
    expect(JSON.stringify(loaded)).not.toContain(stored!.secret!);
  });

  it("keeps the saved password when the box is left empty, but only for the same server and account", async () => {
    await saveEmailSettings(await context(), SETTINGS);
    const before = (await db.integrations.find(station.id, "smtp"))!.secret;
    await saveEmailSettings(await context(), { ...SETTINGS, fromName: "Renamed FM", password: "" });
    expect(await db.integrations.find(station.id, "smtp")).toMatchObject({ secret: before, config: { fromName: "Renamed FM" } });
    // Another server, or the same one without encryption, needs the password typed again.
    expect(await saveEmailSettings(await context(), { ...SETTINGS, host: "other.example.com", password: "" })).toMatchObject({ ok: false, fields: { password: expect.any(String) } });
    expect(await saveEmailSettings(await context(), { ...SETTINGS, security: "none", password: "" })).toMatchObject({ ok: false, fields: { password: expect.any(String) } });
    expect(await db.integrations.find(station.id, "smtp")).toMatchObject({ secret: before, config: { host: "mail.example.com" } });
  });

  it("is for those who manage integrations", async () => {
    expect(await saveEmailSettings(await context("editor"), SETTINGS)).toMatchObject({ ok: false });
    expect(await sendTestEmail(await context("editor"))).toMatchObject({ ok: false });
    expect(await isEmailReady(db, station.id)).toBe(false);
  });

  it("refuses bad settings on the field", async () => {
    expect(await saveEmailSettings(await context(), { ...SETTINGS, fromEmail: "nope" })).toMatchObject({ ok: false, fields: { fromEmail: expect.any(String) } });
  });

  it("turns off", async () => {
    await saveEmailSettings(await context(), SETTINGS);
    await removeEmailSettings(await context());
    expect(await isEmailReady(db, station.id)).toBe(false);
    expect(await queueEmail(db, station.id, "a@example.com", SIMPLE)).toBe(false);
  });

  it("won't connect to a mail server on a private network unless that's allowed", async () => {
    await saveEmailSettings(await context(), { ...SETTINGS, host: "127.0.0.1", port: 1, security: "none", password: "smtp-secret" });
    const result = await sendTestEmail(await context());
    expect(result).toEqual({ ok: false, message: expect.stringContaining("private network") });
    expect((await db.integrations.find(station.id, "smtp"))?.status).toBe("error");
  });
});

describe("explaining a failure", () => {
  // The errors a real mail client gave against a real server.
  it.each([
    ["ESOCKET", "connect ECONNREFUSED 127.0.0.1:1999", "Could not reach the mail server."],
    ["EDNS", "getaddrinfo ENOTFOUND mail.example.com", "Could not reach the mail server."],
    ["ETLS", "Error upgrading connection with STARTTLS: 502 5.5.1 Command not implemented", "Could not start a secure connection."],
    ["ESOCKET", "E01A0000:error:0A00010B:SSL routines:tls_validate_record_header:wrong version number", "Could not start a secure connection."],
    ["ESOCKET", "self-signed certificate; if the root CA is installed locally", "security certificate is not trusted"],
    ["ESOCKET", "Hostname/IP does not match certificate's altnames", "security certificate is not trusted"],
    ["EAUTH", "Invalid login: 535 Authentication failed", "refused that username or password"],
    ["EENVELOPE", "Mail command failed: 550 hello@example.com not allowed", "refused the sender or recipient"],
  ])("%s: %s", (code, message, expected) => {
    const description = describeFailure(Object.assign(new Error(message), { code }));
    expect(description).toContain(expected);
    expect(description).not.toContain(message);
  });
});

describe("rendering", () => {
  it("escapes what it is given, and cleans rich text", () => {
    const email = renderEmail({ ...BRAND, name: "<b>FM</b>" }, { subject: "Hi", heading: "<img src=x>", paragraphs: ["Tom & <Jerry>"], richHtml: `<p onclick="x()">Fine</p><script>alert(1)</script>` });
    expect(email.html).not.toContain("<b>FM");
    expect(email.html).not.toContain("<img src=x>");
    expect(email.html).toContain("Tom &#38; &#60;Jerry&#62;");
    expect(email.html).not.toContain("<script");
    expect(email.html).not.toContain("onclick");
    expect(email.text).toContain("Tom & <Jerry>");
    expect(email.text).toContain("Fine");
  });

  it("keeps a plain text version of links", () => {
    const { text } = renderEmail(BRAND, { subject: "Hi", heading: "Hello", paragraphs: [], action: { label: "Open", url: "https://example.com/a?b=1&c=2" }, richHtml: '<p>See <a href="https://example.com/more?x=1&amp;y=2">the page</a></p>' });
    expect(text).toContain("Open: https://example.com/a?b=1&c=2");
    expect(text).toContain("See the page: https://example.com/more?x=1&y=2");
  });
});

describe("the queue", () => {
  beforeEach(async () => {
    await saveEmailSettings(await context(), SETTINGS);
  });

  const queued = () => db.records.count({ stationId: station.id, kind: "email", status: "queued" });

  it("sends and then forgets a one-off email, because it may hold a link", async () => {
    await queueEmail(db, station.id, "a@example.com", SIMPLE);
    expect(await sendQueuedEmails(db, deliver)).toMatchObject({ sent: 1, remaining: 0, stalled: false });
    expect(sent).toEqual([expect.objectContaining({ to: "a@example.com", subject: "Hi" })]);
    expect(await db.records.count({ stationId: station.id, kind: "email" })).toBe(0);
  });

  it("paces itself to the limit it was given", async () => {
    await saveEmailSettings(await context(), { ...SETTINGS, perMinute: 24 });
    for (let index = 0; index < 5; index += 1) await queueEmail(db, station.id, `${index}@example.com`, SIMPLE);
    expect(await sendQueuedEmails(db, deliver)).toMatchObject({ sent: 2, remaining: 3 });
    expect(await queued()).toBe(3);
  });

  it("gives up on an email that keeps failing, and carries on with the rest", async () => {
    await queueEmail(db, station.id, "bad@example.com", SIMPLE);
    await queueEmail(db, station.id, "good@example.com", SIMPLE);
    const picky = async (message: OutgoingEmail) => {
      if (message.to === "bad@example.com") throw Object.assign(new Error("no"), { code: "EENVELOPE" });
      await deliver(message);
    };
    await sendQueuedEmails(db, picky);
    expect(sent.map((message) => message.to)).toEqual(["good@example.com"]);
    await sendQueuedEmails(db, picky);
    expect(await sendQueuedEmails(db, picky)).toMatchObject({ failed: 1, remaining: 0 });
    expect(await queued()).toBe(0);
    expect(await db.records.count({ stationId: station.id, kind: "email", status: "failed" })).toBe(1);
  });

  it("waits out an outage without giving up on anyone", async () => {
    await queueEmail(db, station.id, "a@example.com", SIMPLE);
    await queueEmail(db, station.id, "b@example.com", SIMPLE);
    const down = () => Promise.reject(Object.assign(new Error("down"), { code: "ECONNECTION" }));
    for (let pass = 0; pass < 5; pass += 1) expect(await sendQueuedEmails(db, down)).toMatchObject({ sent: 0, failed: 0, remaining: 2, stalled: true });
    expect(await sendQueuedEmails(db, deliver)).toMatchObject({ sent: 2, remaining: 0 });
  });

  it("treats a busy server the same way", async () => {
    await queueEmail(db, station.id, "a@example.com", SIMPLE);
    const busy = () => Promise.reject(Object.assign(new Error("busy"), { responseCode: 421 }));
    expect(await sendQueuedEmails(db, busy)).toMatchObject({ stalled: true, remaining: 1 });
  });
});

describe("newsletters", () => {
  beforeEach(async () => {
    await saveEmailSettings(await context(), SETTINGS);
  });

  const draft = async (html = "<p>Big news</p>") => {
    const result = await saveCampaign(await context(), null, { subject: "This week", html });
    return result.ok ? result.id! : "";
  };

  it("cleans what is written before it is stored", async () => {
    const id = await draft(`<p>Fine</p><script>alert(1)</script>`);
    expect(campaignData((await db.records.findById(id))!)?.html).toBe("<p>Fine</p>");
  });

  it("will not send an empty newsletter", async () => {
    await confirmedSubscriber("one@example.com");
    const id = await draft("<p></p>");
    expect(await sendCampaign(await context(), id)).toMatchObject({ ok: false, message: "Write your newsletter first." });
  });

  it("gives links and images their whole address", async () => {
    await confirmedSubscriber("one@example.com");
    await sendQueuedEmails(db, deliver);
    sent = [];
    const id = await draft(`<p><a href="/news/today">Today</a></p><img src="/media/abc"><p><a href="https://example.com/x">Other</a></p>`);
    await sendCampaign(await context(), id);
    await sendQueuedEmails(db, deliver);
    expect(sent[0]?.html).toContain('href="https://radio.example.com/news/today"');
    expect(sent[0]?.html).toContain('src="https://radio.example.com/media/abc"');
    expect(sent[0]?.html).toContain('href="https://example.com/x"');
    expect(sent[0]?.html).toContain("max-width:100%");
    expect(sent[0]?.text).toContain("Today: https://radio.example.com/news/today");
  });

  it("needs someone to send to, and permission", async () => {
    const id = await draft();
    expect(await sendCampaign(await context(), id)).toMatchObject({ ok: false, message: "You have no confirmed subscribers yet." });
    expect(await sendCampaign(await context("presenter"), id)).toMatchObject({ ok: false });
    expect(await saveCampaign(await context("presenter"), null, { subject: "x", html: "" })).toMatchObject({ ok: false });
  });

  it("reaches confirmed subscribers only, each with their own way out", async () => {
    const first = await confirmedSubscriber("one@example.com");
    await confirmedSubscriber("two@example.com");
    await subscribe(db, station, { email: "pending@example.com", consent: true, website: "" });
    await sendQueuedEmails(db, deliver);
    sent = [];

    const id = await draft();
    expect(await sendCampaign(await context(), id)).toMatchObject({ ok: true, message: "Sending to 2 subscribers." });
    expect(await campaignProgress(db, (await db.records.findById(id))!)).toMatchObject({ queued: 2, sent: 0 });
    await sendQueuedEmails(db, deliver);

    expect(sent.map((message) => message.to).sort()).toEqual(["one@example.com", "two@example.com"]);
    const mine = sent.find((message) => message.to === "one@example.com")!;
    expect(mine.html).toContain("Big news");
    expect(mine.html).toContain(`/newsletter/unsubscribe?id=${first.id}&#38;token=`);
    // Someone reading plain text needs the way out just as much.
    expect(mine.text).toMatch(new RegExp(`Unsubscribe: https://radio\\.example\\.com/newsletter/unsubscribe\\?id=${first.id}&token=[\\w-]+$`));
    expect(mine.headers?.["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
    expect(mine.headers?.["List-Unsubscribe"]).toContain(`https://radio.example.com/api/newsletter/unsubscribe?id=${first.id}`);

    const record = (await db.records.findById(id))!;
    expect(record.status).toBe("sent");
    expect(campaignData(record)).toMatchObject({ sentCount: 2, failedCount: 0 });
    // Addresses do not linger in the queue, whether or not the send went well.
    expect(await db.records.count({ stationId: station.id, kind: "email" })).toBe(0);
  });

  it("cannot go out twice, even if the button is pressed twice", async () => {
    await confirmedSubscriber("one@example.com");
    await sendQueuedEmails(db, deliver);
    sent = [];
    const id = await draft();
    const [owner, again] = [await context(), await context()];
    await Promise.all([sendCampaign(owner, id), sendCampaign(again, id)]);
    await sendQueuedEmails(db, deliver);
    expect(sent).toHaveLength(1);
    expect(await sendCampaign(owner, id)).toMatchObject({ ok: false, message: "This newsletter has already gone out." });
    expect(await saveCampaign(owner, id, { subject: "Edited", html: "" })).toMatchObject({ ok: false });
  });

  it("passes over someone who leaves after the send began", async () => {
    const leaver = await confirmedSubscriber("gone@example.com");
    await confirmedSubscriber("stays@example.com");
    await sendQueuedEmails(db, deliver);
    sent = [];
    const id = await draft();
    await sendCampaign(await context(), id);
    await db.records.delete(leaver.id);
    await sendQueuedEmails(db, deliver);
    expect(sent.map((message) => message.to)).toEqual(["stays@example.com"]);
    expect((await db.records.findById(id))?.status).toBe("sent");
  });

  it("finishes one that a restart interrupted after its last email", async () => {
    await confirmedSubscriber("one@example.com");
    await sendQueuedEmails(db, deliver);
    const id = await draft();
    await sendCampaign(await context(), id);
    await sendQueuedEmails(db, deliver);
    await db.records.update(id, { status: "sending" });
    await sendQueuedEmails(db, deliver);
    expect((await db.records.findById(id))?.status).toBe("sent");
  });

  it("sends a test to you alone, marked as one", async () => {
    await confirmedSubscriber("one@example.com");
    await sendQueuedEmails(db, deliver);
    sent = [];
    const id = await draft();
    const staff = await context();
    expect(await sendCampaignTest(staff, id)).toMatchObject({ ok: true });
    await sendQueuedEmails(db, deliver);
    expect(sent).toEqual([expect.objectContaining({ to: staff.user.email, subject: "Test: This week" })]);
    expect((await db.records.findById(id))?.status).toBe("draft");
  });

  it("copes with being deleted halfway through a batch", async () => {
    await confirmedSubscriber("one@example.com");
    await confirmedSubscriber("two@example.com");
    await confirmedSubscriber("three@example.com");
    await sendQueuedEmails(db, deliver);
    sent = [];
    const id = await draft();
    const staff = await context();
    await sendCampaign(staff, id);
    const result = await sendQueuedEmails(db, async (message) => {
      await deliver(message);
      await deleteCampaign(staff, id);
    });
    expect(result).toMatchObject({ stalled: false, failed: 0 });
    expect(sent).toHaveLength(1);
    expect(await db.records.count({ stationId: station.id, kind: "email" })).toBe(0);
  });

  it("cancels what has not gone when deleted", async () => {
    await confirmedSubscriber("one@example.com");
    await sendQueuedEmails(db, deliver);
    sent = [];
    const id = await draft();
    await sendCampaign(await context(), id);
    await deleteCampaign(await context(), id);
    await sendQueuedEmails(db, deliver);
    expect(sent).toEqual([]);
  });

  it("does not reach another station's newsletter", async () => {
    const id = await draft();
    const other = await db.stations.create({ name: "Other", slug: randomUUID() });
    const stranger = { db, station: other, user: await makeUser("owner") };
    expect(await saveCampaign(stranger, id, { subject: "x", html: "" })).toMatchObject({ ok: false });
    expect(await sendCampaign(stranger, id)).toMatchObject({ ok: false });
    expect(await deleteCampaign(stranger, id)).toMatchObject({ ok: false });
  });
});

describe("double opt-in", () => {
  const signUp = async () => {
    await saveEmailSettings(await context(), SETTINGS);
    expect(await subscribe(db, station, { email: "sam@example.com", consent: true, website: "" })).toMatchObject({ ok: true, message: "Check your inbox to confirm." });
    await sendQueuedEmails(db, deliver);
    return (await db.records.findByUniqueKey(station.id, "subscriber", "sam@example.com"))!;
  };

  const linkParts = (html: string) => {
    const match = /newsletter\/confirm\?id=([^&]+)&#38;token=([\w-]+)/.exec(html);
    return { id: decodeURIComponent(match?.[1] ?? ""), token: match?.[2] ?? "" };
  };

  it("holds an address until its owner confirms it", async () => {
    const record = await signUp();
    expect(record.status).toBe("pending");
    const { id, token } = linkParts(sent[0]!.html);
    expect(await confirmSubscription(db, station.id, id, token)).toMatchObject({ ok: true });
    expect((await db.records.findById(id))?.status).toBe("subscribed");
  });

  it("sends the link again to someone who signs up twice", async () => {
    await signUp();
    await subscribe(db, station, { email: "sam@example.com", consent: true, website: "" });
    await sendQueuedEmails(db, deliver);
    expect(sent).toHaveLength(2);
  });

  it("ignores a link that was changed", async () => {
    const record = await signUp();
    expect(await confirmSubscription(db, station.id, record.id, "made-up")).toMatchObject({ ok: false });
    expect(checkEmailLink("confirm", record.id, linkParts(sent[0]!.html).token)).toBe(true);
    // Each link does one job, so an unsubscribe link cannot confirm anyone.
    expect(checkEmailLink("unsubscribe", record.id, linkParts(sent[0]!.html).token)).toBe(false);
    expect((await db.records.findById(record.id))?.status).toBe("pending");
  });

  it("works straight away when no mail server is set up", async () => {
    expect(await subscribe(db, station, { email: "sam@example.com", consent: true, website: "" })).toMatchObject({ ok: true, message: "Thanks for signing up." });
    expect((await db.records.findByUniqueKey(station.id, "subscriber", "sam@example.com"))?.status).toBe("subscribed");
  });
});

describe("leaving", () => {
  const unsubscribeToken = (html: string) => /unsubscribe\?id=[^&]+&#38;token=([\w-]+)/.exec(html)?.[1] ?? "";

  it("deletes the address", async () => {
    await saveEmailSettings(await context(), SETTINGS);
    const record = await confirmedSubscriber("sam@example.com");
    await sendQueuedEmails(db, deliver);
    await saveCampaign(await context(), null, { subject: "Hi", html: "<p>Hi</p>" }).then(async (draft) => sendCampaign(await context(), draft.ok ? draft.id! : ""));
    sent = [];
    await sendQueuedEmails(db, deliver);

    const token = unsubscribeToken(sent[0]!.html);
    expect(await unsubscribe(db, station.id, record.id, token)).toMatchObject({ ok: true });
    expect(await db.records.findById(record.id)).toBeNull();
    // Pressing it again is harmless, and says the same thing.
    expect(await unsubscribe(db, station.id, record.id, token)).toMatchObject({ ok: true });
  });

  it("needs the signed link", async () => {
    const record = await db.records.create({ stationId: station.id, kind: "subscriber", uniqueKey: "a@example.com", status: "subscribed", data: { email: "a@example.com", consentedAt: "now" } });
    expect(await unsubscribe(db, station.id, record.id, "made-up")).toMatchObject({ ok: false });
    expect(await db.records.findById(record.id)).not.toBeNull();
  });
});

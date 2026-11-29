import { createDatabase, type DatabaseAdapter, type Station, type User } from "@auvyra/database";
import { MongoMemoryServer } from "mongodb-memory-server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { clearRecentErrors, noteError, recentErrors, scrub } from "../recent-errors";
import { pauseEmailQueue } from "./email";
import { listSupportConversations, openSupportConversations, prepareSupportReport, sendSupportReport, talkToSupport, type Deliver } from "./support";

let server: MongoMemoryServer;
let db: DatabaseAdapter;
let station: Station;
let owner: User;
const ENCRYPTION_KEY = "78".repeat(32);
const SETUP_TOKEN = "a-setup-token-nobody-should-ever-see";

beforeAll(async () => {
  server = await MongoMemoryServer.create();
  vi.stubEnv("DATABASE_PROVIDER", "mongodb");
  vi.stubEnv("DATABASE_URL", server.getUri("auvyra-support"));
  vi.stubEnv("ENCRYPTION_KEY", ENCRYPTION_KEY);
  vi.stubEnv("SETUP_TOKEN", SETUP_TOKEN);
  vi.stubEnv("APP_URL", "https://radio.example.com/some/path");
  vi.stubEnv("AUVYRA_SUPPORT_URL", "https://support.example.com/api/support");
  pauseEmailQueue(true);
  db = await createDatabase({ provider: "mongodb", url: server.getUri("auvyra-support") });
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

beforeEach(() => clearRecentErrors());

describe("recent errors", () => {
  it("are scrubbed of anything personal or secret", () => {
    const text = scrub(
      "Failed for kit@example.com from 203.0.113.9 via mongodb://auvyra:hunter2@db:27017/x calling https://radio.example.com/api?key=abc123 with Bearer eyJhbGciOi.payload token " +
        "a".repeat(64),
    );
    expect(text).not.toMatch(/kit@example\.com|203\.0\.113\.9|hunter2|key=abc123|eyJhbGciOi|a{64}/);
    expect(text).toContain("[email]");
    expect(text).toContain("[address]");
    expect(text).toContain("https://radio.example.com/api");
  });

  it("keep the newest 50, without query strings", () => {
    for (let index = 0; index < 55; index += 1) noteError(new TypeError(`number ${index}`), `GET /news/[slug]?token=secret-${index}`);
    const errors = recentErrors();
    expect(errors).toHaveLength(50);
    expect(errors[0]).toMatchObject({ where: "GET /news/[slug]", message: "TypeError: number 54" });
    expect(JSON.stringify(errors)).not.toContain("secret-");
  });
});

describe("a support report", () => {
  it("describes the station without any secret in it", async () => {
    noteError(Object.assign(new Error("Database said no to owner@example.com"), { digest: "123" }), "POST /dashboard/news");
    const preview = await prepareSupportReport({ db, station });
    expect(preview.station).toEqual({ name: "Test FM", url: "https://radio.example.com", auvyraVersion: expect.any(String) });
    expect(preview.sections.map((section) => section.title)).toEqual(["Auvyra", "Database", "AzuraCast", "Website", "Email", "Team"]);
    const value = (title: string, label: string) => preview.sections.find((section) => section.title === title)?.items.find((item) => item.label === label)?.value;
    expect(value("Database", "Engine")).toBe("MongoDB");
    expect(value("AzuraCast", "Connected")).toBe("No");
    expect(value("Website", "Address")).toBe("https://radio.example.com");
    expect(value("Email", "Mail server set up")).toBe("No");
    expect(value("Team", "Team accounts")).toBe("1");
    expect(preview.errors).toEqual([expect.objectContaining({ where: "POST /dashboard/news", message: "Error: Database said no to [email] (digest 123)" })]);

    const everything = JSON.stringify(preview);
    for (const secret of [ENCRYPTION_KEY, SETUP_TOKEN, server.getUri(), "owner@example.com"]) expect(everything).not.toContain(secret);
  });

  const input = {
    message: "The schedule shows every show an hour late.",
    contactName: "Olu",
    contactEmail: "Olu@Example.com",
    testerEmail: "olu@example.com",
    inviteCode: "ABCD-2345",
    sections: [{ title: "Auvyra", items: [{ label: "Version", value: "0.1.0" }] }],
    errors: [{ at: "2026-11-06T12:00:00.000Z", where: "GET /schedule", message: "Error from 198.51.100.4" }],
  };

  it("is sent as shown, and the reference comes back", async () => {
    const sent: { url: string; body: unknown }[] = [];
    const deliver: Deliver = async (url, body) => {
      sent.push({ url, body });
      return { status: 201, body: { reference: "SUP-7K2M-Q9XA" } };
    };
    expect(await sendSupportReport({ db, user: owner, station }, input, deliver)).toMatchObject({ ok: true, reference: "SUP-7K2M-Q9XA" });
    expect(sent).toEqual([
      {
        url: "https://support.example.com/api/support",
        body: {
          version: 1,
          tester: { email: "olu@example.com", code: "ABCD-2345" },
          contact: { name: "Olu", email: "olu@example.com" },
          station: { name: "Test FM", url: "https://radio.example.com", auvyraVersion: expect.any(String) },
          message: input.message,
          sections: input.sections,
          errors: [{ at: input.errors[0]!.at, where: "GET /schedule", message: "Error from [address]" }],
        },
      },
    ]);
    const { items } = await db.activityLogs.list({}, { perPage: 5 });
    expect(items.map((entry) => entry.summary)).toContain("Sent support report SUP-7K2M-Q9XA");
  });

  it("explains what went wrong when it isn't accepted", async () => {
    const context = { db, user: owner, station };
    const replying = (status: number, body: unknown): Deliver => async () => ({ status, body });

    expect(await sendSupportReport(context, { ...input, message: "help" }, replying(201, {}))).toMatchObject({ ok: false, fields: { message: expect.any(String) } });
    expect(await sendSupportReport(context, input, replying(403, { error: "not-a-tester", message: "That email and invite code don't match a private tester." }))).toMatchObject({
      ok: false,
      fields: { testerEmail: "That email and invite code don't match a private tester." },
    });
    expect(await sendSupportReport(context, input, replying(429, { message: "Too many support reports from here just now." }))).toMatchObject({ ok: false, message: "Too many support reports from here just now." });
    expect(await sendSupportReport(context, input, replying(201, { reference: "<b>not one</b>" }))).toMatchObject({ ok: false });
    const unreachable: Deliver = async () => {
      throw new Error("ECONNREFUSED");
    };
    expect(await sendSupportReport(context, input, unreachable)).toMatchObject({ ok: false, message: expect.stringContaining("Couldn't reach Auvyra's support") });
  });
});

describe("debug access", () => {
  const input = {
    message: "The schedule shows every show an hour late.",
    contactName: "Olu",
    contactEmail: "olu@example.com",
    testerEmail: "olu@example.com",
    inviteCode: "ABCD-2345",
    allowDebug: true,
  };

  it("sends a code that opens the debug page until it's ended, and keeps only its digest", async () => {
    const { codeOpensDebug, debugAccess, endDebugAccess } = await import("./support-access");
    let sent: { debug?: { url: string; code: string; expiresAt: string } } = {};
    const deliver: Deliver = async (_url, body) => {
      sent = body as typeof sent;
      return { status: 201, body: { reference: "SUP-DBUG-2345" } };
    };
    expect(await sendSupportReport({ db, user: owner, station }, input, deliver)).toMatchObject({ ok: true });
    expect(sent.debug).toMatchObject({ url: "https://radio.example.com/support-debug", code: expect.stringMatching(/^AUV(-[A-Z2-9]{4}){6}$/) });
    const code = sent.debug!.code;
    const days = (new Date(sent.debug!.expiresAt).getTime() - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(2.99);
    expect(days).toBeLessThanOrEqual(3);

    expect(JSON.stringify(await db.settings.list("system"))).not.toContain(code.replaceAll("-", ""));
    expect(await debugAccess(db)).toMatchObject({ reference: "SUP-DBUG-2345" });
    expect(await codeOpensDebug(db, code)).toBe(true);
    expect(await codeOpensDebug(db, code.toLowerCase().replaceAll("-", " "))).toBe(true);
    expect(await codeOpensDebug(db, code.replace(/.$/, (last) => (last === "A" ? "B" : "A")))).toBe(false);
    expect(await codeOpensDebug(db, code, new Date(Date.now() + 4 * 86_400_000))).toBe(false);

    expect(await endDebugAccess({ db, user: owner, stationId: station.id })).toMatchObject({ ok: true });
    expect(await codeOpensDebug(db, code)).toBe(false);
    expect(await debugAccess(db)).toBeNull();
  });

  it("drops the code if the report doesn't get through, and makes none when not allowed", async () => {
    const { debugAccess } = await import("./support-access");
    let sent: Record<string, unknown> = {};
    expect(await sendSupportReport({ db, user: owner, station }, input, async () => ({ status: 503, body: {} }))).toMatchObject({ ok: false });
    expect(await debugAccess(db)).toBeNull();
    await sendSupportReport({ db, user: owner, station }, { ...input, allowDebug: false }, async (_url, body) => {
      sent = body as Record<string, unknown>;
      return { status: 201, body: { reference: "SUP-NONE-2345" } };
    });
    expect(sent).not.toHaveProperty("debug");
    expect(await debugAccess(db)).toBeNull();
  });
});

describe("a conversation with the Auvyra team", () => {
  const input = { message: "The schedule shows every show an hour late.", contactName: "Kit", contactEmail: "kit@example.com", testerEmail: "", inviteCode: "", sections: [], errors: [], allowDebug: false };
  const KEY = "k".repeat(43);

  it("needs no tester once Auvyra is out, and keeps the conversation's key encrypted", async () => {
    let sent: Record<string, unknown> = {};
    const result = await sendSupportReport({ db, user: owner, station }, input, async (_url, body) => {
      sent = body as Record<string, unknown>;
      return { status: 201, body: { reference: "SUP-CONV-ONE1", conversation: KEY } };
    });
    expect(result).toMatchObject({ ok: true, reference: "SUP-CONV-ONE1", conversation: true });
    expect(sent).not.toHaveProperty("tester");
    expect(await listSupportConversations(db)).toEqual([expect.objectContaining({ reference: "SUP-CONV-ONE1", about: "The schedule shows every show an hour late." })]);
    // Only ever stored encrypted.
    expect(JSON.stringify((await db.settings.get("system", "support.conversations"))?.value)).not.toContain(KEY);
  });

  it("reads and answers it through auvyra.org with that key, and only for its own reports", async () => {
    const asked: { url: string; body: unknown }[] = [];
    const deliver: Deliver = async (url, body) => {
      asked.push({ url, body });
      return { status: 200, body: { messages: [{ id: 1, from: "team", name: "Richard", text: "Which time zone?", at: "2026-11-30T10:00:00.000Z" }] } };
    };
    expect(await talkToSupport(db, "SUP-CONV-ONE1", "Europe/London.", deliver)).toMatchObject({ ok: true, messages: [{ from: "team", text: "Which time zone?" }] });
    expect(asked[0]).toEqual({ url: expect.stringMatching(/\/api\/support\/conversation$/), body: { reference: "SUP-CONV-ONE1", key: KEY, text: "Europe/London." } });
    expect(await talkToSupport(db, "SUP-NOTO-URS1", null, deliver)).toMatchObject({ ok: false, message: "That conversation isn't on this station." });
    expect(await talkToSupport(db, "SUP-CONV-ONE1", "   ", deliver)).toMatchObject({ ok: false, message: "Write something first." });
    // A reply from auvyra.org that isn't the expected shape is never shown.
    expect(await talkToSupport(db, "SUP-CONV-ONE1", null, async () => ({ status: 200, body: { messages: [{ id: "x" }] } }))).toMatchObject({ ok: false });
  });

  it("leaves resolved conversations off Get help, and keeps one it can't ask about", async () => {
    const answer = (state: string): Deliver => async () => ({ status: 200, body: { state, messages: [] } });
    expect(await openSupportConversations(db, answer("open"))).toEqual([expect.objectContaining({ reference: "SUP-CONV-ONE1" })]);
    expect(await openSupportConversations(db, answer("resolved"))).toEqual([]);
    // An older auvyra.org that doesn't send a state, one that can't be reached, or an odd answer: still shown.
    expect(await openSupportConversations(db, async () => ({ status: 200, body: { messages: [] } }))).toHaveLength(1);
    expect(await openSupportConversations(db, async () => Promise.reject(new Error("offline")))).toHaveLength(1);
    expect(await openSupportConversations(db, async () => ({ status: 500, body: null }))).toHaveLength(1);
    // Only hidden, never forgotten.
    expect(await listSupportConversations(db)).toHaveLength(1);
  });
});

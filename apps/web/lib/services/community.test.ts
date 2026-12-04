import { randomUUID } from "node:crypto";
import { createDatabase, type DatabaseAdapter, type Station, type UserRole } from "@auvyra/database";
import { MongoMemoryServer } from "mongodb-memory-server";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  castVote,
  competitionData,
  containsBlockedWord,
  deleteRecord,
  drawWinner,
  enterCompetition,
  pollResults,
  saveCompetition,
  saveEvent,
  savePoll,
  setRecordStatus,
  submitComment,
  submitShoutout,
  subscribe,
  subscribersCsv,
} from "./community";

let server: MongoMemoryServer;
let db: DatabaseAdapter;
let station: Station;
let stationId: string;

beforeAll(async () => {
  server = await MongoMemoryServer.create();
  db = await createDatabase({ provider: "mongodb", url: server.getUri("auvyra-community") });
  await db.connect();
  await db.initialize();
});

afterAll(async () => {
  await db.disconnect();
  await server.stop();
});

beforeEach(async () => {
  station = await db.stations.create({ name: "Test", slug: randomUUID() });
  stationId = station.id;
});

const context = async (role: UserRole = "owner") => ({
  db,
  stationId,
  user: await db.users.create({ email: `${randomUUID()}@example.com`, name: role, passwordHash: "x", role }),
});

const moderation = { autoApprove: false, blockedWords: "" };
const pollInput = { question: "Best era?", options: [{ id: "a", label: "80s" }, { id: "b", label: "90s" }], closesAt: "" };

async function openPoll() {
  const created = await savePoll(await context(), null, pollInput);
  const id = created.ok ? created.id! : "";
  await setRecordStatus(await context(), "poll", id, "open");
  return id;
}

describe("polls", () => {
  it("needs a question and two options, and starts as a draft", async () => {
    expect(await savePoll(await context(), null, { ...pollInput, options: [pollInput.options[0]] })).toMatchObject({ ok: false });
    const created = await savePoll(await context(), null, pollInput);
    expect((await db.records.findById(created.ok ? created.id! : ""))?.status).toBe("draft");
  });

  it("counts one vote per voter, and reports percentages", async () => {
    const id = await openPoll();
    expect((await castVote(db, stationId, id, "a", "voter-1")).results?.voted).toBe("a");
    await castVote(db, stationId, id, "a", "voter-2");
    const repeat = await castVote(db, stationId, id, "b", "voter-1");
    expect(repeat.results?.voted).toBe("a");
    const results = await castVote(db, stationId, id, "b", "voter-3");
    expect(results.results).toMatchObject({ total: 3, options: [{ votes: 2, percent: 67 }, { votes: 1, percent: 33 }] });
  });

  it("refuses votes on a draft, a closed poll, a past closing time, or an unknown option", async () => {
    const draft = await savePoll(await context(), null, pollInput);
    expect(await castVote(db, stationId, draft.ok ? draft.id! : "", "a", "v")).toMatchObject({ ok: false, message: "This poll has closed." });

    const id = await openPoll();
    expect(await castVote(db, stationId, id, "nope", "v")).toMatchObject({ ok: false });
    const late = await savePoll(await context(), id, { ...pollInput, closesAt: "2020-01-01T00:00:00.000Z" });
    expect(late.ok).toBe(true);
    expect(await castVote(db, stationId, id, "a", "v")).toMatchObject({ ok: false, message: "This poll has closed." });
  });

  it("deletes a poll's votes with it, and keeps other stations out", async () => {
    const id = await openPoll();
    await castVote(db, stationId, id, "a", "voter");
    const other = await db.stations.create({ name: "Other", slug: randomUUID() });
    expect(await castVote(db, other.id, id, "a", "stranger")).toMatchObject({ ok: false });
    expect(await deleteRecord({ ...(await context()), stationId: other.id }, "poll", id)).toMatchObject({ ok: false });
    expect(await deleteRecord(await context(), "poll", id)).toMatchObject({ ok: true });
    // Only community records can be deleted from here, never staff notices or the mail queue.
    const notice = await db.records.create({ stationId: station.id, kind: "notice", status: "active", data: {} });
    expect(await deleteRecord(await context(), "notice", notice.id)).toMatchObject({ ok: false });
    expect(await db.records.findById(notice.id)).not.toBeNull();
    expect(await db.records.count({ stationId, kind: "poll_vote" })).toBe(0);
  });

  it("keeps staff tools from people without permission", async () => {
    expect(await savePoll(await context("presenter"), null, pollInput)).toMatchObject({ ok: false });
    const id = await openPoll();
    expect(await setRecordStatus(await context("viewer"), "poll", id, "closed")).toMatchObject({ ok: false });
    expect(await setRecordStatus(await context(), "poll", id, "nonsense")).toMatchObject({ ok: false });
  });

  it("shows no vote to a browser that has not voted", async () => {
    const id = await openPoll();
    const poll = await db.records.findById(id);
    expect(await pollResults(db, poll!, null)).toMatchObject({ voted: null, total: 0, open: true });
  });
});

describe("moderation", () => {
  it("matches blocked words whole, ignoring case", () => {
    expect(containsBlockedWord("what a CLASS show", "ass")).toBe(false);
    expect(containsBlockedWord("Buy CHEAP pills", "spam, cheap")).toBe(true);
    expect(containsBlockedWord("anything", "")).toBe(false);
  });

  it("holds shoutouts for review, and hides blocked ones", async () => {
    await submitShoutout(db, stationId, { name: "Sam", message: "Hello everyone", website: "" }, moderation);
    await submitShoutout(db, stationId, { name: "Bot", message: "cheap pills here", website: "" }, { ...moderation, blockedWords: "cheap" });
    expect(await db.records.count({ stationId, kind: "shoutout", status: "pending" })).toBe(1);
    expect(await db.records.count({ stationId, kind: "shoutout", status: "hidden" })).toBe(1);
  });

  it("publishes straight away when a station trusts its listeners, except blocked words", async () => {
    const trusting = { autoApprove: true, blockedWords: "cheap" };
    expect(await submitShoutout(db, stationId, { name: "Sam", message: "Hello everyone", website: "" }, trusting)).toMatchObject({ message: "Your shoutout is live." });
    await submitShoutout(db, stationId, { name: "Bot", message: "cheap pills", website: "" }, trusting);
    expect(await db.records.count({ stationId, kind: "shoutout", status: "approved" })).toBe(1);
  });

  it("says yes to a bot that fills in the hidden field, and stores nothing", async () => {
    expect(await submitShoutout(db, stationId, { name: "Bot", message: "Visit my site", website: "x" }, moderation)).toMatchObject({ ok: true });
    expect(await db.records.count({ stationId, kind: "shoutout" })).toBe(0);
  });

  it("only takes comments on this station's own published posts", async () => {
    const draft = await db.news.create({ stationId, title: "Not yet", slug: "not-yet" });
    expect(await submitComment(db, stationId, { kind: "news", id: draft.id }, { name: "Sam", body: "Nice one", website: "" }, moderation)).toMatchObject({ ok: false });
    const post = await db.news.create({ stationId, title: "Hi", slug: "hi", status: "published", publishedAt: new Date(Date.now() - 1000) });
    expect(await submitComment(db, stationId, { kind: "news", id: post.id }, { name: "Sam", body: "Nice one", website: "" }, moderation)).toMatchObject({ ok: true });
    const other = await db.stations.create({ name: "Other", slug: randomUUID() });
    expect(await submitComment(db, other.id, { kind: "news", id: post.id }, { name: "Sam", body: "Nice one", website: "" }, moderation)).toMatchObject({ ok: false });
    expect(await db.records.count({ stationId, kind: "comment", parentId: post.id, status: "pending" })).toBe(1);
  });

  it("lets presenters moderate, but viewers cannot", async () => {
    await submitShoutout(db, stationId, { name: "Sam", message: "Hello everyone", website: "" }, moderation);
    const [item] = (await db.records.list({ stationId, kind: "shoutout" })).items;
    expect(await setRecordStatus(await context("viewer"), "shoutout", item!.id, "approved")).toMatchObject({ ok: false });
    expect(await setRecordStatus(await context("presenter"), "shoutout", item!.id, "approved")).toMatchObject({ ok: true });
  });
});

describe("competitions", () => {
  const input = { title: "Win tickets", summary: "", description: "", prize: "", imageUrl: "", question: "Who sang it?", closesAt: "", rules: "" };
  const entry = (email: string, answer = "Them") => ({ name: email.split("@")[0], email, answer, website: "" });

  async function open(extra = {}) {
    const created = await saveCompetition(await context(), null, { ...input, ...extra });
    const id = created.ok ? created.id! : "";
    await setRecordStatus(await context(), "competition", id, "open");
    return id;
  }

  it("takes one entry per email, and needs the answer", async () => {
    const id = await open();
    expect(await enterCompetition(db, stationId, id, entry("sam@example.com"))).toMatchObject({ ok: true });
    // A second entry gets the same reply, so the form can't tell anyone who has entered, but isn't stored.
    expect(await enterCompetition(db, stationId, id, entry("SAM@example.com"))).toMatchObject({ ok: true });
    expect(await db.records.count({ stationId, kind: "competition_entry", parentId: id })).toBe(1);
    expect(await enterCompetition(db, stationId, id, entry("alex@example.com", ""))).toMatchObject({ ok: false, fields: { answer: "Answer the question" } });
  });

  it("refuses entries once closed", async () => {
    const past = await open({ closesAt: "2020-01-01T00:00:00.000Z" });
    expect(await enterCompetition(db, stationId, past, entry("sam@example.com"))).toMatchObject({ ok: false, message: "This competition has closed." });
    const draft = await saveCompetition(await context(), null, input);
    expect(await enterCompetition(db, stationId, draft.ok ? draft.id! : "", entry("sam@example.com"))).toMatchObject({ ok: false });
  });

  it("draws different winners until everyone has won", async () => {
    const id = await open();
    expect(await drawWinner(await context(), id)).toMatchObject({ ok: false, message: "Nobody has entered yet." });
    await enterCompetition(db, stationId, id, entry("sam@example.com"));
    await enterCompetition(db, stationId, id, entry("alex@example.com"));
    expect(await drawWinner(await context(), id)).toMatchObject({ ok: true });
    expect(await drawWinner(await context(), id)).toMatchObject({ ok: true });
    expect(await drawWinner(await context(), id)).toMatchObject({ ok: false, message: "Everyone who entered has already been drawn." });
    const saved = await db.records.findById(id);
    expect(new Set(competitionData(saved!)?.winners.map((winner) => winner.name))).toEqual(new Set(["sam", "alex"]));
  });

  it("keeps winners when the competition is edited", async () => {
    const id = await open();
    await enterCompetition(db, stationId, id, entry("sam@example.com"));
    await drawWinner(await context(), id);
    await saveCompetition(await context(), id, { ...input, title: "Renamed" });
    expect(competitionData((await db.records.findById(id))!)).toMatchObject({ title: "Renamed", winners: [{ name: "sam" }] });
  });
});

describe("events", () => {
  const input = { title: "Summer Party", summary: "", description: "", imageUrl: "", location: "", startsAt: "2030-06-01T18:00:00.000Z", endsAt: "", ticketUrl: "", ticketLabel: "" };

  it("gives events distinct addresses, and keeps one when saved again", async () => {
    const first = await saveEvent(await context(), null, input);
    const second = await saveEvent(await context(), null, input);
    const slug = async (result: typeof first) => (await db.records.findById(result.ok ? result.id! : ""))?.value;
    expect(await slug(first)).toBe("summer-party");
    expect(await slug(second)).toBe("summer-party-2");
    await saveEvent(await context(), first.ok ? first.id! : "", input);
    expect(await slug(first)).toBe("summer-party");
  });

  it("refuses an event that ends before it starts, and unsafe links", async () => {
    expect(await saveEvent(await context(), null, { ...input, endsAt: "2030-06-01T17:00:00.000Z" })).toMatchObject({ ok: false, fields: { endsAt: "End after it starts" } });
    expect(await saveEvent(await context(), null, { ...input, ticketUrl: "javascript:alert(1)" })).toMatchObject({ ok: false });
  });
});

describe("newsletter", () => {
  it("needs consent, and does not reveal who has already signed up", async () => {
    expect(await subscribe(db, station, { email: "sam@example.com", consent: false, website: "" })).toMatchObject({ ok: false });
    const first = await subscribe(db, station, { email: "sam@example.com", consent: true, website: "" });
    const again = await subscribe(db, station, { email: "SAM@example.com", consent: true, website: "" });
    expect(again).toEqual(first);
    expect(await db.records.count({ stationId, kind: "subscriber" })).toBe(1);
  });

  it("exports a CSV that spreadsheets cannot run as a formula", async () => {
    await subscribe(db, station, { email: "sam@example.com", consent: true, website: "" });
    const { items } = await db.records.list({ stationId, kind: "subscriber" });
    expect(subscribersCsv(items)).toMatch(/^email,consented_at\n"sam@example.com","\d{4}-/);
    const risky = { ...items[0]!, data: { email: "=HYPERLINK(1)", consentedAt: "now" } };
    expect(subscribersCsv([risky])).toContain(`"'=HYPERLINK(1)"`);
  });
});

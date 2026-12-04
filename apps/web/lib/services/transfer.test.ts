import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createDatabase, type DatabaseAdapter, type Station, type User, type UserRole } from "@auvyra/database";
import { MongoMemoryServer } from "mongodb-memory-server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { authenticateListener, registerListener, saveFavorite } from "./accounts";
import { pauseEmailQueue, saveEmailSettings } from "./email";
import { buildStationExport, importStation, parseStationFile, previewImport } from "./transfer";

const APP_URL = "https://old.example.com";
const NEW_URL = "https://new.example.com";
const PASSWORD = "a-long-listener-password";
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");

let server: MongoMemoryServer;
let source: DatabaseAdapter;
let target: DatabaseAdapter;
let directory: string;
let station: Station;
let destination: Station;
let owner: User;

const makeUser = (db: DatabaseAdapter, role: UserRole): Promise<User> => db.users.create({ email: `${randomUUID()}@example.com`, name: role, passwordHash: "x", role });
const staff = async () => ({ db: target, user: await makeUser(target, "owner"), station: destination });

const pack = async (scope: "website" | "everything") => {
  const text = JSON.stringify(await buildStationExport(source, station, scope, APP_URL));
  return { text, file: parseStationFile(text, NEW_URL)! };
};

async function addImage() {
  const storedName = `${randomUUID()}.png`;
  await writeFile(path.join(directory, storedName), PNG);
  await source.mediaAssets.create({ stationId: station.id, fileName: "logo.png", storedName, mimeType: "image/png", sizeBytes: PNG.byteLength });
  return storedName;
}

beforeAll(async () => {
  vi.stubEnv("DATABASE_PROVIDER", "mongodb");
  vi.stubEnv("DATABASE_URL", "mongodb://127.0.0.1:27017/unused");
  vi.stubEnv("ENCRYPTION_KEY", "12".repeat(32));
  vi.stubEnv("SETUP_TOKEN", "a-setup-token-of-a-sensible-length");
  vi.stubEnv("APP_URL", NEW_URL);
  pauseEmailQueue(true);
  directory = await mkdtemp(path.join(tmpdir(), "auvyra-transfer-"));
  process.env.UPLOADS_DIR = directory;
  server = await MongoMemoryServer.create();
  source = await createDatabase({ provider: "mongodb", url: server.getUri("auvyra-transfer") });
  await source.connect();
  await source.initialize();
  // A real move, between engines that store things very differently.
  target = await createDatabase({ provider: "sqlite", url: `file:${path.join(directory, "target.sqlite")}` });
  await target.connect();
  await target.initialize();
});

afterAll(async () => {
  vi.unstubAllEnvs();
  pauseEmailQueue(false);
  delete process.env.UPLOADS_DIR;
  await source.disconnect();
  await target.disconnect();
  await server.stop();
  await rm(directory, { recursive: true, force: true });
});

beforeEach(async () => {
  station = await source.stations.create({ name: "Old FM", slug: randomUUID(), description: "From the old place", timezone: "Europe/Paris" });
  destination = await target.stations.create({ name: "New FM", slug: randomUUID() });
  owner = await makeUser(source, "owner");
});

describe("exporting", () => {
  it("leaves listeners out of a website export", async () => {
    await source.news.create({ stationId: station.id, title: "Launch day", slug: "launch" });
    await source.records.create({ stationId: station.id, kind: "poll", status: "open", data: { question: "Best show?" } });
    await source.records.create({ stationId: station.id, kind: "subscriber", uniqueKey: "sam@example.com", status: "subscribed", data: { email: "sam@example.com" } });
    await registerListener(source, station, { name: "Sam", email: "listener@example.com", password: PASSWORD, website: "" });
    await source.contactSubmissions.create({ stationId: station.id, name: "Ann", email: "ann@example.com", subject: "Hello", message: "Hi there" });

    const { text, file } = await pack("website");
    expect(file.tables.news).toHaveLength(1);
    expect(file.tables.records?.map((row) => row.kind)).toEqual(["poll"]);
    expect(file.tables.contactSubmissions).toBeUndefined();
    expect(text).not.toContain("sam@example.com");
    expect(text).not.toContain("listener@example.com");
    expect(text).not.toContain("ann@example.com");
  });

  it("includes listeners in an everything export, and their sign-in details stay out of the rest", async () => {
    const { listener } = await registerListener(source, station, { name: "Sam", email: "listener@example.com", password: PASSWORD, website: "" });
    await source.records.create({ stationId: station.id, kind: "listener_session", parentId: listener!.id, uniqueKey: "digest", status: "active", data: { expiresAt: "2099-01-01T00:00:00.000Z" } });
    await source.records.create({ stationId: station.id, kind: "listener_token", parentId: listener!.id, uniqueKey: "digest2", value: "reset", status: "active", data: { expiresAt: "2099-01-01T00:00:00.000Z" } });
    await source.records.create({ stationId: station.id, kind: "email", status: "queued", data: { to: "queued@example.com", subject: "x", text: "x", html: "x" } });

    const { text, file } = await pack("everything");
    expect(file.tables.records?.map((row) => row.kind).sort()).toEqual(["listener"]);
    expect(text).not.toContain("queued@example.com");
    expect(text).not.toContain('"digest"');
  });

  it("never carries staff accounts or anything secret", async () => {
    await saveEmailSettings({ db: source, station, user: owner }, { host: "mail.example.com", port: 587, security: "starttls", username: "u", password: "smtp-secret", fromName: "Old FM", fromEmail: "a@example.com", perMinute: 60 });
    await source.integrations.upsert({ stationId: station.id, type: "azuracast", config: { baseUrl: "https://radio.example.com" }, secret: "azuracast-secret", status: "connected" });
    const { text } = await pack("everything");
    for (const secret of ["smtp-secret", "azuracast-secret", "mail.example.com", owner.email, "passwordHash"]) expect(text).not.toContain(secret);
  });

  it("carries team notices and read counts, but never the chat, announcements or webhook addresses", async () => {
    await source.records.create({ stationId: station.id, kind: "notice", status: "posted", data: { title: "Studio closed", body: "", roles: [], expiresAt: null, author: "Sam" } });
    await source.records.create({ stationId: station.id, kind: "post_views", uniqueKey: "news:a:2026-11-03", value: "a", status: "news", data: { day: "2026-11-03", count: 4 } });
    await source.records.create({ stationId: station.id, kind: "chat_message", status: "visible", data: { name: "Kit", message: "words-from-the-chat", staff: false, sender: "digest-of-kit" } });
    await source.records.create({ stationId: station.id, kind: "chat_mute", uniqueKey: "digest-of-kit", status: "active", data: { until: "2099-01-01T00:00:00.000Z" } });
    await source.records.create({ stationId: station.id, kind: "announced", uniqueKey: "show:a:2026-11-03T09:00:00.000Z", status: "done" });
    await source.integrations.upsert({ stationId: station.id, type: "webhooks", config: { hooks: [] }, secret: "webhook-secret", status: "connected" });

    const { text, file } = await pack("everything");
    expect(file.tables.records?.map((row) => row.kind).sort()).toEqual(["notice", "post_views"]);
    for (const secret of ["words-from-the-chat", "digest-of-kit", "webhook-secret", "show:a:"]) expect(text).not.toContain(secret);
    expect((await pack("website")).file.tables.records ?? []).toEqual([]);

    await importStation(await staff(), file, { applyDesign: false });
    expect(await target.records.findByUniqueKey(destination.id, "post_views", "news:a:2026-11-03")).toMatchObject({ value: "a", data: { count: 4 } });
    expect((await target.records.list({ stationId: destination.id, kind: "notice" })).items.map((row) => row.data.title)).toEqual(["Studio closed"]);
  });

  it("names what would not fit in the file", async () => {
    const { file } = await pack("website");
    expect(file.mediaLeftOut).toBe(0);
    expect((await previewImport(file, destination.id)).imagesLeftOut).toBe(0);
  });
});

describe("reading a file", () => {
  it("turns away anything else", () => {
    for (const text of ["", "not json", "[]", `{"format":"something-else"}`, `{"format":"auvyra-station-export","version":99}`]) expect(parseStationFile(text, NEW_URL)).toBeNull();
  });

  it("previews without changing anything", async () => {
    await source.news.create({ stationId: station.id, title: "Launch day", slug: "launch" });
    const { file } = await pack("website");
    expect(await previewImport(file, destination.id)).toMatchObject({ stationName: "Old FM", scope: "website", counts: { news: 1 }, invalid: 0 });
    expect(await target.news.list({ stationId: destination.id })).toMatchObject({ total: 0 });
  });

  it("points images at the new address", async () => {
    await source.news.create({ stationId: station.id, title: "With image", slug: "image", featuredImageUrl: `${APP_URL}/media/abc.png`, body: `<img src="${APP_URL}/media/abc.png">` });
    const { file } = await pack("website");
    expect(file.tables.news?.[0]).toMatchObject({ featuredImageUrl: `${NEW_URL}/media/abc.png` });
    expect(String(file.tables.news?.[0]?.body)).toContain(`${NEW_URL}/media/abc.png`);
  });

  it("leaves other links alone", async () => {
    await source.news.create({ stationId: station.id, title: "Links", slug: "links", body: `<a href="${APP_URL}/news">News</a>` });
    const { file } = await pack("website");
    expect(String(file.tables.news?.[0]?.body)).toContain(`${APP_URL}/news`);
  });

  it("counts rows it cannot use, and leaves them out", async () => {
    await source.news.create({ stationId: station.id, title: "Good", slug: "good" });
    const { file } = await pack("website");
    file.tables.news!.push({ id: "not-an-id", title: "" });
    expect((await previewImport(file, destination.id)).invalid).toBe(1);
    const result = await importStation(await staff(), file, { applyDesign: false });
    expect(result?.added.news).toBe(1);
  });

  it("still reads the export format from before", async () => {
    const old = {
      exportedAt: "2026-01-01T00:00:00.000Z",
      station: { name: "Old FM", description: null, branding: {} },
      siteConfig: { hero: "kept" },
      news: [],
      articles: [],
      pages: [],
      presenters: [],
      shows: [],
    };
    expect(parseStationFile(JSON.stringify(old), NEW_URL)).toMatchObject({ version: 2, scope: "website", settings: { "site.config": { hero: "kept" } } });
  });
});

describe("importing", () => {
  it("moves a station to another database engine with its dates and links intact", async () => {
    const published = new Date("2026-03-01T09:30:00.000Z");
    const news = await source.news.create({ stationId: station.id, title: "Launch day", slug: "launch", status: "published", publishedAt: published, body: "<p>Hello</p>" });
    await source.pages.create({ stationId: station.id, title: "About", slug: "about", showInNavigation: true });
    const presenter = await source.presenters.create({ stationId: station.id, name: "Sam", slug: "sam" });
    const poll = await source.records.create({ stationId: station.id, kind: "poll", status: "open", data: { question: "Best show?", options: [{ id: "a", label: "Breakfast" }] } });
    await source.records.create({ stationId: station.id, kind: "poll_vote", parentId: poll.id, uniqueKey: `${poll.id}:voter`, value: "a", status: "counted" });
    await source.settings.set(station.id, "site.config", { design: { headline: "Hello" } });
    await source.settings.set(station.id, "live.djNames", { [presenter.id]: ["djsam"] });
    await target.settings.set(destination.id, "live.djNames", { "already-here": ["djold"] });

    const { file } = await pack("everything");
    const result = await importStation(await staff(), file, { applyDesign: false });
    expect(result?.added).toMatchObject({ news: 1, pages: 1, presenters: 1, records: 2 });

    const moved = await target.news.findById(news.id);
    expect(moved).toMatchObject({ stationId: destination.id, title: "Launch day", status: "published", body: "<p>Hello</p>" });
    expect(moved?.publishedAt?.toISOString()).toBe(published.toISOString());
    expect(moved?.createdAt).toBeInstanceOf(Date);
    expect(await target.presenters.findById(presenter.id)).toMatchObject({ name: "Sam" });
    // The DJ names linked to presenters come too, without the design, and add to those already there.
    expect((await target.settings.get(destination.id, "live.djNames"))?.value).toEqual({ [presenter.id]: ["djsam"], "already-here": ["djold"] });
    expect(await target.records.findByUniqueKey(destination.id, "poll_vote", `${poll.id}:voter`)).toMatchObject({ parentId: poll.id, value: "a" });
  });

  it("changes nothing when run a second time", async () => {
    await source.news.create({ stationId: station.id, title: "Launch day", slug: "launch" });
    await source.records.create({ stationId: station.id, kind: "poll", status: "open", data: {} });
    const { file } = await pack("website");
    const first = await importStation(await staff(), file, { applyDesign: false });
    const second = await importStation(await staff(), file, { applyDesign: false });
    expect(first?.added).toMatchObject({ news: 1, records: 1 });
    expect(second?.added).toMatchObject({ news: 0, records: 0 });
    expect((await target.news.list({ stationId: destination.id })).total).toBe(1);
  });

  it("does not overwrite what is already on the new site", async () => {
    await target.news.create({ stationId: destination.id, title: "Written here", slug: "launch" });
    await source.news.create({ stationId: station.id, title: "From the file", slug: "launch" });
    const { file } = await pack("website");
    expect((await importStation(await staff(), file, { applyDesign: false }))?.added.news).toBe(0);
    expect((await target.news.findBySlug(destination.id, "launch"))?.title).toBe("Written here");
  });

  it("only replaces the design when asked", async () => {
    await source.settings.set(station.id, "site.config", { design: { headline: "From the file" } });
    const { file } = await pack("website");

    await importStation(await staff(), file, { applyDesign: false });
    expect((await target.stations.findById(destination.id))?.name).toBe("New FM");
    expect(await target.settings.get(destination.id, "site.config")).toBeNull();

    await target.settings.set(destination.id, "site.draft", { old: "draft" });
    await importStation(await staff(), file, { applyDesign: true });
    expect(await target.stations.findById(destination.id)).toMatchObject({ name: "Old FM", description: "From the old place", timezone: "Europe/Paris" });
    expect((await target.settings.get(destination.id, "site.config"))?.value).toEqual({ design: { headline: "From the file" } });
    // Publishing an old draft would quietly undo the import.
    expect(await target.settings.get(destination.id, "site.draft")).toBeNull();
  });

  it("is for owners", async () => {
    const { file } = await pack("website");
    expect(await importStation({ db: target, user: await makeUser(target, "administrator"), station: destination }, file, { applyDesign: true })).toBeNull();
    expect((await target.stations.findById(destination.id))?.name).toBe("New FM");
  });

  it("leaves team accounts as they are, and records who did it", async () => {
    const before = (await target.users.list({ perPage: 100 })).total;
    const context = await staff();
    const { file } = await pack("everything");
    await importStation(context, file, { applyDesign: true });
    expect((await target.users.list({ perPage: 100 })).total).toBe(before + 1);
    const { items } = await target.activityLogs.list({ stationId: destination.id });
    expect(items[0]).toMatchObject({ action: "system.imported", actorId: context.user.id });
  });

  it("moves listeners' accounts without their passwords, which they set again", async () => {
    const { listener } = await registerListener(source, station, { name: "Sam", email: "listener@example.com", password: PASSWORD, website: "" });
    await saveFavorite(source, station.id, listener!.id, "show", "show-1", { title: "Breakfast" });
    const { file } = await pack("everything");
    // Not even the hash is in the file.
    expect(JSON.stringify(file)).not.toContain("$argon2");
    await importStation(await staff(), file, { applyDesign: false });
    expect(await authenticateListener(target, destination.id, "listener@example.com", PASSWORD)).toMatchObject({ ok: false, message: expect.stringContaining("Forgot your password?") });
    expect(await target.records.count({ stationId: destination.id, kind: "favorite", parentId: listener!.id })).toBe(1);
  });

  it("takes in only what an export of the same kind holds, so a made-up file can't queue email or sign anyone in", async () => {
    const { file } = await pack("website");
    const now = new Date().toISOString();
    const row = (kind: string, data: Record<string, unknown>) => ({ id: crypto.randomUUID(), stationId: station.id, kind, parentId: null, uniqueKey: null, value: null, status: "queued", data, createdAt: now, updatedAt: now });
    const planted = {
      ...file,
      tables: {
        ...file.tables,
        records: [
          ...(file.tables.records ?? []),
          row("email", { to: "victim@example.com", subject: "Your account", text: "Sign in at https://attacker.example", html: "" }),
          row("listener_session", { tokenHash: "x".repeat(64), expiresAt: "2099-01-01T00:00:00Z" }),
          row("listener", { name: "Planted", email: "planted@example.com", passwordHash: "$argon2id$v=19$planted", verifiedAt: now }),
        ],
        contactSubmissions: [{ id: crypto.randomUUID(), stationId: station.id, name: "X", email: "x@example.com", subject: "", message: "Hi", status: "new", createdAt: now, updatedAt: now }],
      },
    };
    const summary = await importStation(await staff(), planted, { applyDesign: false });
    expect(summary?.invalid).toBeGreaterThanOrEqual(4);
    for (const kind of ["email", "listener_session", "listener"] as const) expect(await target.records.count({ stationId: destination.id, kind })).toBe(0);
  });

  it("restores images, without overwriting one that is already there", async () => {
    const storedName = await addImage();
    const { file } = await pack("website");
    const stored = path.join(directory, storedName);

    await rm(stored);
    expect((await importStation(await staff(), file, { applyDesign: false }))?.added.mediaAssets).toBe(1);
    expect(await readFile(stored)).toEqual(PNG);

    await writeFile(stored, "kept");
    await importStation(await staff(), file, { applyDesign: false });
    expect(await readFile(stored, "utf8")).toBe("kept");
  });

  it("refuses a file that is not really an image", async () => {
    const storedName = await addImage();
    const { file } = await pack("website");
    await rm(path.join(directory, storedName));
    file.media[0]!.data = Buffer.from("<script>alert(1)</script>").toString("base64");
    await importStation(await staff(), file, { applyDesign: false });
    expect(await readdir(directory)).not.toContain(storedName);
  });

  it("will not write outside the uploads folder", async () => {
    await addImage();
    const { file } = await pack("website");
    const escape = "../escaped.png";
    file.media.push({ storedName: escape, data: PNG.toString("base64") });
    file.tables.mediaAssets!.push({ ...file.tables.mediaAssets![0]!, id: randomUUID(), storedName: escape });
    const result = await importStation(await staff(), file, { applyDesign: false });
    expect(result?.invalid).toBe(1);
    expect(await readdir(path.dirname(directory))).not.toContain("escaped.png");
  });
});

import { randomUUID } from "node:crypto";
import { parseServerEnv } from "@auvyra/config";
import { createDatabase, expandShows, type DatabaseAdapter, type Station, type User, type UserRole } from "@auvyra/database";
import { DateTime } from "luxon";
import { MongoMemoryServer } from "mongodb-memory-server";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { brandingStyle, FONT_PRESETS, isLegibleOnBackground, readableInk } from "../branding";
import { isPubliclyVisible, queryText } from "../public-site";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { bucketSamples, summarizeListeners } from "../analytics";
import { hashPassword, verifyPassword } from "../auth/password";
import { layoutWeek, weekStart } from "../schedule-view";
import { DEFAULT_NAVIGATION, HOMEPAGE_SECTIONS, loadSiteConfig, SITE_CONFIG_KEY } from "../site-config";
import { sanitizeRichText } from "../sanitize";
import { isSetupComplete, runSystemChecks, SETUP_COMPLETE_KEY, tokensMatch } from "../setup";
import { addApplicationNote, deleteApplication, saveApplicationsConfig, setApplicationStatus, submitApplication } from "./applications";
import { deleteContact, setContactStatus, submitContact } from "./contact";
import { deleteMedia, detectImageType, MAX_UPLOAD_BYTES, mediaStorage, readMedia, uploadMedia } from "./media";
import { saveSystemConfig, systemConfigSchema } from "../system-config";
import { changeOwnPassword, createUser, deleteUser, resetUserPassword, setUserEnabled, setUserRole } from "./users";
import { canEditContent, canReadContent, deleteContent, findStationContent, saveContent, type ContentInput } from "./content";
import { deletePresenter, findLinkedPresenter, loadPresenterDashboard, saveOwnProfile, savePresenter, type PresenterInput } from "./presenters";
import { deleteShow, saveShow, type ShowInput } from "./shows";
import { createSitePage, listVersions, loadVersion, saveAppearance, saveDraft, setSitePageLive } from "./site";
import { saveBranding, saveStation } from "./station";

let server: MongoMemoryServer;
let db: DatabaseAdapter;
let station: Station;
let otherStation: Station;

beforeAll(async () => {
  server = await MongoMemoryServer.create();
  db = await createDatabase({ provider: "mongodb", url: server.getUri("auvyra-services") });
  await db.connect();
  await db.initialize();
});

afterAll(async () => {
  await db.disconnect();
  await server.stop();
});

beforeEach(async () => {
  station = await db.stations.create({ name: "Test", slug: randomUUID() });
  otherStation = await db.stations.create({ name: "Other", slug: randomUUID() });
});

const makeUser = (role: UserRole): Promise<User> =>
  db.users.create({ email: `${randomUUID()}@example.com`, name: role, passwordHash: "x", role });

const contentContext = async (role: UserRole) => ({ db, user: await makeUser(role), stationId: station.id });

const content = (overrides: Partial<ContentInput> = {}): ContentInput => ({
  title: "Hello",
  slug: `hello-${randomUUID().slice(0, 8)}`,
  body: "<p>Hi</p>",
  excerpt: "",
  category: "",
  tags: [],
  featuredImageUrl: "",
  seoTitle: "",
  seoDescription: "",
  status: "draft",
  publishedAt: null,
  showInNavigation: false,
  ...overrides,
});

describe("rich text sanitization", () => {
  it.each([
    ['<script>alert(1)</script><p>ok</p>', "<p>ok</p>"],
    ['<img src="x" onerror="alert(1)">', '<img src="x" />'],
    ['<a href="javascript:alert(1)">x</a>', '<a rel="noopener noreferrer nofollow">x</a>'],
    ['<a href="data:text/html,<script>alert(1)</script>">x</a>', '<a rel="noopener noreferrer nofollow">x</a>'],
    ['<p style="position:fixed" onclick="x()">t</p>', "<p>t</p>"],
    ["<iframe src='https://evil.example'></iframe><p>t</p>", "<p>t</p>"],
    ['<svg onload="alert(1)"></svg>', ""],
    ['<img src="data:image/svg+xml,<svg onload=alert(1)>">', "<img />"],
  ])("cleans %s", (dirty, clean) => {
    expect(sanitizeRichText(dirty)).toBe(clean);
  });

  it("keeps editor formatting and hardens links", () => {
    const html = '<h2>T</h2><p><strong>b</strong> <em>i</em></p><ul><li>x</li></ul><a href="https://a.example" target="_blank">l</a>';
    expect(sanitizeRichText(html)).toContain("<h2>T</h2>");
    expect(sanitizeRichText(html)).toContain('rel="noopener noreferrer nofollow"');
  });
});

describe("content permissions", () => {
  describe("who can see what", () => {
    const person = (role: UserRole, id = randomUUID()) => ({ id, role });
    const author = randomUUID();
    const draft = { status: "draft", publishedAt: null, authorId: author } as const;
    const scheduled = { status: "published", publishedAt: new Date(Date.now() + 60_000), authorId: author } as const;
    const live = { status: "published", publishedAt: new Date(Date.now() - 60_000), authorId: author } as const;

    it("keeps unpublished items to their author and editors", () => {
      for (const item of [draft, scheduled]) {
        expect(canReadContent(person("viewer"), "news", item)).toBe(false);
        expect(canReadContent(person("writer"), "news", item)).toBe(false);
        expect(canReadContent(person("writer", author), "news", item)).toBe(true);
        expect(canReadContent(person("editor"), "news", item)).toBe(true);
      }
    });

    it("shows everyone what is published, but only lets the right people edit it", () => {
      expect(canReadContent(person("viewer"), "news", live)).toBe(true);
      expect(canEditContent(person("viewer", author), "news", live)).toBe(false);
      expect(canEditContent(person("writer"), "news", live)).toBe(false);
      expect(canEditContent(person("editor"), "news", live)).toBe(true);
    });

    it("leaves pages to editors", () => {
      expect(canEditContent(person("writer", author), "pages", draft)).toBe(false);
      expect(canReadContent(person("writer", author), "pages", draft)).toBe(false);
    });
  });

  it("sanitizes the body before storing", async () => {
    const context = await contentContext("editor");
    const result = await saveContent(context, "articles", null, content({ body: "<p>x</p><script>bad()</script>" }));
    const saved = await db.articles.findById((result as { id: string }).id);
    expect(saved?.body).toBe("<p>x</p>");
    expect(saved?.authorId).toBe(context.user.id);
  });

  it("stops a viewer writing anything", async () => {
    const result = await saveContent(await contentContext("viewer"), "news", null, content());
    expect(result).toMatchObject({ ok: false });
    expect((await db.news.list({ stationId: station.id })).total).toBe(0);
  });

  it("lets a presenter draft but not publish", async () => {
    const context = await contentContext("writer");
    expect(await saveContent(context, "news", null, content({ status: "published" }))).toMatchObject({ ok: false });
    expect(await saveContent(context, "news", null, content())).toMatchObject({ ok: true });
  });

  it("limits presenters to their own drafts", async () => {
    const author = await contentContext("writer");
    const other = await contentContext("writer");
    const { id } = (await saveContent(author, "news", null, content())) as { id: string };
    expect(await saveContent(other, "news", id, content({ title: "Hijacked" }))).toMatchObject({ ok: false });
    expect(await deleteContent(other, "news", id)).toMatchObject({ ok: false });
    expect(await saveContent(author, "news", id, content({ title: "Mine" }))).toMatchObject({ ok: true });
  });

  it("stops a presenter changing their item once it is published", async () => {
    const author = await contentContext("writer");
    const { id } = (await saveContent(author, "news", null, content())) as { id: string };
    await db.news.update(id, { status: "published" });
    expect(await saveContent(author, "news", id, content())).toMatchObject({ ok: false });
    expect(await deleteContent(author, "news", id)).toMatchObject({ ok: false });
  });

  it("lets editors change anyone's content", async () => {
    const author = await contentContext("writer");
    const { id } = (await saveContent(author, "news", null, content())) as { id: string };
    expect(await saveContent(await contentContext("editor"), "news", id, content({ status: "published" }))).toMatchObject({ ok: true });
    const saved = await db.news.findById(id);
    expect(saved?.status).toBe("published");
    expect(saved?.publishedAt).toBeInstanceOf(Date);
    expect(saved?.authorId).toBe(author.user.id);
  });

  it("cannot reach another station's content", async () => {
    const context = await contentContext("owner");
    const foreign = await db.news.create({ stationId: otherStation.id, title: "Theirs", slug: "theirs" });
    expect(await saveContent(context, "news", foreign.id, content())).toMatchObject({ ok: false });
    expect(await deleteContent(context, "news", foreign.id)).toMatchObject({ ok: false });
    expect(await findStationContent(db, "news", foreign.id, station.id)).toBeNull();
    expect((await db.news.findById(foreign.id))?.title).toBe("Theirs");
  });

  it("reports a slug clash on the slug field", async () => {
    const context = await contentContext("editor");
    await saveContent(context, "news", null, content({ slug: "same" }));
    const result = await saveContent(context, "news", null, content({ slug: "same" }));
    expect(result).toMatchObject({ ok: false, fields: { slug: expect.any(String) } });
  });

  it("stores article fields, and scheduling keeps the chosen date", async () => {
    const context = await contentContext("editor");
    const when = "2030-01-01T09:00:00.000Z";
    const result = await saveContent(context, "articles", null, content({ status: "published", publishedAt: when, tags: ["a"], excerpt: "E", seoTitle: "S" }));
    const saved = await db.articles.findById((result as { id: string }).id);
    expect(saved).toMatchObject({ excerpt: "E", tags: ["a"], seo: { title: "S", description: null } });
    expect(saved?.publishedAt?.toISOString()).toBe(when);
    expect((await db.articles.listPublished(station.id)).total).toBe(0);
  });

  it("rejects unsafe featured image URLs", async () => {
    const result = await saveContent(await contentContext("editor"), "news", null, content({ featuredImageUrl: "javascript:alert(1)" }));
    expect(result).toMatchObject({ ok: false, fields: { featuredImageUrl: expect.any(String) } });
  });
});

const presenter = (overrides: Partial<PresenterInput> = {}): PresenterInput => ({
  name: "Ana Reyes",
  photoUrl: "",
  bio: "",
  socialLinks: [],
  status: "active",
  ...overrides,
});

const show = (overrides: Partial<ShowInput> = {}): ShowInput => ({
  name: "Morning Run",
  description: "",
  artworkUrl: "",
  presenterIds: [],
  timezone: "Europe/London",
  startDate: "2026-03-02",
  startTime: "07:00",
  durationMinutes: 120,
  recurrence: { frequency: "weekly", daysOfWeek: [1], until: null },
  exceptions: [],
  isSpecialEvent: false,
  status: "active",
  ...overrides,
});

describe("pages", () => {
  it("is limited to editors and above", async () => {
    expect(await saveContent(await contentContext("writer"), "pages", null, content())).toMatchObject({ ok: false });
    expect(await saveContent(await contentContext("editor"), "pages", null, content())).toMatchObject({ ok: true });
  });

  it("refuses addresses that belong to built-in pages", async () => {
    const result = await saveContent(await contentContext("editor"), "pages", null, content({ slug: "dashboard" }));
    expect(result).toMatchObject({ ok: false, fields: { slug: expect.any(String) } });
  });

  it("stores the navigation flag", async () => {
    const result = await saveContent(await contentContext("owner"), "pages", null, content({ showInNavigation: true }));
    expect((await db.pages.findById((result as { id: string }).id))?.showInNavigation).toBe(true);
  });

  it("will not let a presenter delete one", async () => {
    const { id } = (await saveContent(await contentContext("owner"), "pages", null, content())) as { id: string };
    expect(await deleteContent(await contentContext("writer"), "pages", id)).toMatchObject({ ok: false });
  });
});

describe("branding", () => {
  it("picks readable ink for any primary color", () => {
    expect(readableInk("#8B5CF6")).toBe("#09090f");
    expect(readableInk("#FFE600")).toBe("#09090f");
    expect(readableInk("#102040")).toBe("#f8fafc");
  });

  it("keeps links legible when an accent color would disappear", () => {
    const style = brandingStyle({ logoUrl: null, faviconUrl: null, primaryColor: "#8B5CF6", accentColor: "#101018", fontFamily: null });
    expect(style).toMatchObject({ "--secondary": "#f8fafc" });
    expect(isLegibleOnBackground("#A78BFA")).toBe(true);
  });

  it("ignores a font that is not on the allowlist", () => {
    const style = brandingStyle({ logoUrl: null, faviconUrl: null, primaryColor: "#8B5CF6", accentColor: "#A78BFA", fontFamily: "x; background:url(//evil)" }) as Record<string, string>;
    expect(style["--brand-display"]).toBe(FONT_PRESETS.auvyra.display);
  });
});

describe("search parameters", () => {
  it("treats a repeated parameter as empty, rather than crashing a page", () => {
    expect(queryText(["a", "b"], 10)).toBe("");
    expect(queryText(undefined, 10)).toBe("");
    expect(queryText("  harbor  ", 4)).toBe("harb");
  });
});

describe("site configuration", () => {
  const appearance = (overrides = {}) => ({
    logoUrl: "",
    faviconUrl: "",
    primaryColor: "#112233",
    accentColor: "#AABBCC",
    font: "editorial",
    tagline: "After dark",
    footerText: "",
    showPoweredBy: false,
    showListenButton: true,
    showListenerCount: true,
    homepage: [{ id: "news", enabled: true }, { id: "hero", enabled: false }],
    ...overrides,
  });

  it("is limited to administrators and above", async () => {
    expect(await saveAppearance({ db, user: await makeUser("editor"), station }, appearance())).toMatchObject({ ok: false });
    expect(await saveDraft({ db, user: await makeUser("editor"), station }, appearance())).toMatchObject({ ok: false });
  });

  it("saves branding and site options together", async () => {
    await saveAppearance({ db, user: await makeUser("owner"), station }, appearance());
    const fresh = await db.stations.findById(station.id);
    const config = await loadSiteConfig(db, station.id);
    expect(fresh?.branding).toMatchObject({ primaryColor: "#112233", fontFamily: "editorial" });
    expect(config).toMatchObject({ tagline: "After dark", showPoweredBy: false, showListenerCount: true });
  });

  it("keeps section order and adds any section missing from the saved list", async () => {
    await saveAppearance({ db, user: await makeUser("owner"), station }, appearance());
    const { homepage } = await loadSiteConfig(db, station.id);
    const ids = homepage.map((section) => section.id);
    expect(homepage.filter((section) => section.id === "news" || section.id === "hero")).toMatchObject([{ id: "news", enabled: true }, { id: "hero", enabled: false }]);
    expect(ids.indexOf("articles")).toBe(ids.indexOf("news") + 1);
    expect(ids.toSorted()).toEqual(Object.keys(HOMEPAGE_SECTIONS).toSorted());
  });

  it("rejects an unknown font and unsafe image URLs", async () => {
    const context = { db, user: await makeUser("owner"), station };
    expect(await saveAppearance(context, appearance({ font: "comic" }))).toMatchObject({ ok: false });
    expect(await saveAppearance(context, appearance({ logoUrl: "javascript:alert(1)" }))).toMatchObject({ ok: false });
  });

  it.each(["javascript:alert(1)", "//evil.example", "/\\evil.example", "data:text/html,x", "ftp://x.example"])("rejects the menu link %s", async (href) => {
    expect(await saveAppearance({ db, user: await makeUser("owner"), station }, appearance({ navigation: [{ label: "X", href }] }))).toMatchObject({ ok: false });
  });

  it("accepts internal and external menu links", async () => {
    const links = [{ label: "About", href: "/about", children: [{ label: "Team", href: "/presenters" }] }, { label: "Shop", href: "https://shop.example", children: [] }];
    expect(await saveAppearance({ db, user: await makeUser("owner"), station }, appearance({ navigation: links }))).toMatchObject({ ok: true });
    expect((await loadSiteConfig(db, station.id)).navigation).toEqual(links);
  });

  it("refuses an unsafe link in a dropdown", async () => {
    const navigation = [{ label: "About", href: "/about", children: [{ label: "X", href: "javascript:alert(1)" }] }];
    expect(await saveAppearance({ db, user: await makeUser("owner"), station }, appearance({ navigation }))).toMatchObject({ ok: false });
  });

  it("keeps every design setting through a publish", async () => {
    const owner = await makeUser("owner");
    const design = { buttons: "pill", ticker: true, playerBar: "compact" };
    const customTheme = { background: "#101010", surface: "#202020", elevated: "#303030", foreground: "#fafafa", muted: "#c0c0c0" };
    const popup = { enabled: true, heading: "Hello", body: "Welcome", label: "", href: "", delaySeconds: 3 };
    await saveAppearance({ db, user: owner, station }, appearance({ theme: "custom", customTheme, design, popup, contactInfo: { email: "studio@example.com" } }));
    const config = await loadSiteConfig(db, station.id);
    expect(config).toMatchObject({ theme: "custom", customTheme, popup, contactInfo: { email: "studio@example.com" } });
    expect(config.design).toMatchObject(design);
  });

  it("keeps a history of published designs, including the one before the first", async () => {
    const context = { db, user: await makeUser("owner"), station };
    await saveAppearance(context, appearance({ tagline: "First" }));
    await saveAppearance(context, appearance({ tagline: "Second" }));
    const versions = await listVersions(context);
    expect(versions).toHaveLength(3);
    expect(versions.at(-1)?.savedBy).toBe("Before version history");
    expect(await loadVersion(context, versions[1]!.id)).toMatchObject({ ok: true, values: { tagline: "First" } });
  });

  it("stops keeping versions at the limit, and hides them from people who cannot edit the site", async () => {
    const context = { db, user: await makeUser("owner"), station };
    for (let index = 0; index < 22; index += 1) await saveAppearance(context, appearance({ tagline: `Version ${index}` }));
    expect(await listVersions(context)).toHaveLength(20);
    const editor = { db, user: await makeUser("editor"), station };
    expect(await listVersions(editor)).toEqual([]);
    const [newest] = await listVersions(context);
    expect(await loadVersion(editor, newest!.id)).toMatchObject({ ok: false });
    expect(await loadVersion(context, "00000000-0000-4000-8000-000000000000")).toMatchObject({ ok: false });
  });

  it("makes new pages as drafts and refuses built-in addresses", async () => {
    const context = { db, user: await makeUser("owner"), station };
    const created = await createSitePage(context, "About the station");
    expect(created).toMatchObject({ ok: true, slug: "about-the-station" });
    expect(await db.pages.findBySlug(station.id, "about-the-station")).toMatchObject({ status: "draft" });
    expect(await createSitePage(context, "Listen")).toMatchObject({ ok: false, fields: { title: "This address is used by a built-in page." } });
    expect(await createSitePage(context, "About the station")).toMatchObject({ ok: false, fields: { title: "Another item already uses this address." } });
    expect(await createSitePage(context, "   ")).toMatchObject({ ok: false });
    expect(await createSitePage({ ...context, user: await makeUser("editor") }, "Nope")).toMatchObject({ ok: false });
  });

  it("puts a page live and takes it down, only within its own station", async () => {
    const context = { db, user: await makeUser("owner"), station };
    await createSitePage(context, "Sponsors");
    const page = await db.pages.findBySlug(station.id, "sponsors");
    expect(await setSitePageLive(context, page!.id, true)).toMatchObject({ ok: true });
    expect(await db.pages.findById(page!.id)).toMatchObject({ status: "published" });
    expect((await db.pages.findById(page!.id))?.publishedAt).not.toBeNull();
    expect(await setSitePageLive(context, page!.id, false)).toMatchObject({ ok: true });
    expect(await db.pages.findById(page!.id)).toMatchObject({ status: "draft" });
    expect(await setSitePageLive({ ...context, station: otherStation }, page!.id, true)).toMatchObject({ ok: false });
  });

  it("falls back to defaults if the stored value is corrupt", async () => {
    await db.settings.set(station.id, SITE_CONFIG_KEY, { navigation: "not-a-list" });
    expect((await loadSiteConfig(db, station.id)).navigation).toEqual(DEFAULT_NAVIGATION);
  });
});

describe("public visibility", () => {
  const now = new Date("2026-06-01T12:00:00Z");
  it("hides drafts and anything dated in the future", () => {
    expect(isPubliclyVisible({ status: "published", publishedAt: new Date("2026-06-01T11:00:00Z") }, now)).toBe(true);
    expect(isPubliclyVisible({ status: "published", publishedAt: new Date("2026-06-01T13:00:00Z") }, now)).toBe(false);
    expect(isPubliclyVisible({ status: "draft", publishedAt: new Date("2026-05-01T00:00:00Z") }, now)).toBe(false);
    expect(isPubliclyVisible({ status: "published", publishedAt: null }, now)).toBe(false);
  });
});

describe("contact messages", () => {
  const form = (overrides = {}) => ({ name: "Sam", email: "sam@example.com", subject: "", message: "Love the late show.", website: "", ...overrides });

  it("stores a valid message", async () => {
    expect(await submitContact(db, station.id, form())).toMatchObject({ ok: true });
    expect((await db.contactSubmissions.list({ stationId: station.id })).items[0]).toMatchObject({ name: "Sam", status: "new", subject: null });
  });

  it("quietly drops a filled honeypot", async () => {
    expect(await submitContact(db, station.id, form({ website: "https://spam.example" }))).toMatchObject({ ok: true });
    expect(await db.contactSubmissions.count({ stationId: station.id })).toBe(0);
  });

  it("validates fields", async () => {
    expect(await submitContact(db, station.id, form({ email: "nope", message: "short" }))).toMatchObject({
      ok: false,
      fields: { email: expect.any(String), message: expect.any(String) },
    });
  });

  it("limits who can read and change messages", async () => {
    const created = await db.contactSubmissions.create({ stationId: station.id, name: "S", email: "s@example.com", message: "Hello there friend" });
    const editor = { db, user: await makeUser("editor"), stationId: station.id };
    const owner = { db, user: await makeUser("owner"), stationId: station.id };
    expect(await setContactStatus(editor, created.id, "read")).toMatchObject({ ok: false });
    expect(await deleteContact(editor, created.id)).toMatchObject({ ok: false });
    expect(await setContactStatus(owner, created.id, "read")).toMatchObject({ ok: true });
    expect(await setContactStatus(owner, created.id, "bogus")).toMatchObject({ ok: false });
  });

  it("cannot reach another station' messages", async () => {
    const created = await db.contactSubmissions.create({ stationId: otherStation.id, name: "S", email: "s@example.com", message: "Hello there friend" });
    const owner = { db, user: await makeUser("owner"), stationId: station.id };
    expect(await setContactStatus(owner, created.id, "read")).toMatchObject({ ok: false });
    expect(await deleteContact(owner, created.id)).toMatchObject({ ok: false });
  });
});

describe("user management", () => {
  const person = (overrides = {}) => ({ name: "New", email: `${randomUUID()}@example.com`, role: "viewer", ...overrides });

  it("issues a temporary password that works", async () => {
    const owner = await makeUser("owner");
    const result = await createUser({ db, user: owner }, person({ role: "editor" }));
    const saved = await db.users.findById(result.ok ? result.id! : "");
    expect(await verifyPassword(saved!.passwordHash, result.temporaryPassword!)).toBe(true);
    expect(saved?.role).toBe("editor");
  });

  it("stops anyone below administrator", async () => {
    expect(await createUser({ db, user: await makeUser("editor") }, person())).toMatchObject({ ok: false });
  });

  it("stops an administrator creating or promoting their equals", async () => {
    const admin = await makeUser("administrator");
    expect(await createUser({ db, user: admin }, person({ role: "administrator" }))).toMatchObject({ ok: false });
    const viewer = await makeUser("viewer");
    expect(await setUserRole({ db, user: admin }, viewer.id, "owner")).toMatchObject({ ok: false });
  });

  it("stops an administrator touching an owner or another administrator", async () => {
    const admin = await makeUser("administrator");
    const owner = await makeUser("owner");
    const peer = await makeUser("administrator");
    expect(await setUserEnabled({ db, user: admin }, owner.id, false)).toMatchObject({ ok: false });
    expect(await resetUserPassword({ db, user: admin }, owner.id)).toMatchObject({ ok: false });
    expect(await deleteUser({ db, user: admin }, peer.id)).toMatchObject({ ok: false });
  });

  it("stops you changing your own role, status or account", async () => {
    const owner = await makeUser("owner");
    expect(await setUserRole({ db, user: owner }, owner.id, "viewer")).toMatchObject({ ok: false });
    expect(await setUserEnabled({ db, user: owner }, owner.id, false)).toMatchObject({ ok: false });
    expect(await deleteUser({ db, user: owner }, owner.id)).toMatchObject({ ok: false });
  });

  it("revokes sessions when disabling, resetting and deleting", async () => {
    const owner = await makeUser("owner");
    const target = await makeUser("viewer");
    const session = () => db.sessions.create({ tokenHash: randomUUID().replaceAll("-", "").repeat(2), userId: target.id, expiresAt: new Date(Date.now() + 60_000) });
    await session();
    await setUserEnabled({ db, user: owner }, target.id, false);
    expect(await db.sessions.deleteByUser(target.id)).toBe(0);
    await session();
    await resetUserPassword({ db, user: owner }, target.id);
    expect(await db.sessions.deleteByUser(target.id)).toBe(0);
    await session();
    await deleteUser({ db, user: owner }, target.id);
    expect(await db.sessions.deleteByUser(target.id)).toBe(0);
    expect(await db.users.findById(target.id)).toBeNull();
  });

  it("reports a duplicate email on the field", async () => {
    const owner = await makeUser("owner");
    const email = `${randomUUID()}@example.com`;
    await createUser({ db, user: owner }, person({ email }));
    expect(await createUser({ db, user: owner }, person({ email }))).toMatchObject({ ok: false, fields: { email: expect.any(String) } });
  });

  it("needs the current password to change your own", async () => {
    const passwordHash = await hashPassword("the original password");
    const user = await db.users.create({ email: `${randomUUID()}@example.com`, name: "Me", passwordHash });
    expect(await changeOwnPassword({ db, user }, { current: "wrong", next: "a brand new password" })).toMatchObject({ ok: false, fields: { current: expect.any(String) } });
    expect(await changeOwnPassword({ db, user }, { current: "the original password", next: "short" })).toMatchObject({ ok: false });
    expect(await changeOwnPassword({ db, user }, { current: "the original password", next: "a brand new password" })).toMatchObject({ ok: true });
    expect(await verifyPassword((await db.users.findById(user.id))!.passwordHash, "a brand new password")).toBe(true);
  });
});

describe("media uploads", () => {
  const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
  const WEBP = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 1]);
  let directory: string;

  beforeAll(async () => {
    directory = await mkdtemp(path.join(tmpdir(), "auvyra-media-"));
    process.env.UPLOADS_DIR = directory;
  });

  afterAll(async () => {
    delete process.env.UPLOADS_DIR;
    await rm(directory, { recursive: true, force: true });
  });

  const context = async (role: UserRole) => ({ db, user: await makeUser(role), stationId: station.id });

  it("identifies images by their bytes, not their name", () => {
    expect(detectImageType(PNG)?.mimeType).toBe("image/png");
    expect(detectImageType(WEBP)?.mimeType).toBe("image/webp");
    expect(detectImageType(new TextEncoder().encode("<svg onload=alert(1)>"))).toBeNull();
    expect(detectImageType(new TextEncoder().encode("<html><script>"))).toBeNull();
  });

  it("stores a real image under a generated name", async () => {
    const result = await uploadMedia(await context("writer"), { name: "../../../evil.png", bytes: PNG });
    const asset = await db.mediaAssets.findById((result as { id: string }).id);
    expect(asset?.storedName).toMatch(/^[0-9a-f-]{36}\.png$/);
    expect(await readMedia(asset!)).toEqual(Buffer.from(PNG));
  });

  it("refuses disguised, empty, oversized and unauthorized uploads", async () => {
    const editor = await context("editor");
    expect(await uploadMedia(editor, { name: "photo.png", bytes: new TextEncoder().encode("<script>") })).toMatchObject({ ok: false });
    expect(await uploadMedia(editor, { name: "a.png", bytes: new Uint8Array() })).toMatchObject({ ok: false });
    const huge = new Uint8Array(MAX_UPLOAD_BYTES + 1);
    huge.set(PNG);
    expect(await uploadMedia(editor, { name: "a.png", bytes: huge })).toMatchObject({ ok: false });
    expect(await uploadMedia(await context("viewer"), { name: "a.png", bytes: PNG })).toMatchObject({ ok: false });
  });

  it("stops accepting pictures once the Media Library holds as much as the station allows", async () => {
    const writer = await context("writer");
    const room = await mediaStorage(db, writer.stationId);
    expect(room.limitBytes).toBe(5 * 1024 ** 3);
    // Pretend the library is nearly full: just under the 1 GB the owner chose.
    await saveSystemConfig(db, writer.stationId, systemConfigSchema.parse({ storage: { mediaLimitGb: 1 } }));
    const filler = await db.mediaAssets.create({ stationId: writer.stationId, uploadedBy: writer.user.id, fileName: "big.png", storedName: "00000000-0000-4000-8000-000000000000.png", mimeType: "image/png", sizeBytes: 1024 ** 3 - room.usedBytes - 10 });
    const refused = await uploadMedia(writer, { name: "a.png", bytes: PNG });
    expect(refused).toMatchObject({ ok: false, message: expect.stringContaining("The Media Library is full") });
    // No limit lets it in, and so does making room.
    await saveSystemConfig(db, writer.stationId, systemConfigSchema.parse({ storage: { mediaLimitGb: 0 } }));
    expect(await uploadMedia(writer, { name: "a.png", bytes: PNG })).toMatchObject({ ok: true });
    await saveSystemConfig(db, writer.stationId, systemConfigSchema.parse({ storage: { mediaLimitGb: 1 } }));
    await db.mediaAssets.delete(filler.id);
    expect(await uploadMedia(writer, { name: "a.png", bytes: PNG })).toMatchObject({ ok: true });
    // Only sizes offered in the dashboard can be saved.
    expect(systemConfigSchema.safeParse({ storage: { mediaLimitGb: 3 } }).success).toBe(false);
    await saveSystemConfig(db, writer.stationId, systemConfigSchema.parse({}));
  });

  it("limits deletion to the uploader and editors, within the station", async () => {
    const uploader = await context("writer");
    const { id } = (await uploadMedia(uploader, { name: "a.png", bytes: PNG })) as { id: string };
    expect(await deleteMedia(await context("writer"), id)).toMatchObject({ ok: false });
    expect(await deleteMedia({ db, user: await makeUser("owner"), stationId: otherStation.id }, id)).toMatchObject({ ok: false });
    expect(await deleteMedia(uploader, id)).toMatchObject({ ok: true });
    expect(await db.mediaAssets.findById(id)).toBeNull();
  });
});

describe("applications", () => {
  const config = { open: ["dj"], intro: "", questions: [{ label: "Experience", required: true }, { label: "Links", required: false }] };
  const apply = (overrides = {}) => ({ position: "dj", name: "Sam", email: "sam@example.com", answers: { Experience: "Two years" }, website: "", ...overrides });
  const reviewer = async () => ({ db, user: await makeUser("administrator"), stationId: station.id });

  it("is closed until a position is opened", async () => {
    expect(await submitApplication(db, station.id, apply())).toMatchObject({ ok: false });
  });

  it("accepts an application and drops unconfigured answers", async () => {
    await saveApplicationsConfig(await reviewer(), config);
    expect(await submitApplication(db, station.id, apply({ answers: { Experience: "Two years", Injected: "x" } }))).toMatchObject({ ok: true });
    const { items } = await db.applications.list({ stationId: station.id });
    expect(items[0]?.answers).toEqual({ Experience: "Two years" });
  });

  it("requires required answers, and only open positions", async () => {
    await saveApplicationsConfig(await reviewer(), config);
    expect(await submitApplication(db, station.id, apply({ answers: {} }))).toMatchObject({ ok: false, fields: { "answers.Experience": expect.any(String) } });
    expect(await submitApplication(db, station.id, apply({ position: "developer" }))).toMatchObject({ ok: false });
  });

  it("quietly drops a filled honeypot", async () => {
    await saveApplicationsConfig(await reviewer(), config);
    expect(await submitApplication(db, station.id, apply({ website: "x" }))).toMatchObject({ ok: true });
    expect((await db.applications.list({ stationId: station.id })).total).toBe(0);
  });

  it("limits review to staff with the permission, within the station", async () => {
    const created = await db.applications.create({ stationId: station.id, position: "dj", applicantName: "S", applicantEmail: "s@example.com" });
    const foreign = await db.applications.create({ stationId: otherStation.id, position: "dj", applicantName: "T", applicantEmail: "t@example.com" });
    const editor = { db, user: await makeUser("editor"), stationId: station.id };
    const admin = await reviewer();
    expect(await setApplicationStatus(editor, created.id, "accepted")).toMatchObject({ ok: false });
    expect(await addApplicationNote(editor, created.id, "note")).toMatchObject({ ok: false });
    expect(await setApplicationStatus(admin, foreign.id, "accepted")).toMatchObject({ ok: false });
    expect(await setApplicationStatus(admin, created.id, "accepted")).toMatchObject({ ok: true });
    expect(await addApplicationNote(admin, created.id, "Strong")).toMatchObject({ ok: true });
    expect(await deleteApplication(editor, created.id)).toMatchObject({ ok: false });
  });
});

describe("listener analytics", () => {
  const sample = (minute: number, listeners: number) =>
    ({ id: randomUUID(), stationId: station.id, listeners, createdAt: new Date(Date.UTC(2026, 0, 1, 0, minute)) });

  it("summarizes peak and average", () => {
    const summary = summarizeListeners([sample(0, 10), sample(5, 30), sample(10, 20)]);
    expect(summary).toMatchObject({ peak: 30, average: 20, samples: 3 });
    expect(summary.peakAt?.getUTCMinutes()).toBe(5);
    expect(summarizeListeners([])).toMatchObject({ peak: 0, peakAt: null, samples: 0 });
  });

  it("keeps each bucket peak and leaves gaps empty", () => {
    const from = new Date(Date.UTC(2026, 0, 1, 0, 0));
    const to = new Date(Date.UTC(2026, 0, 1, 0, 30));
    const points = bucketSamples([sample(1, 5), sample(2, 9), sample(25, 3)], from, to, 3);
    expect(points.map((point) => point.listeners)).toEqual([9, null, 3]);
  });
});

describe("presenter dashboard", () => {
  const profile = { name: "Ana", photoUrl: "", bio: "", socialLinks: [], status: "active" } as const;
  const staff = async (role: UserRole) => ({ db, user: await makeUser(role), stationId: station.id });

  async function link(user: User) {
    const result = await savePresenter(await staff("owner"), null, { ...profile, userId: user.id });
    return (result as { id: string }).id;
  }

  async function addShow(presenterId: string, name: string, start: Date, minutes = 60) {
    await db.shows.create({ stationId: station.id, name, slug: randomUUID(), presenterIds: [presenterId], timezone: "UTC", startDate: start.toISOString().slice(0, 10), startTime: start.toISOString().slice(11, 16), durationMinutes: minutes, status: "active" });
  }

  it("links one login to one presenter", async () => {
    const user = await makeUser("presenter");
    const id = await link(user);
    expect((await findLinkedPresenter(db, station.id, user.id))?.id).toBe(id);
    expect(await savePresenter(await staff("owner"), null, { ...profile, name: "Bo", userId: user.id })).toMatchObject({ ok: false, fields: { userId: "Already linked to Ana" } });
    expect(await savePresenter(await staff("owner"), id, { ...profile, userId: user.id })).toMatchObject({ ok: true });
    expect(await savePresenter(await staff("owner"), id, { ...profile, userId: randomUUID() })).toMatchObject({ ok: false, fields: { userId: expect.any(String) } });
  });

  it("shows only their own shows, with what is next and how the last one did", async () => {
    const now = new Date("2030-06-12T10:30:00.000Z");
    const me = await link(await makeUser("presenter"));
    const other = await link(await makeUser("presenter"));
    await addShow(me, "Yesterday", new Date("2030-06-11T09:00:00.000Z"));
    await addShow(me, "Tomorrow", new Date("2030-06-13T09:00:00.000Z"));
    await addShow(other, "Someone else", new Date("2030-06-12T12:00:00.000Z"));
    const data = await loadPresenterDashboard(db, station.id, me, now);
    expect(data.current).toBeNull();
    expect(data.next?.name).toBe("Tomorrow");
    expect(data.upcoming.map((show) => show.name)).toEqual(["Tomorrow"]);
    expect(data.last?.name).toBe("Yesterday");
    expect(data.lastAudience).toBeNull();
  });

  it("reports the audience for their last show", async () => {
    const me = await link(await makeUser("presenter"));
    const started = new Date(Date.now() - 30 * 60_000);
    await addShow(me, "Just now", started);
    await db.listenerSamples.record({ stationId: station.id, listeners: 40 });
    const data = await loadPresenterDashboard(db, station.id, me, new Date(Date.now() + 2 * 3_600_000));
    expect(data.lastAudience).toMatchObject({ peak: 40, average: 40 });
  });

  it("knows when they are on air", async () => {
    const now = new Date("2030-06-12T10:30:00.000Z");
    const me = await link(await makeUser("presenter"));
    await addShow(me, "Right now", new Date("2030-06-12T10:00:00.000Z"));
    expect((await loadPresenterDashboard(db, station.id, me, now)).current?.name).toBe("Right now");
  });

  it("lets a presenter edit their own page, but not their name or status", async () => {
    const user = await makeUser("presenter");
    const id = await link(user);
    expect(await saveOwnProfile({ db, user, stationId: station.id }, { name: "Changed", status: "inactive", bio: "New bio", photoUrl: "", socialLinks: [] })).toMatchObject({ ok: true });
    expect(await db.presenters.findById(id)).toMatchObject({ name: "Ana", status: "active", bio: "New bio" });
  });

  it("is only for people on air, with a profile", async () => {
    expect(await saveOwnProfile(await staff("presenter"), { bio: "", photoUrl: "", socialLinks: [] })).toMatchObject({ ok: false });
    const writer = await makeUser("writer");
    await link(writer);
    expect(await saveOwnProfile({ db, user: writer, stationId: station.id }, { bio: "x", photoUrl: "", socialLinks: [] })).toMatchObject({ ok: false });
  });
});

describe("presenters", () => {
  it("needs the permission", async () => {
    const context = { db, user: await makeUser("editor"), stationId: station.id };
    expect(await savePresenter(context, null, presenter())).toMatchObject({ ok: false });
  });

  it("generates unique slugs", async () => {
    const context = { db, user: await makeUser("administrator"), stationId: station.id };
    await savePresenter(context, null, presenter());
    const second = (await savePresenter(context, null, presenter())) as { id: string };
    expect((await db.presenters.findById(second.id))?.slug).toBe("ana-reyes-2");
  });

  it("will not delete a presenter who still has shows", async () => {
    const context = { db, user: await makeUser("administrator"), stationId: station.id };
    const { id } = (await savePresenter(context, null, presenter())) as { id: string };
    const created = (await saveShow(context, null, show({ presenterIds: [id] }))) as { id: string };
    const blocked = await deletePresenter(context, id);
    expect(blocked).toMatchObject({ ok: false });
    expect((blocked as { message: string }).message).toContain("Morning Run");
    await deleteShow(context, created.id);
    expect(await deletePresenter(context, id)).toMatchObject({ ok: true });
  });
});

describe("shows", () => {
  it("requires a day for weekly shows and a sensible end date", async () => {
    const context = { db, user: await makeUser("owner"), stationId: station.id };
    expect(await saveShow(context, null, show({ recurrence: { frequency: "weekly", daysOfWeek: [], until: null } }))).toMatchObject({
      ok: false,
      fields: { "recurrence.daysOfWeek": expect.any(String) },
    });
    expect(await saveShow(context, null, show({ recurrence: { frequency: "weekly", daysOfWeek: [1], until: "2020-01-01" } }))).toMatchObject({
      ok: false,
      fields: { "recurrence.until": expect.any(String) },
    });
  });

  it("refuses presenters from another station", async () => {
    const context = { db, user: await makeUser("owner"), stationId: station.id };
    const foreign = await db.presenters.create({ stationId: otherStation.id, name: "X", slug: "x" });
    expect(await saveShow(context, null, show({ presenterIds: [foreign.id] }))).toMatchObject({ ok: false });
  });

  it("refuses to edit another station's show", async () => {
    const context = { db, user: await makeUser("owner"), stationId: station.id };
    const foreign = await db.shows.create({ stationId: otherStation.id, name: "T", slug: "t", timezone: "UTC", startDate: "2026-01-01", startTime: "10:00", durationMinutes: 30 });
    expect(await saveShow(context, foreign.id, show())).toMatchObject({ ok: false });
    expect(await deleteShow(context, foreign.id)).toMatchObject({ ok: false });
  });
});

describe("station settings", () => {
  it("is limited to owners and administrators", async () => {
    const input = { name: "New", slug: "new-name", description: "", timezone: "UTC", socialLinks: [] };
    expect(await saveStation({ db, user: await makeUser("editor"), station }, input)).toMatchObject({ ok: false });
    expect(await saveStation({ db, user: await makeUser("owner"), station }, input)).toMatchObject({ ok: true });
  });

  it("reports a taken address and an invalid time zone", async () => {
    const context = { db, user: await makeUser("owner"), station };
    const taken = await db.stations.create({ name: "T", slug: `taken-${randomUUID().slice(0, 6)}` });
    expect(await saveStation(context, { name: "A", slug: taken.slug, description: "", timezone: "UTC", socialLinks: [] })).toMatchObject({ fields: { slug: expect.any(String) } });
    expect(await saveStation(context, { name: "A", slug: "ok", description: "", timezone: "Mars/Base", socialLinks: [] })).toMatchObject({ fields: { timezone: expect.any(String) } });
  });

  it("updates branding without losing other fields", async () => {
    await db.stations.update(station.id, { branding: { ...station.branding, fontFamily: "Serif" } });
    const fresh = (await db.stations.findById(station.id))!;
    await saveBranding({ db, user: await makeUser("owner"), station: fresh }, { logoUrl: "", primaryColor: "#112233", accentColor: "#445566" });
    expect((await db.stations.findById(station.id))?.branding).toMatchObject({ primaryColor: "#112233", fontFamily: "Serif" });
  });
});

describe("setup", () => {
  const env = parseServerEnv({
    DATABASE_URL: "mongodb://localhost/auvyra",
    ENCRYPTION_KEY: "ab".repeat(32),
    SETUP_TOKEN: "t".repeat(32),
    APP_URL: "http://radio.example.com",
  });

  it("compares tokens exactly", () => {
    expect(tokensMatch("abc", "abc")).toBe(true);
    expect(tokensMatch("abc", "abd")).toBe(false);
    expect(tokensMatch("short", "much-longer-value")).toBe(false);
  });

  it("reports readiness without exposing configuration", async () => {
    const report = await runSystemChecks(db, env);
    expect(report.ready).toBe(true);
    expect(JSON.stringify(report)).not.toContain("mongodb://");
    expect(JSON.stringify(report)).not.toContain(env.ENCRYPTION_KEY);
    expect(report.system.find((check) => check.label === "Public address")?.status).toBe("warn");
    expect(await db.settings.get("system", "setup-check")).toBeNull();
  });

  it("fails on an old Node.js", async () => {
    const report = await runSystemChecks(db, env, "20.11.0");
    expect(report.ready).toBe(false);
  });

  it("tracks completion", async () => {
    expect(await isSetupComplete(db)).toBe(false);
    await db.settings.set("global", SETUP_COMPLETE_KEY, true);
    expect(await isSetupComplete(db)).toBe(true);
    await db.settings.delete("global", SETUP_COMPLETE_KEY);
  });
});

describe("weekly schedule layout", () => {
  const zone = "Europe/London";
  const makeShow = (fields: Partial<ShowInput> & { name: string }) => ({
    id: randomUUID(),
    stationId: station.id,
    slug: "s",
    artworkUrl: null,
    description: "",
    presenterIds: [],
    exceptions: [],
    isSpecialEvent: false,
    status: "active" as const,
    createdAt: new Date(),
    updatedAt: new Date(),
    timezone: zone,
    startDate: "2026-03-02",
    startTime: "20:00",
    durationMinutes: 120,
    recurrence: { frequency: "weekly" as const, daysOfWeek: [1], until: null },
    ...fields,
  }) as Parameters<typeof expandShows>[0][number];

  const week = (shows: Parameters<typeof expandShows>[0], date: string) => {
    const monday = weekStart(date, zone);
    return layoutWeek(expandShows(shows, monday.toJSDate(), monday.plus({ days: 7 }).toJSDate()), monday, zone, new Date("2026-03-04T12:00:00Z"));
  };

  it("finds the Monday of any date, or of this week", () => {
    expect(weekStart("2026-03-05", zone).toISODate()).toBe("2026-03-02");
    expect(weekStart("nonsense", zone, new Date("2026-03-05T12:00:00Z")).toISODate()).toBe("2026-03-02");
    expect(weekStart("2026-13-45", zone, new Date("2026-03-05T12:00:00Z")).toISODate()).toBe("2026-03-02");
  });

  it("places a show at its local time and marks today", () => {
    const days = week([makeShow({ name: "Evening" })], "2026-03-02");
    expect(days[0]?.blocks[0]).toMatchObject({ startMinute: 1200, endMinute: 1320 });
    expect(days[2]?.isToday).toBe(true);
    expect(days).toHaveLength(7);
  });

  it("splits an overnight show across midnight", () => {
    const days = week([makeShow({ name: "Late", startTime: "23:00" })], "2026-03-02");
    expect(days[0]?.blocks[0]).toMatchObject({ startMinute: 1380, endMinute: 1440 });
    expect(days[1]?.blocks[0]).toMatchObject({ startMinute: 0, endMinute: 60, continuesFromPreviousDay: true });
  });

  it("shows the tail of a Sunday-night show on the following Monday", () => {
    const shows = [makeShow({ name: "Sunday", startTime: "23:00", recurrence: { frequency: "weekly", daysOfWeek: [7], until: null } })];
    const days = week(shows, "2026-03-09");
    expect(days[0]?.blocks[0]).toMatchObject({ startMinute: 0, endMinute: 60, continuesFromPreviousDay: true });
  });

  it("puts overlapping shows in separate lanes", () => {
    const days = week([makeShow({ name: "A" }), makeShow({ name: "B", startTime: "21:00" }), makeShow({ name: "C", startTime: "23:00", durationMinutes: 30 })], "2026-03-02");
    const blocks = days[0]!.blocks;
    expect(blocks.find((block) => block.name === "A")).toMatchObject({ lane: 0, laneCount: 2 });
    expect(blocks.find((block) => block.name === "B")).toMatchObject({ lane: 1, laneCount: 2 });
    expect(blocks.find((block) => block.name === "C")).toMatchObject({ lane: 0, laneCount: 1 });
  });

  it("keeps wall-clock position across the clock change", () => {
    const days = week([makeShow({ name: "Evening", recurrence: { frequency: "weekly", daysOfWeek: [7], until: null } })], "2026-03-23");
    // Sunday 29 March 2026 is the day British Summer Time begins.
    expect(days[6]?.date).toBe("2026-03-29");
    expect(days[6]?.blocks[0]).toMatchObject({ startMinute: 1200, endMinute: 1320 });
    expect(DateTime.fromISO("2026-03-29T00:00", { zone }).plus({ days: 1 }).diff(DateTime.fromISO("2026-03-29T00:00", { zone }), "hours").hours).toBe(23);
  });
});

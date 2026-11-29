import { randomUUID } from "node:crypto";
import { createDatabase, type DatabaseAdapter, type Station, type User } from "@auvyra/database";
import { MongoMemoryServer } from "mongodb-memory-server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("../db", () => ({ getDb: async () => null }));

const { parseCsv, fromCsv, guessKind, parseDate } = await import("./csv");
const { unserializePhp } = await import("./php");
const { fromWordPressExport, fromWordPressSite, siteBase } = await import("./wordpress");
const { fromLibreTime } = await import("./libretime");
const { applyImport, previewImport } = await import("./apply");
const { parseDays, parseTime, minutesBetween, decodeEntities } = await import("./types");
const { loadDjNames } = await import("../services/live-host");

describe("reading times and days as people write them", () => {
  it.each([
    ["8", "08:00"],
    ["8am", "08:00"],
    ["8:30 pm", "20:30"],
    ["12am", "00:00"],
    ["12 PM", "12:00"],
    ["20.30", "20:30"],
    ["2030", "20:30"],
    ["20:30:00", "20:30"],
    ["24:00", "00:00"],
    ["25:00", null],
    ["noon", null],
  ])("%s is %s", (input, expected) => expect(parseTime(input)).toBe(expected));

  it.each([
    ["Mon, Wed, Fri", [1, 3, 5]],
    ["Monday-Friday", [1, 2, 3, 4, 5]],
    ["weekdays", [1, 2, 3, 4, 5]],
    ["Daily", [1, 2, 3, 4, 5, 6, 7]],
    ["weekends", [6, 7]],
    ["Fri to Mon", [1, 5, 6, 7]],
    ["Saturday and Sunday", [6, 7]],
    ["Someday", []],
  ])("%s", (input, expected) => expect(parseDays(input)).toEqual(expected));

  it("runs past midnight, and dates are read day first", () => {
    expect(minutesBetween("23:00", "01:00")).toBe(120);
    expect(minutesBetween("06:00", "06:00")).toBe(1440);
    expect(parseDate("30/11/2026")?.toISOString().slice(0, 10)).toBe("2026-11-30");
    expect(parseDate("31/02/2026")).toBeNull();
    expect(decodeEntities("Rock &amp; Roll &#8211; Live &#x2019;")).toBe("Rock & Roll – Live ’");
  });
});

describe("spreadsheets", () => {
  it("reads quotes, line breaks and semicolons as Excel writes them", () => {
    expect(parseCsv('\uFEFFname;bio\r\n"Ana; Reyes";"Says ""hi""\nand more"\r\n')).toEqual([
      ["name", "bio"],
      ["Ana; Reyes", 'Says "hi"\nand more'],
    ]);
  });

  it("tells what a sheet holds from its headings", () => {
    expect(guessKind(["Email", "Signed up"])).toBe("subscribers");
    expect(guessKind(["Show", "Days", "Start"])).toBe("shows");
    expect(guessKind(["Title", "Content", "Date"])).toBe("news");
    expect(guessKind(["Name", "Bio"])).toBe("presenters");
  });

  it("gathers a show's rows into its slots, and says which rows it couldn't read", () => {
    const sheet = ["Show,Presenter,Days,Start,End,Length", "Breakfast,Ana Reyes & Mei Lin,Mon-Fri,6am,9am,", "Breakfast,Ana Reyes,Saturday,08:00,,120", "Mystery,,Someday,8,,60", "Late,,Fri,23:00,01:00,"].join("\n");
    const bundle = fromCsv(sheet, "auto", "shows.csv");
    expect(bundle.shows).toHaveLength(2);
    const breakfast = bundle.shows.find((show) => show.name === "Breakfast")!;
    expect(breakfast.presenters).toEqual(["Ana Reyes", "Mei Lin"]);
    expect(breakfast.slots).toHaveLength(6);
    expect(breakfast.slots.at(-1)).toEqual({ day: 6, start: "08:00", minutes: 120 });
    expect(bundle.shows.find((show) => show.name === "Late")!.slots).toEqual([{ day: 5, start: "23:00", minutes: 120 }]);
    expect(bundle.warnings.join(" ")).toContain('Row 4 (Mystery): the days "Someday" couldn\'t be read');
  });

  it("keeps only real email addresses, and turns plain text into paragraphs", () => {
    expect(fromCsv("Email,Joined\nsam@example.com,2025-01-02\nnot an email,\n", "subscribers", "s.csv").subscribers).toEqual([{ email: "sam@example.com", consentedAt: "2025-01-02T00:00:00.000Z" }]);
    expect(fromCsv('Title,Body\nHello,"One\n\nTwo <3"\n', "news", "n.csv").news[0]!.body).toBe("<p>One</p><p>Two &lt;3</p>");
  });
});

describe("WordPress", () => {
  it("reads PHP's serialised settings, and refuses objects and junk", () => {
    expect(unserializePhp('a:2:{i:0;a:2:{s:3:"day";s:6:"Monday";s:4:"name";s:5:"Café";}i:1;b:1;}')).toEqual([{ day: "Monday", name: "Café" }, true]);
    expect(unserializePhp('O:8:"stdClass":0:{}')).toBeNull();
    expect(unserializePhp("not serialised")).toBeNull();
  });

  it("cleans up a site's address", () => {
    expect(siteBase("radio.example.com/wp-admin/")).toBe("https://radio.example.com");
    expect(siteBase("http://example.com/blog/")).toBe("http://example.com/blog");
    expect(siteBase("javascript:alert(1)")).toBeNull();
    expect(siteBase("https://user:secret@radio.example.com")).toBeNull();
  });

  it("reads posts, pages and the Radio Station plugin's schedule through the site's API", async () => {
    const answers: Record<string, unknown> = {
      "https://radio.example.com/wp-json/": { namespaces: ["wp/v2", "radio"] },
      "https://radio.example.com/wp-json/wp/v2/posts?_embed=1&per_page=100&page=1": [
        {
          title: { rendered: "Rock &amp; Roll night" },
          content: { rendered: "<p>Join us</p>" },
          date_gmt: "2026-11-01T18:00:00",
          slug: "rock-roll-night",
          _embedded: { "wp:featuredmedia": [{ source_url: "https://radio.example.com/wp-content/uploads/rock.jpg" }], "wp:term": [[{ taxonomy: "category", slug: "events", name: "Events" }]] },
        },
      ],
      "https://radio.example.com/wp-json/wp/v2/pages?_embed=1&per_page=100&page=1": [{ title: { rendered: "About" }, content: { rendered: "<p>Us</p>" }, slug: "about" }],
      "https://radio.example.com/wp-json/radio/schedule/": {
        timezone: "Europe/London",
        schedule: {
          Monday: [{ day: "Monday", start: "6:00 am", end: "9:00 am", show: { name: "Breakfast", hosts: [{ name: "Ana Reyes", url: "" }] } }],
          Tuesday: [
            { day: "Tuesday", start: "6:00 am", end: "9:00 am", show: { name: "Breakfast", hosts: [{ name: "Ana Reyes" }] } },
            { day: "Tuesday", start: "10:00 am", end: "11:00 am", override: 1, show: { name: "Special" } },
          ],
        },
      },
    };
    const fetchJson = async (url: string) => (url in answers ? { status: 200, json: answers[url] } : { status: 404, json: null });
    const bundle = await fromWordPressSite("https://radio.example.com", fetchJson);
    expect(bundle.news).toEqual([
      { title: "Rock & Roll night", body: "<p>Join us</p>", publishedAt: new Date("2026-11-01T18:00:00Z"), imageUrl: "https://radio.example.com/wp-content/uploads/rock.jpg", category: "Events", slug: "rock-roll-night" },
    ]);
    expect(bundle.pages.map((page) => page.title)).toEqual(["About"]);
    expect(bundle.shows).toEqual([{ name: "Breakfast", description: "", artworkUrl: null, presenters: ["Ana Reyes"], slots: [{ day: 1, start: "06:00", minutes: 180 }, { day: 2, start: "06:00", minutes: 180 }], timezone: "Europe/London" }]);
    expect(bundle.presenters.map((presenter) => presenter.name)).toEqual(["Ana Reyes"]);
  });

  it("says when a site has no WordPress API", async () => {
    await expect(fromWordPressSite("https://example.com", async () => ({ status: 200, json: null }))).rejects.toThrow("export file");
  });

  it("reads an export file, with show times from the plugin's settings", () => {
    const sched = 'a:1:{i:0;a:7:{s:3:"day";s:9:"Wednesday";s:10:"start_hour";s:2:"10";s:9:"start_min";s:2:"00";s:14:"start_meridian";s:2:"pm";s:8:"end_hour";s:2:"12";s:7:"end_min";s:2:"00";s:12:"end_meridian";s:2:"am";}}';
    const xml = `<?xml version="1.0"?><rss version="2.0" xmlns:wp="http://wordpress.org/export/1.2/"><channel><link>https://old.example.com</link>
<wp:author><wp:author_id>3</wp:author_id><wp:author_display_name><![CDATA[Mei Lin]]></wp:author_display_name></wp:author>
<item><title>Night Owls</title><content:encoded><![CDATA[<p>Late music.</p>]]></content:encoded><wp:post_id>10</wp:post_id><wp:status><![CDATA[publish]]></wp:status><wp:post_type><![CDATA[show]]></wp:post_type>
<wp:postmeta><wp:meta_key><![CDATA[show_sched]]></wp:meta_key><wp:meta_value><![CDATA[${sched}]]></wp:meta_value></wp:postmeta>
<wp:postmeta><wp:meta_key><![CDATA[show_user_list]]></wp:meta_key><wp:meta_value><![CDATA[a:1:{i:0;s:1:"3";}]]></wp:meta_value></wp:postmeta>
<wp:postmeta><wp:meta_key><![CDATA[_thumbnail_id]]></wp:meta_key><wp:meta_value><![CDATA[11]]></wp:meta_value></wp:postmeta></item>
<item><title>owl.jpg</title><wp:post_id>11</wp:post_id><wp:status><![CDATA[inherit]]></wp:status><wp:post_type><![CDATA[attachment]]></wp:post_type><wp:attachment_url><![CDATA[https://old.example.com/owl.jpg]]></wp:attachment_url></item>
<item><title>Hello &amp; welcome</title><content:encoded><![CDATA[<p>Hi]]]]><![CDATA[></p>]]></content:encoded><wp:post_id>12</wp:post_id><wp:post_date_gmt><![CDATA[2026-10-01 09:00:00]]></wp:post_date_gmt><wp:post_name><![CDATA[hello]]></wp:post_name><wp:status><![CDATA[publish]]></wp:status><wp:post_type><![CDATA[post]]></wp:post_type><category domain="category" nicename="news"><![CDATA[News]]></category></item>
<item><title>Draft</title><wp:status><![CDATA[draft]]></wp:status><wp:post_type><![CDATA[post]]></wp:post_type></item>
</channel></rss><!-- wordpress.org/export -->`;
    const bundle = fromWordPressExport(xml, "export.xml");
    expect(bundle.shows).toEqual([{ name: "Night Owls", description: "Late music.", artworkUrl: "https://old.example.com/owl.jpg", presenters: ["Mei Lin"], slots: [{ day: 3, start: "22:00", minutes: 120 }], timezone: null }]);
    expect(bundle.news).toEqual([{ title: "Hello & welcome", body: "<p>Hi]]></p>", publishedAt: new Date("2026-10-01T09:00:00Z"), imageUrl: null, category: "News", slug: "hello" }]);
    expect(bundle.presenters.map((presenter) => presenter.name)).toEqual(["Mei Lin"]);
    expect(fromWordPressExport("<html></html>", "x.xml").warnings[0]).toContain("doesn't look like a WordPress export");
  });
});

describe("LibreTime", () => {
  it("makes weekly shows of slots in both weeks, and one-offs of the rest", async () => {
    const week = {
      monday: [{ name: "Breakfast", starts: "2026-11-23 06:00:00", ends: "2026-11-23 09:00:00", description: "Wake up" }],
      tuesday: [{ name: "Gig Night", starts: "2026-11-24 20:00:00", ends: "2026-11-24 23:00:00" }],
      nextmonday: [{ name: "Breakfast", starts: "2026-11-30 06:00:00", ends: "2026-11-30 09:00:00" }],
      AIRTIME_API_VERSION: "1.1",
    };
    const fetchJson = async (url: string) =>
      url.endsWith("/api/week-info") ? { status: 200, json: week } : url.endsWith("/api/station-metadata") ? { status: 200, json: { timezone: "Europe/London" } } : { status: 404, json: null };
    const bundle = await fromLibreTime("https://libretime.example.com", fetchJson);
    expect(bundle.shows).toEqual([
      { name: "Breakfast", description: "Wake up", artworkUrl: null, presenters: [], slots: [{ day: 1, start: "06:00", minutes: 180 }], timezone: "Europe/London" },
      { name: "Gig Night", description: "", artworkUrl: null, presenters: [], slots: [{ day: 2, start: "20:00", minutes: 180, once: "2026-11-24" }], timezone: "Europe/London" },
    ]);
    expect(bundle.warnings.join(" ")).toContain("one-off");
  });
});

describe("saving an import", () => {
  let server: MongoMemoryServer;
  let db: DatabaseAdapter;
  let station: Station;
  let user: User;

  beforeAll(async () => {
    server = await MongoMemoryServer.create();
    db = await createDatabase({ provider: "mongodb", url: server.getUri("auvyra-import") });
    await db.connect();
    await db.initialize();
  });
  afterAll(async () => {
    await db.disconnect();
    await server.stop();
  });
  beforeEach(async () => {
    station = await db.stations.create({ name: "Test", slug: randomUUID(), timezone: "Europe/London" });
    user = await db.users.create({ email: `${randomUUID()}@example.com`, name: "Owner", passwordHash: "x", role: "owner" });
  });

  const bundle = () => ({
    source: "a test",
    presenters: [{ name: "Ana Reyes", bio: "Hi", photoUrl: "https://old.example.com/ana.jpg", djNames: ["djana"] }],
    shows: [
      { name: "Breakfast", description: "", artworkUrl: null, presenters: ["Ana Reyes", "Nobody Known"], slots: [{ day: 1, start: "06:00", minutes: 180 }, { day: 2, start: "06:00", minutes: 180 }, { day: 6, start: "08:00", minutes: 120 }], timezone: null },
      { name: "No Time", description: "", artworkUrl: null, presenters: [], slots: [], timezone: "Mars/Olympus" },
    ],
    news: [{ title: "Hello", body: '<p>Hi</p><script>bad()</script><img src="https://old.example.com/a.jpg">[gallery ids="1"]', publishedAt: new Date("2026-01-01T00:00:00Z"), imageUrl: null, category: "News", slug: "hello" }],
    pages: [],
    subscribers: [{ email: "sam@example.com", consentedAt: null }],
    warnings: [],
  });
  const everything = { kinds: ["presenters", "shows", "news", "pages", "subscribers"] as ("presenters" | "shows" | "news" | "pages" | "subscribers")[], copyImages: true, subscribersConsented: true };
  // Copies the story's picture, and fails on Ana's, which then keeps loading from the old site.
  const copyImage = async (url: string) => (url === "https://old.example.com/a.jpg" ? "https://new.example.com/media/1" : null);

  it("creates what's new, links shows to presenters, and copies pictures", async () => {
    const result = await applyImport({ db, user, station }, bundle(), everything, copyImage);
    expect(result.created).toEqual({ presenters: 1, shows: 2, news: 1, pages: 0, subscribers: 1 });
    expect(result.imagesCopied).toBe(1);
    expect(result.warnings.join(" ")).toContain("1 picture couldn't be copied");
    expect(result.warnings.join(" ")).toContain("Nobody Known");
    expect(result.warnings.join(" ")).toContain("Mars/Olympus");

    const { items: shows } = await db.shows.list({ stationId: station.id });
    const breakfasts = shows.filter((show) => show.name === "Breakfast").sort((a, b) => a.startTime.localeCompare(b.startTime));
    expect(breakfasts.map((show) => [show.startTime, show.durationMinutes, show.recurrence.daysOfWeek, show.status])).toEqual([
      ["06:00", 180, [1, 2], "active"],
      ["08:00", 120, [6], "active"],
    ]);
    const { items: presenters } = await db.presenters.list({ stationId: station.id });
    expect(breakfasts[0]!.presenterIds).toEqual([presenters[0]!.id]);
    expect(shows.find((show) => show.name === "No Time")?.status).toBe("draft");
    expect(await loadDjNames(db, station.id)).toEqual({ [presenters[0]!.id]: ["djana"] });

    const story = await db.news.findBySlug(station.id, "hello");
    expect(story?.body).toBe('<p>Hi</p><img src="https://new.example.com/media/1" />');
    expect(story?.status).toBe("published");
    expect((await db.records.findByUniqueKey(station.id, "subscriber", "sam@example.com"))?.status).toBe("subscribed");
  });

  it("skips what's already there, so running it twice adds nothing", async () => {
    await applyImport({ db, user, station }, bundle(), everything, copyImage);
    const preview = await previewImport({ db, user, station }, bundle());
    expect(preview.kinds.map((entry) => [entry.kind, entry.found, entry.existing])).toEqual([
      ["presenters", 1, 1],
      ["shows", 2, 2],
      ["news", 1, 1],
      ["subscribers", 1, 1],
    ]);
    const again = await applyImport({ db, user, station }, bundle(), everything, copyImage);
    expect(again.created).toEqual({ presenters: 0, shows: 0, news: 0, pages: 0, subscribers: 0 });
    expect(again.skipped).toEqual({ presenters: 1, shows: 2, news: 1, pages: 0, subscribers: 1 });
  });

  it("never imports subscribers without the station confirming they agreed", async () => {
    const result = await applyImport({ db, user, station }, bundle(), { ...everything, subscribersConsented: false }, copyImage);
    expect(result.created.subscribers).toBe(0);
    expect(await db.records.findByUniqueKey(station.id, "subscriber", "sam@example.com")).toBeNull();
  });
});

describe("a WordPress site that keeps its posts to itself", () => {
  it("says so, and still brings what it can", async () => {
    const fetchJson = async (url: string) =>
      url.endsWith("/wp-json/")
        ? { status: 200, json: { namespaces: ["wp/v2"] } }
        : url.includes("/posts?")
          ? { status: 401, json: { code: "rest_forbidden" } }
          : url.includes("/pages?")
            ? { status: 200, json: url.includes("page=1") ? [{ title: { rendered: "About" }, content: { rendered: "<p>Us</p>" }, slug: "about" }] : [] }
            : { status: 404, json: null };
    const bundle = await fromWordPressSite("https://radio.example.com", fetchJson);
    expect(bundle.news).toEqual([]);
    expect(bundle.pages.map((page) => page.title)).toEqual(["About"]);
    expect(bundle.warnings.join(" ")).toContain("wouldn't list its posts (The site answered 401)");
  });
});

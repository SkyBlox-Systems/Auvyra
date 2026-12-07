import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { parseServerEnv } from "@auvyra/config";
import { createDatabase, type DatabaseAdapter } from "@auvyra/database";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { verifyPassword } from "../auth/password";
import { pauseEmailQueue } from "../services/email";
import { loadDiscordActivity } from "../services/discord-activity";
import { isSetupComplete } from "../setup";
import { buildStationExport, parseStationFile } from "../services/transfer";
import { DEMO_LOGIN, isChristmasDay, nextReset, withoutOutsideLinks } from "./mode";
import { seedDemo } from "./seed";

describe("demo mode", () => {
  it("resets at the top of the next hour", () => {
    expect(nextReset(new Date("2026-11-13T10:24:31Z")).toISOString()).toBe("2026-11-13T11:00:00.000Z");
    expect(nextReset(new Date("2026-11-13T23:59:59Z")).toISOString()).toBe("2026-11-14T00:00:00.000Z");
  });

  it("only runs on SQLite, because every reset starts a fresh database file", () => {
    const env = { DATABASE_URL: "x", ENCRYPTION_KEY: "ab".repeat(32), SETUP_TOKEN: "a-setup-token-of-a-sensible-length", AUVYRA_MODE: "demo" };
    expect(() => parseServerEnv({ ...env, DATABASE_PROVIDER: "mongodb" })).toThrow(/AUVYRA_MODE: demo needs DATABASE_PROVIDER=sqlite/);
    expect(parseServerEnv({ ...env, DATABASE_PROVIDER: "sqlite" }).AUVYRA_MODE).toBe("demo");
    expect(parseServerEnv({ ...env, AUVYRA_MODE: undefined, DATABASE_PROVIDER: "mongodb" }).AUVYRA_MODE).toBe("normal");
  });

  it("keeps what visitors publish on the demo: no outside links or pictures, and no custom CSS", () => {
    const site = "https://demo.auvyra.org";
    const cleaned = withoutOutsideLinks(
      {
        customCss: "body { display: none }",
        footerLinks: [{ label: "Home", href: "/" }, { label: "Win a prize", href: "https://phishing.example.com" }],
        logoUrl: "https://elsewhere.example.com/image.png",
        photoUrl: `${site}/demo-art/ana.svg`,
        body: '<p>Read <a href="https://spam.example.com/x">this</a> and <a href="/schedule">our schedule</a>.</p>',
        nested: { ticketUrl: "//evil.example.com" },
        when: new Date("2026-11-13T00:00:00Z"),
      },
      site,
    );
    expect(cleaned).toEqual({
      customCss: "",
      footerLinks: [{ label: "Home", href: "/" }, { label: "Win a prize", href: "" }],
      logoUrl: "",
      photoUrl: `${site}/demo-art/ana.svg`,
      body: '<p>Read this and <a href="/schedule">our schedule</a>.</p>',
      nested: { ticketUrl: "" },
      when: new Date("2026-11-13T00:00:00Z"),
    });
  });
});

describe("the demo station", () => {
  let directory: string;
  let db: DatabaseAdapter;

  beforeAll(async () => {
    directory = mkdtempSync(path.join(tmpdir(), "auvyra-demo-"));
    vi.stubEnv("DATABASE_PROVIDER", "sqlite");
    vi.stubEnv("DATABASE_URL", `file:${path.join(directory, "demo.sqlite")}`);
    vi.stubEnv("ENCRYPTION_KEY", "ab".repeat(32));
    vi.stubEnv("SETUP_TOKEN", "a-setup-token-of-a-sensible-length");
    vi.stubEnv("APP_URL", "https://demo.auvyra.org");
    pauseEmailQueue(true);
    db = await createDatabase({ provider: "sqlite", url: `file:${path.join(directory, "demo.sqlite")}` });
    await db.connect();
    await db.initialize();
  });

  afterAll(async () => {
    vi.unstubAllEnvs();
    pauseEmailQueue(false);
    await db.disconnect();
    rmSync(directory, { recursive: true, force: true });
  });

  it("sets itself up with sample content and the shared login", async () => {
    await seedDemo(db, {
      appUrl: "https://demo.auvyra.org",
      azuracastUrl: "",
      azuracastStation: "",
      discord: { applicationId: "123456789012345678", clientSecret: "the-demo-secret" },
      now: new Date("2026-11-13T10:00:00Z"),
    });
    expect(await isSetupComplete(db)).toBe(true);
    // Visitors can't change integrations, so the demo's Discord Activity comes from the server's settings.
    expect(await loadDiscordActivity(db)).toEqual({ enabled: true, applicationId: "123456789012345678", hasSecret: true });

    const owner = await db.users.findByEmail(DEMO_LOGIN.email);
    expect(owner?.role).toBe("owner");
    expect(await verifyPassword(owner!.passwordHash, DEMO_LOGIN.password)).toBe(true);

    const { items: stations } = await db.stations.list({ perPage: 5 });
    expect(stations.map((station) => station.name)).toEqual(["Night Harbor FM"]);
    const stationId = stations[0]!.id;
    expect((await db.presenters.list({ stationId }, { perPage: 10 })).total).toBe(3);
    expect((await db.shows.listActive(stationId)).length).toBe(4);
    expect((await db.news.listPublished(stationId, { perPage: 10 })).items.map((item) => item.title)).toContain("New transmitter on the north pier");
    expect((await db.records.list({ stationId, kind: "poll", status: "open" }, { perPage: 5 })).total).toBe(1);
    const presenter = (await db.presenters.list({ stationId }, { perPage: 1 })).items[0];
    expect(presenter?.photoUrl).toMatch(/^https:\/\/demo\.auvyra\.org\/demo-art\/\w+\.svg$/);
  });

  it("makes the real owner an account, and starts from what they saved instead of the sample content", async () => {
    const { items: before } = await db.stations.list({ perPage: 1 });
    const saved = await buildStationExport(db, before[0]!, "website", "https://demo.auvyra.org");
    // A changed starting point: renamed, with one story of its own.
    saved.station.name = "Owner's Radio";
    saved.tables.news = (saved.tables.news ?? []).slice(0, 1);

    // A fresh database, as at each reset.
    await db.disconnect();
    rmSync(path.join(directory, "demo.sqlite"), { force: true });
    db = await createDatabase({ provider: "sqlite", url: `file:${path.join(directory, "demo.sqlite")}` });
    await db.connect();
    await db.initialize();

    await seedDemo(db, {
      appUrl: "https://demo.auvyra.org",
      azuracastUrl: "",
      azuracastStation: "",
      owner: { email: "richard@example.com", password: "a-long-owner-password" },
      // Read back as a reset reads it.
      startingPoint: parseStationFile(JSON.stringify(saved), "https://demo.auvyra.org"),
      now: new Date("2026-12-07T10:00:00Z"),
    });
    const realOwner = await db.users.findByEmail("richard@example.com");
    expect(realOwner?.role).toBe("owner");
    expect(await verifyPassword(realOwner!.passwordHash, "a-long-owner-password")).toBe(true);
    expect(await db.users.findByEmail(DEMO_LOGIN.email)).not.toBeNull();
    const { items: stations } = await db.stations.list({ perPage: 5 });
    expect(stations.map((station) => station.name)).toEqual(["Owner's Radio"]);
    expect((await db.news.listPublished(stations[0]!.id, { perPage: 10 })).total).toBe(1);
    expect(await isSetupComplete(db)).toBe(true);
  });

  it("knows Christmas Day in the UK", () => {
    expect(isChristmasDay(new Date("2026-12-24T23:59:00Z"))).toBe(false);
    expect(isChristmasDay(new Date("2026-12-25T00:00:00Z"))).toBe(true);
    expect(isChristmasDay(new Date("2026-12-25T23:59:00Z"))).toBe(true);
    expect(isChristmasDay(new Date("2026-12-26T00:00:00Z"))).toBe(false);
  });
});

describe("the demo's link filter", () => {
  const site = "https://demo.auvyra.org";
  const clean = (body: string) => withoutOutsideLinks({ body }, site).body;

  it("empties Embed blocks, whose code would run on the public page, wherever they are", () => {
    const blocks = [
      { type: "embed", heading: "Listen", html: '<script>document.body.textContent="x"</script><iframe src="https://elsewhere.example"></iframe>', height: 300 },
      { type: "richtext", html: "<p>Hello</p>" },
    ];
    const cleaned = withoutOutsideLinks({ pages: { home: { blocks } } }, site).pages.home.blocks;
    expect(cleaned[0]).toEqual({ type: "embed", heading: "Listen", html: "", height: 300 });
    expect(cleaned[1]).toEqual({ type: "richtext", html: "<p>Hello</p>" });
  });

  it("catches links and pictures however they are written", () => {
    expect(clean("<a href=https://spam.example.com>win</a>")).toBe("win");
    expect(clean("<A HREF='https://spam.example.com'>win</A>")).toBe("win");
    expect(clean('<a title="x" href="//spam.example.com">win</a>')).toBe("win");
    expect(clean('<a href=" https://spam.example.com">win</a>')).toBe("win");
    expect(clean('<p>Look <img src="https://spam.example.com/a.png" alt="x"> here</p>')).toBe("<p>Look  here</p>");
    expect(clean('<img src="/media/abc" alt="ours" />')).toContain('src="/media/abc"');
  });

  it("isn't slowed by a long run of unclosed links", () => {
    const started = performance.now();
    clean('<a href="https://x.example">'.repeat(40_000));
    expect(performance.now() - started).toBeLessThan(3000);
  });
});

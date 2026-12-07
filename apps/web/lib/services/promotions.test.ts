import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createDatabase, type DatabaseAdapter, type Station, type User } from "@auvyra/database";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { loadPromotions, ownAddress, promotionsProof, savePromotions, socialAddress } = await import("./promotions");

let directory: string;
let db: DatabaseAdapter;
let station: Station;
let owner: User;

beforeAll(async () => {
  directory = mkdtempSync(path.join(tmpdir(), "auvyra-promotions-"));
  vi.stubEnv("DATABASE_PROVIDER", "sqlite");
  vi.stubEnv("DATABASE_URL", `file:${path.join(directory, "test.sqlite")}`);
  vi.stubEnv("ENCRYPTION_KEY", "cd".repeat(32));
  vi.stubEnv("SETUP_TOKEN", "a-setup-token-of-a-sensible-length");
  vi.stubEnv("APP_URL", "https://radio.example.com");
  db = await createDatabase({ provider: "sqlite", url: `file:${path.join(directory, "test.sqlite")}` });
  await db.connect();
  await db.initialize();
  station = await db.stations.create({ name: "Test FM", slug: "test-fm" });
  owner = await db.users.create({ email: "owner@example.com", name: "Olu", passwordHash: "x", role: "owner" });
});

afterAll(async () => {
  vi.unstubAllEnvs();
  await db.disconnect();
  rmSync(directory, { recursive: true, force: true });
});

const week = { startsAt: "2030-06-01T18:00:00.000Z", endsAt: "2030-06-08T18:00:00.000Z" };

describe("promotions on auvyra.org", () => {
  it("only lets pictures and links point at the station's own https site", () => {
    expect(ownAddress("/media/poster.png", "https://radio.example.com")).toBe("https://radio.example.com/media/poster.png");
    expect(ownAddress("https://radio.example.com/events/party", "https://radio.example.com")).toBe("https://radio.example.com/events/party");
    expect(ownAddress("https://elsewhere.example/scam", "https://radio.example.com")).toBeNull();
    expect(ownAddress("javascript:alert(1)", "https://radio.example.com")).toBeNull();
    expect(ownAddress("", "https://radio.example.com")).toBe("");
  });

  it("only lets social links point at the station's page on the network chosen", () => {
    expect(socialAddress("instagram", "https://www.instagram.com/nightharbor")).toBe("https://www.instagram.com/nightharbor");
    expect(socialAddress("discord", "https://discord.gg/abc123")).toBe("https://discord.gg/abc123");
    expect(socialAddress("instagram", "https://instagram.com.evil.example/nightharbor")).toBeNull();
    expect(socialAddress("instagram", "https://phishing.example/instagram.com")).toBeNull();
    expect(socialAddress("x", "http://x.com/nightharbor")).toBeNull();
    expect(socialAddress("youtube", "https://youtube.com/")).toBeNull();
  });

  it("sends a full listing, with pictures from the station's own site and its social pages", async () => {
    const sent: { listing: Record<string, unknown>; posts: Record<string, unknown>[] }[] = [];
    const fetcher = async (_url: string, init?: RequestInit) => {
      sent.push(JSON.parse(String(init?.body)));
      return Response.json({ ok: true });
    };
    const context = { db, user: owner, stationId: station.id };
    const listing = {
      enabled: true,
      summary: "Radio for the small hours.",
      description: "Late-night radio.\n\nAmbient, electronica and long conversations.",
      genres: ["Chill", "Chill", "Ambient"],
      location: "Bristol, UK",
      language: "English",
      bannerUrl: "/media/banner",
      gallery: ["/media/one", ""],
      listenUrl: "/listen",
      socials: [{ network: "instagram", url: "https://instagram.com/nightharbor" }, { network: "x", url: "" }],
    };
    const post = { kind: "offer", title: "Half-price merch", text: "All weekend.", code: "HARBOR50", happensAt: "2030-06-02T18:00:00Z", location: "Pier", gallery: ["/media/two"], buttonLabel: "Shop now", ...week };
    expect(await savePromotions(context, { listing, posts: [post] }, fetcher, new Date("2030-05-01T00:00:00Z"))).toMatchObject({ ok: true });
    expect(sent[0]?.listing).toMatchObject({
      genres: ["Chill", "Ambient"],
      bannerUrl: "https://radio.example.com/media/banner",
      gallery: ["https://radio.example.com/media/one"],
      listenUrl: "https://radio.example.com/listen",
      socials: [{ network: "instagram", url: "https://instagram.com/nightharbor" }],
    });
    // An offer keeps its code, and drops what only an event has.
    expect(sent[0]?.posts[0]).toMatchObject({ kind: "offer", code: "HARBOR50", happensAt: "", location: "", gallery: ["https://radio.example.com/media/two"], buttonLabel: "Shop now" });
    expect((await loadPromotions(db, station.id)).listing).toMatchObject({ summary: "Radio for the small hours.", location: "Bristol, UK" });

    const elsewhere = async (change: Record<string, unknown>) => savePromotions(context, { listing: { ...listing, ...change }, posts: [] }, fetcher);
    expect(await elsewhere({ bannerUrl: "https://elsewhere.example/banner.png" })).toMatchObject({ ok: false, fields: { "listing.bannerUrl": expect.any(String) } });
    expect(await elsewhere({ gallery: ["https://elsewhere.example/x.png"] })).toMatchObject({ ok: false, fields: { "listing.gallery.0": expect.any(String) } });
    expect(await elsewhere({ socials: [{ network: "instagram", url: "https://phishing.example/login" }] })).toMatchObject({ ok: false, fields: { "listing.socials.0": expect.any(String) } });
  });

  it("reads a listing saved before 1.3.0, with its one genre", async () => {
    await db.settings.set(station.id, "promotions", { listing: { enabled: true, description: "Old words.", genre: "Jazz" }, posts: [] });
    expect((await loadPromotions(db, station.id)).listing).toMatchObject({ enabled: true, description: "Old words.", genres: ["Jazz"], gallery: [], socials: [] });
  });

  it("sends them with a secret only this station knows, whose fingerprint it shows auvyra.org", async () => {
    const sent: { url: string; body: { site: string; secret: string; listing: unknown; posts: { link: string }[] } }[] = [];
    const fetcher = async (url: string, init?: RequestInit) => {
      sent.push({ url, body: JSON.parse(String(init?.body)) });
      return Response.json({ ok: true });
    };
    const context = { db, user: owner, stationId: station.id };
    const result = await savePromotions(
      context,
      { listing: { enabled: true, description: "Late-night radio.", genre: "Chill" }, posts: [{ title: "Summer party", text: "Live from the pier.", link: "/events/party", ...week }] },
      fetcher,
      new Date("2030-05-01T00:00:00Z"),
    );
    expect(result).toMatchObject({ ok: true });
    expect(sent[0]?.url).toBe("https://auvyra.org/api/promotions");
    expect(sent[0]?.body).toMatchObject({ site: "https://radio.example.com", listing: { enabled: true, genres: ["Chill"] } });
    expect(sent[0]?.body.posts[0]?.link).toBe("https://radio.example.com/events/party");
    // The station shows only the secret's fingerprint, and keeps the same secret from then on.
    expect(await promotionsProof(db, station.id)).toBe(createHash("sha256").update(sent[0]!.body.secret).digest("hex"));
    await savePromotions(context, { listing: { enabled: false, description: "", genre: "" }, posts: [] }, fetcher);
    expect(sent[1]?.body.secret).toBe(sent[0]?.body.secret);
    expect((await db.settings.get(station.id, "promotions"))?.value).not.toHaveProperty("secret", sent[0]!.body.secret);
  });

  it("refuses posts that are too long, end before they start, or link elsewhere, and only owners can change them", async () => {
    const context = { db, user: owner, stationId: station.id };
    const nothing = async () => Response.json({ ok: true });
    expect(await savePromotions(context, { listing: { enabled: false }, posts: [{ title: "Too long", startsAt: "2030-06-01T00:00:00Z", endsAt: "2030-08-01T00:00:00Z" }] }, nothing)).toMatchObject({ ok: false });
    expect(await savePromotions(context, { listing: { enabled: false }, posts: [{ title: "Backwards", startsAt: "2030-06-08T00:00:00Z", endsAt: "2030-06-01T00:00:00Z" }] }, nothing)).toMatchObject({ ok: false });
    expect(await savePromotions(context, { listing: { enabled: false }, posts: [{ title: "Elsewhere", link: "https://elsewhere.example", ...week }] }, nothing)).toMatchObject({ ok: false, fields: { "posts.0.link": expect.any(String) } });
    const editor = await db.users.create({ email: "editor@example.com", name: "Ed", passwordHash: "x", role: "editor" });
    expect(await savePromotions({ ...context, user: editor }, { listing: { enabled: true }, posts: [] }, nothing)).toMatchObject({ ok: false });
  });

  it("keeps them, and says so, when auvyra.org can't be reached", async () => {
    const context = { db, user: owner, stationId: station.id };
    const offline = async () => {
      throw new Error("offline");
    };
    const result = await savePromotions(context, { listing: { enabled: true, description: "Still here.", genre: "" }, posts: [] }, offline);
    expect(result).toMatchObject({ ok: false, message: expect.stringContaining("Couldn't reach auvyra.org") });
    expect(await loadPromotions(db, station.id)).toMatchObject({ listing: { description: "Still here." }, problem: expect.stringContaining("Couldn't reach") });
  });
});

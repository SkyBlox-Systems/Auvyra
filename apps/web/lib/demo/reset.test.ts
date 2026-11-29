import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

describe("resetting the demo", () => {
  const directory = mkdtempSync(path.join(tmpdir(), "auvyra-demo-reset-"));
  const uploads = path.join(directory, "uploads");

  beforeAll(() => {
    vi.stubEnv("DATABASE_PROVIDER", "sqlite");
    vi.stubEnv("DATABASE_URL", `file:${path.join(directory, "demo.sqlite")}`);
    vi.stubEnv("ENCRYPTION_KEY", "cd".repeat(32));
    vi.stubEnv("SETUP_TOKEN", "a-setup-token-of-a-sensible-length");
    vi.stubEnv("APP_URL", "https://demo.auvyra.org");
    vi.stubEnv("AUVYRA_MODE", "demo");
    vi.stubEnv("UPLOADS_DIR", uploads);
  });

  afterAll(async () => {
    const { closeDb } = await import("../db");
    await closeDb();
    vi.unstubAllEnvs();
    rmSync(directory, { recursive: true, force: true });
  });

  it("puts everything back to the sample station, uploads included, while requests wait", async () => {
    const { getDb } = await import("../db");
    const { resetDemo } = await import("./reset");
    const { pauseEmailQueue } = await import("../services/email");
    pauseEmailQueue(true);

    await resetDemo();
    let db = await getDb();
    const stationId = (await db.stations.list({ perPage: 1 })).items[0]!.id;
    expect((await db.news.listPublished(stationId, { perPage: 20 })).total).toBe(3);

    // A visitor posts, renames the station and uploads a picture.
    await db.news.create({ stationId, title: "Visitor post", slug: "visitor-post", status: "published", publishedAt: new Date() });
    await db.stations.update(stationId, { name: "Renamed by a visitor" });
    mkdirSync(uploads, { recursive: true });
    writeFileSync(path.join(uploads, "visitor.png"), "not really a picture");

    const resetting = resetDemo();
    // A request during the reset waits for the fresh station rather than seeing half of one.
    const during = getDb().then(async (database) => (await database.stations.list({ perPage: 1 })).items[0]?.name);
    await resetting;
    expect(await during).toBe("Night Harbor FM");

    db = await getDb();
    const fresh = (await db.stations.list({ perPage: 5 })).items;
    expect(fresh.map((station) => station.name)).toEqual(["Night Harbor FM"]);
    expect((await db.news.listPublished(fresh[0]!.id, { perPage: 20 })).items.map((item) => item.title)).not.toContain("Visitor post");
    expect(existsSync(path.join(uploads, "visitor.png"))).toBe(false);
    pauseEmailQueue(false);
  });
});

import { randomUUID } from "node:crypto";
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { CreateBucketCommand, ListObjectsV2Command, S3Client } from "@aws-sdk/client-s3";
import { createDatabase, type DatabaseAdapter, type Station, type User, type UserRole } from "@auvyra/database";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// Needs an S3-compatible server, such as SeaweedFS or MinIO:
//   TEST_S3_ENDPOINT=http://127.0.0.1:9100 TEST_S3_KEY=… TEST_S3_SECRET=… pnpm test
const ENDPOINT = process.env.TEST_S3_ENDPOINT;
const KEY = process.env.TEST_S3_KEY ?? "";
const SECRET = process.env.TEST_S3_SECRET ?? "";

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 7, 7, 7]);

describe.skipIf(!ENDPOINT)("S3-compatible storage", () => {
  let directory: string;
  let db: DatabaseAdapter;
  let station: Station;
  let owner: User;
  const bucket = `auvyra-test-${randomUUID().slice(0, 8)}`;
  const raw = () => new S3Client({ endpoint: ENDPOINT, region: "us-east-1", forcePathStyle: true, credentials: { accessKeyId: KEY, secretAccessKey: SECRET } });
  const keysIn = async (prefix: string) => ((await raw().send(new ListObjectsV2Command({ Bucket: bucket, Prefix: prefix }))).Contents ?? []).map((item) => item.Key);
  const makeUser = (role: UserRole) => db.users.create({ email: `${randomUUID()}@example.com`, name: role, passwordHash: "x", role });
  const settings = (patch: Record<string, unknown> = {}) => ({ endpoint: ENDPOINT, region: "us-east-1", bucket, prefix: "station-one", accessKeyId: KEY, secret: SECRET, pathStyle: true, media: true, backups: true, ...patch });

  let storage: typeof import("./storage");
  let media: typeof import("./media");
  let backups: typeof import("./backups");

  beforeAll(async () => {
    vi.stubEnv("DATABASE_PROVIDER", "mongodb");
    vi.stubEnv("DATABASE_URL", "mongodb://127.0.0.1:27017/unused");
    vi.stubEnv("ENCRYPTION_KEY", "56".repeat(32));
    vi.stubEnv("SETUP_TOKEN", "a-setup-token-of-a-sensible-length");
    vi.stubEnv("APP_URL", "http://localhost:3000");
    // The test server runs on this computer, which the guard only allows when told to.
    vi.stubEnv("AZURACAST_ALLOW_PRIVATE_NETWORKS", "true");
    directory = await mkdtemp(path.join(tmpdir(), "auvyra-s3-"));
    process.env.UPLOADS_DIR = path.join(directory, "uploads");
    process.env.BACKUPS_DIR = path.join(directory, "backups");
    storage = await import("./storage");
    media = await import("./media");
    backups = await import("./backups");
    db = await createDatabase({ provider: "sqlite", url: `file:${path.join(directory, "test.sqlite")}` });
    await db.connect();
    await db.initialize();
    station = await db.stations.create({ name: "S3 Test", slug: randomUUID() });
    owner = await makeUser("owner");
    await raw().send(new CreateBucketCommand({ Bucket: bucket }));
  });

  afterAll(async () => {
    await db?.disconnect?.();
    delete process.env.UPLOADS_DIR;
    delete process.env.BACKUPS_DIR;
    vi.unstubAllEnvs();
    await rm(directory, { recursive: true, force: true });
  });

  const context = () => ({ db, user: owner, stationId: station.id });

  it("tests the keys by writing, reading back and deleting a file, and refuses ones that don't work", async () => {
    expect(await storage.testStorage(context(), settings())).toMatchObject({ ok: true });
    expect(await keysIn("station-one/")).toEqual([]);
    expect(await storage.testStorage(context(), settings({ secret: "not-the-secret" }))).toMatchObject({ ok: false, message: expect.stringContaining("refused the keys") });
    expect(await storage.testStorage(context(), settings({ bucket: "no-such-bucket-here" }))).toMatchObject({ ok: false });
    // Not saved while it doesn't work.
    expect(await storage.saveStorage(context(), settings({ secret: "not-the-secret" }))).toMatchObject({ ok: false, message: expect.stringContaining("Not saved") });
    expect((await storage.loadStorageView(db, station.id)).bucket).toBe("");
  });

  it("is only for owners, and never connects to cloud metadata", async () => {
    const editor = await makeUser("editor");
    expect(await storage.saveStorage({ db, user: editor, stationId: station.id }, settings())).toMatchObject({ ok: false });
    expect(await storage.testStorage(context(), settings({ endpoint: "http://169.254.169.254" }))).toMatchObject({ ok: false, message: expect.stringContaining("isn't allowed") });
  });

  it("keeps the secret encrypted, and never hands it back", async () => {
    expect(await storage.saveStorage(context(), settings())).toMatchObject({ ok: true });
    const saved = JSON.stringify((await db.settings.get(station.id, "storage.s3"))?.value);
    expect(saved).not.toContain(SECRET);
    const view = await storage.loadStorageView(db, station.id);
    expect(view).toMatchObject({ bucket, hasSecret: true, media: true, backups: true });
    expect(JSON.stringify(view)).not.toContain(SECRET);
    // Saving again with the secret left empty keeps it.
    expect(await storage.saveStorage(context(), settings({ secret: "" }))).toMatchObject({ ok: true });
  });

  it("stores new pictures in the bucket, serves them from it, and deletes them there", async () => {
    const result = await media.uploadMedia(context(), { name: "logo.png", bytes: PNG });
    const asset = await db.mediaAssets.findById((result as { id: string }).id);
    expect(await keysIn("station-one/media/")).toEqual([`station-one/media/${asset!.storedName}`]);
    expect(await readdir(process.env.UPLOADS_DIR!).catch(() => [])).toEqual([]);
    expect(await media.readMedia(asset!, db)).toEqual(Buffer.from(PNG));
    expect(await media.deleteMedia(context(), asset!.id)).toMatchObject({ ok: true });
    expect(await keysIn("station-one/media/")).toEqual([]);
  });

  it("moves pictures from before into the bucket, freeing the server, and they keep working", async () => {
    const storedName = `${randomUUID()}.png`;
    await writeFile(path.join(process.env.UPLOADS_DIR!, storedName), PNG).catch(async () => {
      const { mkdir } = await import("node:fs/promises");
      await mkdir(process.env.UPLOADS_DIR!, { recursive: true });
      await writeFile(path.join(process.env.UPLOADS_DIR!, storedName), PNG);
    });
    const asset = await db.mediaAssets.create({ stationId: station.id, uploadedBy: owner.id, fileName: "old.png", storedName, mimeType: "image/png", sizeBytes: PNG.byteLength });
    expect(await media.moveUploadsToBucket(context())).toMatchObject({ ok: true, message: "Moved 1 picture into the bucket." });
    expect(await readdir(process.env.UPLOADS_DIR!)).toEqual([]);
    expect(await media.readMedia(asset, db)).toEqual(Buffer.from(PNG));
    expect(await media.moveUploadsToBucket(context())).toMatchObject({ ok: true, message: expect.stringContaining("Nothing to move") });
  });

  it("copies each backup to the bucket, and keeps only as many there as on the server", async () => {
    const day = (n: number) => new Date(Date.UTC(2026, 11, n, 3, 0, 0));
    for (const n of [1, 2, 3]) {
      const made = await backups.makeBackup(db, station, "http://localhost:3000", 2, day(n));
      expect(made.offsite).toEqual({ ok: true });
    }
    const there = await keysIn("station-one/backups/");
    expect(there).toHaveLength(2);
    expect(there.every((key) => key?.includes("-20261202-") || key?.includes("-20261203-"))).toBe(true);
    expect((await backups.loadBackupState(db, station.id)).offsiteError).toBe("");
  });

  it("reports a backup copy that fails, without spoiling the backup", async () => {
    await db.settings.set(station.id, "storage.s3", { ...((await db.settings.get(station.id, "storage.s3"))?.value as object), endpoint: "http://127.0.0.1:9" });
    const made = await backups.makeBackup(db, station, "http://localhost:3000", 2, new Date(Date.UTC(2026, 11, 4, 3)));
    expect(made.offsite).toMatchObject({ ok: false });
    expect((await backups.listBackups(station.id)).map((file) => file.name)).toContain(made.name);
    expect((await backups.loadBackupState(db, station.id)).offsiteError).not.toBe("");
  });

  it("forgets the keys on request, leaving the bucket as it is", async () => {
    expect(await storage.forgetStorage(context())).toMatchObject({ ok: true });
    expect((await storage.loadStorageView(db, station.id)).hasSecret).toBe(false);
    expect((await keysIn("station-one/media/")).length).toBe(1);
  });
});

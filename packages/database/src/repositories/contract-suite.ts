import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { ConflictError, isConflictError, NotFoundError } from "../errors";
import type { DatabaseAdapter } from "../interfaces/adapter";

export interface ContractHarness {
  /** Returns a connected, initialized adapter. */
  setup(): Promise<DatabaseAdapter>;
  /** Removes all data, leaving indexes in place. */
  reset(): Promise<void>;
  teardown(): Promise<void>;
  /** An adapter pointing at an unreachable server. */
  unreachable(): Promise<DatabaseAdapter>;
  /** A credential the unreachable adapter was configured with. */
  unreachableSecret: string;
}

const hash = (seed: string) => seed.repeat(64).slice(0, 64);

/** Every adapter must pass this suite before it is advertised as supported. */
export function describeDatabaseContract(name: string, harness: ContractHarness) {
  describe(`database contract: ${name}`, () => {
    let db: DatabaseAdapter;
    let stationId: string;

    beforeAll(async () => {
      db = await harness.setup();
    });

    beforeEach(async () => {
      await harness.reset();
      stationId = (await db.stations.create({ name: "Test FM", slug: "test-fm" })).id;
    });

    afterAll(async () => {
      await harness.teardown();
    });

    const user = (email = "dj@example.com") => ({ email, name: "DJ", passwordHash: "hash" });

    describe("connection", () => {
      it("reports health", async () => {
        const health = await db.ping();
        expect(health.ok).toBe(true);
        expect(health.latencyMs).toBeGreaterThanOrEqual(0);
      });

      it("fails with a clear error that hides credentials", async () => {
        const broken = await harness.unreachable();
        const error = await broken.connect().then(() => null, (reason: Error) => reason);
        expect(error?.name).toBe("DatabaseConnectionError");
        expect(error?.message).not.toContain(harness.unreachableSecret);
        expect(JSON.stringify(error, Object.getOwnPropertyNames(error))).not.toContain(harness.unreachableSecret);
      }, 15_000);

      it("initializes repeatedly without reapplying migrations", async () => {
        expect((await db.initialize()).applied).toEqual([]);
      });
    });

    describe("users", () => {
      it("creates, reads, updates and deletes", async () => {
        const created = await db.users.create(user());
        expect(created.id).toMatch(/^[0-9a-f-]{36}$/);
        expect(created.role).toBe("viewer");
        expect(created.createdAt).toBeInstanceOf(Date);

        const updated = await db.users.update(created.id, { role: "editor" });
        expect(updated.role).toBe("editor");
        expect(updated.updatedAt.getTime()).toBeGreaterThanOrEqual(created.updatedAt.getTime());

        expect(await db.users.findById(created.id)).toEqual(updated);
        expect(await db.users.delete(created.id)).toBe(true);
        expect(await db.users.delete(created.id)).toBe(false);
        expect(await db.users.findById(created.id)).toBeNull();
      });

      it("treats email as case-insensitive and unique", async () => {
        await db.users.create(user("Mixed@Example.com"));
        expect((await db.users.findByEmail("MIXED@example.COM"))?.email).toBe("mixed@example.com");
        const duplicate = await db.users.create(user("mixed@example.com")).catch((error: unknown) => error);
        expect(duplicate).toBeInstanceOf(ConflictError);
        expect(isConflictError(duplicate)).toBe(true);
        expect(isConflictError(new Error("other"))).toBe(false);
      });

      it("raises NotFoundError when updating a missing record", async () => {
        await expect(db.users.update(randomUUID(), { name: "Nobody" })).rejects.toBeInstanceOf(NotFoundError);
      });

      it("treats a malformed ID as not found rather than an error", async () => {
        await expect(db.users.update("not-a-uuid", { name: "x" })).rejects.toBeInstanceOf(NotFoundError);
        await expect(db.news.update("not-a-uuid", { title: "x" })).rejects.toBeInstanceOf(NotFoundError);
        await expect(db.integrations.markChecked("not-a-uuid", "connected")).rejects.toBeInstanceOf(NotFoundError);
        expect(await db.users.delete("not-a-uuid")).toBe(false);
        expect(await db.news.findById("not-a-uuid")).toBeNull();
      });

      it("rejects invalid data and query operators", async () => {
        await expect(db.users.create({ ...user(), email: "not-an-email" })).rejects.toThrow();
        await expect(db.users.findByEmail({ $ne: "" } as unknown as string)).rejects.toThrow();
        await expect(db.users.update(randomUUID(), { role: "root" as "owner" })).rejects.toThrow();
        expect(await db.users.findById("not-a-uuid")).toBeNull();
      });

      it("lets exactly one concurrent request claim the first owner", async () => {
        const results = await Promise.allSettled(
          Array.from({ length: 5 }, (_, index) => db.users.createFirstOwner(user(`owner${index}@example.com`))),
        );
        expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
        expect(await db.users.countByRole("owner")).toBe(1);
        expect(await db.users.count()).toBe(1);
        await expect(db.users.createFirstOwner(user("late@example.com"))).rejects.toBeInstanceOf(ConflictError);
      });
    });

    describe("sessions", () => {
      const future = () => new Date(Date.now() + 60_000);

      it("persists sessions by token hash and revokes them", async () => {
        const { id: userId } = await db.users.create(user());
        const session = await db.sessions.create({ tokenHash: hash("a"), userId, expiresAt: future() });
        expect((await db.sessions.findByTokenHash(hash("a")))?.id).toBe(session.id);

        const expiresAt = new Date(Date.now() + 120_000);
        await db.sessions.touch(session.id, new Date(), expiresAt);
        expect((await db.sessions.findByTokenHash(hash("a")))?.expiresAt.getTime()).toBe(expiresAt.getTime());

        await db.sessions.create({ tokenHash: hash("b"), userId, expiresAt: future() });
        expect(await db.sessions.deleteByUser(userId)).toBe(2);
        expect(await db.sessions.findByTokenHash(hash("a"))).toBeNull();
      });

      it("lists one user's sessions, most recently used first", async () => {
        const { id: userId } = await db.users.create(user());
        const { id: otherId } = await db.users.create(user("other@example.com"));
        const older = await db.sessions.create({ tokenHash: hash("7"), userId, userAgent: "Firefox", expiresAt: future() });
        const newer = await db.sessions.create({ tokenHash: hash("8"), userId, expiresAt: future() });
        await db.sessions.create({ tokenHash: hash("9"), userId: otherId, expiresAt: future() });
        await db.sessions.touch(older.id, new Date(Date.now() - 60_000), future());
        await db.sessions.touch(newer.id, new Date(), future());

        const listed = await db.sessions.listByUser(userId);
        expect(listed.map((session) => session.id)).toEqual([newer.id, older.id]);
        expect(listed[1]).toMatchObject({ userId, userAgent: "Firefox" });
        expect(await db.sessions.listByUser(randomUUID())).toEqual([]);
      });

      it("can revoke every session but one", async () => {
        const { id: userId } = await db.users.create(user());
        const keep = await db.sessions.create({ tokenHash: hash("d"), userId, expiresAt: future() });
        await db.sessions.create({ tokenHash: hash("e"), userId, expiresAt: future() });
        await db.sessions.create({ tokenHash: hash("f"), userId, expiresAt: future() });
        expect(await db.sessions.deleteAllExcept(keep.id)).toBe(2);
        expect(await db.sessions.findByTokenHash(hash("d"))).not.toBeNull();
      });

      it("enforces unique tokens and clears expired sessions", async () => {
        const { id: userId } = await db.users.create(user());
        await db.sessions.create({ tokenHash: hash("c"), userId, expiresAt: new Date(Date.now() - 1000) });
        await expect(
          db.sessions.create({ tokenHash: hash("c"), userId, expiresAt: future() }),
        ).rejects.toBeInstanceOf(ConflictError);
        expect(await db.sessions.deleteExpired()).toBe(1);
      });
    });

    describe("stations", () => {
      it("enforces unique slugs and applies branding defaults", async () => {
        const station = await db.stations.findBySlug("test-fm");
        expect(station?.branding.primaryColor).toBe("#8B5CF6");
        await expect(db.stations.create({ name: "Copy", slug: "test-fm" })).rejects.toBeInstanceOf(ConflictError);
      });
    });

    describe.each(["news", "articles", "pages"] as const)("%s", (kind) => {
      const repository = () => db[kind] as unknown as DatabaseAdapter["news"];

      it("keeps slugs unique per station, not globally", async () => {
        const other = await db.stations.create({ name: "Other", slug: "other" });
        await repository().create({ stationId, title: "One", slug: "one" });
        await repository().create({ stationId: other.id, title: "One", slug: "one" });
        await expect(repository().create({ stationId, title: "Two", slug: "one" })).rejects.toBeInstanceOf(ConflictError);
      });

      it("stamps publishedAt on first publication only", async () => {
        const draft = await repository().create({ stationId, title: "Draft", slug: "draft" });
        expect(draft.publishedAt).toBeNull();
        const published = await repository().update(draft.id, { status: "published" });
        expect(published.publishedAt).toBeInstanceOf(Date);
        await repository().update(draft.id, { status: "draft" });
        const republished = await repository().update(draft.id, { status: "published" });
        expect(republished.publishedAt).toEqual(published.publishedAt);
      });

      it("filters and paginates", async () => {
        for (let index = 0; index < 5; index += 1) {
          await repository().create({
            stationId,
            title: `Post ${index}`,
            slug: `post-${index}`,
            status: index < 3 ? "published" : "draft",
          });
        }
        const first = await repository().list({ stationId }, { page: 1, perPage: 2 });
        const third = await repository().list({ stationId }, { page: 3, perPage: 2 });
        expect(first).toMatchObject({ total: 5, totalPages: 3, page: 1, perPage: 2 });
        expect(first.items).toHaveLength(2);
        expect(third.items).toHaveLength(1);
        const seen = [first, await repository().list({ stationId }, { page: 2, perPage: 2 }), third]
          .flatMap((page) => page.items.map((item) => item.id));
        expect(new Set(seen).size).toBe(5);
        expect(await repository().count({ stationId, status: "published" })).toBe(3);
        await expect(repository().list({ stationId }, { perPage: 1000 })).rejects.toThrow();
      });

      it("lists newest publications first, with unpublished drafts last", async () => {
        await repository().create({ stationId, title: "Draft", slug: "draft" });
        await repository().create({ stationId, title: "Old", slug: "old", status: "published", publishedAt: new Date("2026-01-01T00:00:00Z") });
        await repository().create({ stationId, title: "New", slug: "new", status: "published", publishedAt: new Date("2026-02-01T00:00:00Z") });
        const { items } = await repository().list({ stationId });
        expect(items.map((item) => item.slug)).toEqual(["new", "old", "draft"]);
      });

      it("finds one author's items", async () => {
        const [mine, yours] = [randomUUID(), randomUUID()];
        await db.news.create({ stationId, title: "Mine", slug: "mine", authorId: mine });
        await db.news.create({ stationId, title: "Yours", slug: "yours", authorId: yours });
        const { items } = await db.news.list({ stationId, authorId: mine });
        expect(items.map((item) => item.title)).toEqual(["Mine"]);
      });

      it("searches titles as plain text, case-insensitively", async () => {
        await repository().create({ stationId, title: "Summer Sessions (Live)", slug: "summer" });
        await repository().create({ stationId, title: "100% Vinyl", slug: "vinyl" });
        await repository().create({ stationId, title: "Winter", slug: "winter" });
        const titles = async (search: string) =>
          (await repository().list({ stationId, search })).items.map((item) => item.slug);
        expect(await titles("SESSIONS")).toEqual(["summer"]);
        expect(await titles("(live)")).toEqual(["summer"]);
        expect(await titles("100%")).toEqual(["vinyl"]);
        expect(await titles("%")).toEqual(["vinyl"]);
        expect(await titles(".*")).toEqual([]);
        expect(await titles("_")).toEqual([]);
      });

      it("hides items scheduled for the future from public listings", async () => {
        const now = new Date();
        await repository().create({ stationId, title: "Live", slug: "live", status: "published", publishedAt: new Date(now.getTime() - 1000) });
        await repository().create({ stationId, title: "Later", slug: "later", status: "published", publishedAt: new Date(now.getTime() + 60_000) });
        const visible = await repository().listPublished(stationId, {}, now);
        expect(visible.items.map((item) => item.slug)).toEqual(["live"]);
      });
    });

    describe("articles", () => {
      it("filters by tag", async () => {
        await db.articles.create({ stationId, title: "Tagged", slug: "tagged", tags: ["interview"] });
        await db.articles.create({ stationId, title: "Plain", slug: "plain" });
        const result = await db.articles.list({ stationId, tag: "interview" });
        expect(result.items.map((item) => item.slug)).toEqual(["tagged"]);
      });
    });

    describe("presenters and shows", () => {
      it("stores a recurring show with exceptions intact", async () => {
        const presenter = await db.presenters.create({ stationId, name: "Ana", slug: "ana" });
        expect((await db.presenters.findByIds([presenter.id]))[0]?.name).toBe("Ana");
        expect(await db.presenters.findByIds([])).toEqual([]);
        const show = await db.shows.create({
          stationId,
          name: "Morning Run",
          slug: "morning-run",
          presenterIds: [presenter.id],
          timezone: "Europe/London",
          startDate: "2026-01-05",
          startTime: "07:00",
          durationMinutes: 120,
          recurrence: { frequency: "weekly", daysOfWeek: [1, 3], until: null },
          exceptions: [{ date: "2026-01-07", type: "cancelled" }],
          status: "active",
        });
        expect(await db.shows.findById(show.id)).toEqual(show);
        expect(await db.shows.listActive(stationId)).toHaveLength(1);
        expect((await db.shows.list({ stationId, presenterId: presenter.id })).total).toBe(1);
      });

      it("rejects an invalid time zone", async () => {
        await expect(
          db.shows.create({
            stationId,
            name: "Bad",
            slug: "bad",
            timezone: "Mars/Olympus",
            startDate: "2026-01-05",
            startTime: "07:00",
            durationMinutes: 60,
          }),
        ).rejects.toThrow();
      });
    });

    describe("applications", () => {
      it("tracks status and internal notes", async () => {
        const application = await db.applications.create({
          stationId,
          position: "dj",
          applicantName: "Sam",
          applicantEmail: "sam@example.com",
          answers: { experience: "Two years" },
        });
        expect(application.status).toBe("new");
        const { id: authorId } = await db.users.create(user());
        const noted = await db.applications.addNote(application.id, { authorId, body: "Strong demo" });
        expect(noted.notes).toHaveLength(1);
        expect(noted.notes[0]?.createdAt).toBeInstanceOf(Date);
        expect((await db.applications.findById(application.id))?.notes[0]?.createdAt).toBeInstanceOf(Date);
        await db.applications.update(application.id, { status: "accepted" });
        expect((await db.applications.list({ stationId, status: "accepted" })).total).toBe(1);
      });
    });

    describe("contact submissions", () => {
      const message = (overrides = {}) => ({
        stationId,
        name: "Sam",
        email: "sam@example.com",
        message: "Hello there",
        ...overrides,
      });

      it("stores messages as new and tracks their status", async () => {
        const created = await db.contactSubmissions.create(message({ subject: "Hi" }));
        expect(created).toMatchObject({ status: "new", subject: "Hi" });
        await db.contactSubmissions.update(created.id, { status: "read" });
        expect(await db.contactSubmissions.count({ stationId, status: "new" })).toBe(0);
        expect((await db.contactSubmissions.list({ stationId, status: "read" })).total).toBe(1);
        expect(await db.contactSubmissions.delete(created.id)).toBe(true);
      });

      it("lists newest first, per station", async () => {
        const other = await db.stations.create({ name: "Other", slug: "other-station" });
        await db.contactSubmissions.create(message({ name: "First" }));
        await new Promise((resolve) => setTimeout(resolve, 5));
        await db.contactSubmissions.create(message({ name: "Second" }));
        await db.contactSubmissions.create(message({ stationId: other.id, name: "Elsewhere" }));
        const { items } = await db.contactSubmissions.list({ stationId });
        expect(items.map((item) => item.name)).toEqual(["Second", "First"]);
      });

      it("rejects invalid input", async () => {
        await expect(db.contactSubmissions.create(message({ email: "nope" }))).rejects.toThrow();
        await expect(db.contactSubmissions.create(message({ message: "   " }))).rejects.toThrow();
      });
    });

    describe("station records", () => {
      const record = (kind: "poll" | "poll_vote", extra = {}) => ({ stationId, kind, status: "open", ...extra });

      it("stores, finds, updates and deletes", async () => {
        const created = await db.records.create(record("poll", { data: { question: "Best song?" }, value: "best-song" }));
        expect(await db.records.findById(created.id)).toMatchObject({ kind: "poll", value: "best-song", parentId: null, data: { question: "Best song?" } });
        expect(await db.records.update(created.id, { status: "closed", data: { question: "Changed?" } })).toMatchObject({ status: "closed", data: { question: "Changed?" } });
        expect(await db.records.delete(created.id)).toBe(true);
        expect(await db.records.findById(created.id)).toBeNull();
      });

      it("has room for the longest key the site can make", async () => {
        const longest = `${"0".repeat(36)}:${"a".repeat(242)}@example.com`;
        await db.records.create(record("poll_vote", { uniqueKey: longest }));
        expect(await db.records.findByUniqueKey(stationId, "poll_vote", longest)).not.toBeNull();
      });

      it("refuses a second record with the same key, but only within its kind", async () => {
        const vote = await db.records.create(record("poll_vote", { uniqueKey: "voter-1" }));
        expect((await db.records.findByUniqueKey(stationId, "poll_vote", "voter-1"))?.id).toBe(vote.id);
        expect(await db.records.findByUniqueKey(stationId, "poll", "voter-1")).toBeNull();
        await expect(db.records.create(record("poll_vote", { uniqueKey: "voter-1" }))).rejects.toSatisfy(isConflictError);
        await db.records.create(record("poll", { uniqueKey: "voter-1" }));
        await db.records.create(record("poll_vote"));
        await db.records.create(record("poll_vote"));
      });

      it("filters, counts by value, and clears a parent's records", async () => {
        const poll = await db.records.create(record("poll"));
        const other = await db.records.create(record("poll"));
        for (const value of ["a", "a", "b"]) await db.records.create(record("poll_vote", { parentId: poll.id, value }));
        await db.records.create(record("poll_vote", { parentId: other.id, value: "a" }));

        const counts = await db.records.countByValue({ stationId, kind: "poll_vote", parentId: poll.id });
        expect(counts.toSorted((x, y) => x.value.localeCompare(y.value))).toEqual([{ value: "a", count: 2 }, { value: "b", count: 1 }]);
        expect(await db.records.count({ stationId, kind: "poll_vote", parentId: poll.id, value: "a" })).toBe(2);
        expect((await db.records.list({ stationId, kind: "poll", status: "open" })).total).toBe(2);
        expect(await db.records.deleteByParent(stationId, poll.id)).toBe(3);
        expect(await db.records.count({ stationId, kind: "poll_vote" })).toBe(1);
      });
    });

    describe("song log", () => {
      const play = (minute: number, title: string, artist = "Band", extra = {}) => ({
        stationId,
        trackKey: `${artist}:${title}`.toLowerCase().slice(0, 64),
        title,
        artist,
        art: null,
        isRequest: false,
        playedAt: new Date(Date.UTC(2026, 0, 1, 12, minute)),
        ...extra,
      });

      it("logs a play once, newest first", async () => {
        expect(await db.trackPlays.record(play(1, "First"))).toBe(true);
        expect(await db.trackPlays.record(play(1, "First"))).toBe(false);
        await db.trackPlays.record(play(2, "Second"));
        expect((await db.trackPlays.list({ stationId })).items.map((item) => item.title)).toEqual(["Second", "First"]);
      });

      it("searches titles and artists as plain text, within a time range", async () => {
        await db.trackPlays.record(play(1, "Night (Remix)", "Halcyon"));
        await db.trackPlays.record(play(2, "Morning", "Night Owls"));
        await db.trackPlays.record(play(3, "100% Noon", "Sun"));
        const titles = async (search: string) => (await db.trackPlays.list({ stationId, search })).items.map((item) => item.title).toSorted();
        expect(await titles("night")).toEqual(["Morning", "Night (Remix)"]);
        expect(await titles("(remix)")).toEqual(["Night (Remix)"]);
        expect(await titles("%")).toEqual(["100% Noon"]);
        const range = await db.trackPlays.list({ stationId, from: new Date(Date.UTC(2026, 0, 1, 12, 2)), to: new Date(Date.UTC(2026, 0, 1, 12, 2)) });
        expect(range.items.map((item) => item.title)).toEqual(["Morning"]);
      });

      it("ranks the most played tracks and artists, and prunes", async () => {
        await db.trackPlays.record(play(1, "Hit", "Star"));
        await db.trackPlays.record(play(2, "Hit", "Star"));
        await db.trackPlays.record(play(3, "Other", "Star"));
        await db.trackPlays.record(play(4, "Single", "Newcomer"));
        await db.trackPlays.record(play(5, "Mystery", ""));
        expect((await db.trackPlays.topTracks({ stationId }, 1))[0]).toMatchObject({ title: "Hit", artist: "Star", plays: 2 });
        expect(await db.trackPlays.topArtists({ stationId }, 5)).toEqual([{ artist: "Star", plays: 3 }, { artist: "Newcomer", plays: 1 }]);
        expect(await db.trackPlays.deleteOlderThan(new Date(Date.UTC(2026, 0, 1, 12, 3)))).toBe(2);
      });
    });

    describe("listener samples", () => {
      it("returns a time range, oldest first, per station", async () => {
        const other = await db.stations.create({ name: "Other", slug: "sample-other" });
        const before = new Date(Date.now() - 1000);
        await db.listenerSamples.record({ stationId, listeners: 5 });
        await new Promise((resolve) => setTimeout(resolve, 5));
        await db.listenerSamples.record({ stationId, listeners: 9 });
        await db.listenerSamples.record({ stationId: other.id, listeners: 100 });
        const after = new Date(Date.now() + 1000);
        const samples = await db.listenerSamples.list({ stationId, from: before, to: after });
        expect(samples.map((sample) => sample.listeners)).toEqual([5, 9]);
        expect(await db.listenerSamples.list({ stationId, from: after, to: after })).toEqual([]);
      });

      it("counts each voter once per track, and ranks by likes", async () => {
        const other = await db.stations.create({ name: "Other", slug: "like-other" });
        const like = (trackKey: string, voter: string) => ({ stationId, trackKey, voter: voter.repeat(64), title: `Song ${trackKey}`, artist: "Band", art: null });
        expect(await db.trackLikes.like(like("a", "1"))).toBe(true);
        expect(await db.trackLikes.like(like("a", "1"))).toBe(false);
        await db.trackLikes.like(like("a", "2"));
        await db.trackLikes.like(like("b", "1"));
        await db.trackLikes.like({ ...like("c", "1"), stationId: other.id });
        expect(await db.trackLikes.count(stationId, "a")).toBe(2);
        expect(await db.trackLikes.hasLiked(stationId, "a", "2".repeat(64))).toBe(true);
        expect(await db.trackLikes.hasLiked(stationId, "b", "2".repeat(64))).toBe(false);
        expect(await db.trackLikes.top(stationId, 10)).toEqual([
          { trackKey: "a", title: "Song a", artist: "Band", art: null, likes: 2 },
          { trackKey: "b", title: "Song b", artist: "Band", art: null, likes: 1 },
        ]);
      });

      it("prunes old samples and rejects negative counts", async () => {
        await db.listenerSamples.record({ stationId, listeners: 1 });
        expect(await db.listenerSamples.deleteOlderThan(new Date(Date.now() + 1000))).toBe(1);
        await expect(db.listenerSamples.record({ stationId, listeners: -1 })).rejects.toThrow();
      });
    });

    describe("media assets", () => {
      const asset = (overrides = {}) => ({
        stationId,
        fileName: "../../etc/passwd.png",
        storedName: `${randomUUID()}.png`,
        mimeType: "image/png" as const,
        sizeBytes: 1200,
        ...overrides,
      });

      it("stores, lists, totals and deletes", async () => {
        const created = await db.mediaAssets.create(asset());
        await db.mediaAssets.create(asset({ sizeBytes: 800 }));
        expect(await db.mediaAssets.findById(created.id)).toEqual(created);
        expect((await db.mediaAssets.list(stationId)).total).toBe(2);
        expect(await db.mediaAssets.totalBytes(stationId)).toBe(2000);
        expect(await db.mediaAssets.delete(created.id)).toBe(true);
        expect(await db.mediaAssets.totalBytes(randomUUID())).toBe(0);
      });

      it("refuses unsafe stored names and types", async () => {
        await expect(db.mediaAssets.create(asset({ storedName: "../../evil.png" }))).rejects.toThrow();
        await expect(db.mediaAssets.create(asset({ mimeType: "image/svg+xml" }))).rejects.toThrow();
      });
    });

    describe("moving a station", () => {
      const everything = async (from: DatabaseAdapter, station: string) => {
        const tables = ["news", "articles", "pages", "presenters", "shows", "applications", "contactSubmissions", "records", "trackPlays", "trackLikes", "listenerSamples", "mediaAssets"] as const;
        return Object.fromEntries(await Promise.all(tables.map(async (table) => [table, (await from.transfer.read(table, station, 1)).rows] as const)));
      };

      const seed = async () => {
        const { id: authorId } = await db.users.create(user());
        const presenter = await db.presenters.create({ stationId, name: "Ana", slug: "ana", socialLinks: [{ platform: "X", url: "https://x.example/ana" }] });
        await db.news.create({ stationId, authorId, title: "Hello", slug: "hello", status: "published", publishedAt: new Date("2026-02-01T10:00:00.123Z"), category: "Station" });
        await db.articles.create({ stationId, title: "Long read", slug: "long-read", tags: ["one", "two"], seo: { title: "SEO", description: null } });
        await db.pages.create({ stationId, title: "About", slug: "about", showInNavigation: true });
        await db.shows.create({ stationId, name: "Morning", slug: "morning", presenterIds: [presenter.id], timezone: "UTC", startDate: "2026-01-05", startTime: "07:00", durationMinutes: 60, recurrence: { frequency: "weekly", daysOfWeek: [1], until: null } });
        const application = await db.applications.create({ stationId, position: "dj", applicantName: "Sam", applicantEmail: "sam@example.com", answers: { why: "Fun" } });
        await db.applications.addNote(application.id, { authorId, body: "Good" });
        await db.contactSubmissions.create({ stationId, name: "Sam", email: "sam@example.com", message: "Hi" });
        const poll = await db.records.create({ stationId, kind: "poll", status: "open", data: { question: "Why?" } });
        await db.records.create({ stationId, kind: "poll_vote", status: "counted", parentId: poll.id, uniqueKey: "one", value: "a" });
        await db.trackPlays.record({ stationId, trackKey: "a", title: "Song", artist: "Band", art: null, isRequest: true, playedAt: new Date("2026-02-01T10:00:00Z") });
        await db.trackLikes.like({ stationId, trackKey: "a", voter: "1".repeat(64), title: "Song", artist: "Band", art: null });
        await db.listenerSamples.record({ stationId, listeners: 7 });
        await db.mediaAssets.create({ stationId, fileName: "a.png", storedName: `${randomUUID()}.png`, mimeType: "image/png", sizeBytes: 10 });
      };

      it("reads a station out and writes it back exactly, ids and dates intact", async () => {
        await seed();
        const before = await everything(db, stationId);
        expect(Object.values(before).every((rows) => rows.length > 0)).toBe(true);

        await harness.reset();
        stationId = (await db.stations.create({ name: "Test FM", slug: "test-fm" })).id;
        for (const [table, rows] of Object.entries(before)) {
          const moved = rows.map((row) => ({ ...row, stationId }));
          expect(await db.transfer.write(table as "news", moved)).toBe(moved.length);
        }
        const after = await everything(db, stationId);
        for (const [table, rows] of Object.entries(before)) {
          expect(after[table]).toEqual(rows.map((row) => ({ ...row, stationId })));
        }
        expect((await db.applications.list({ stationId })).items[0]?.notes[0]?.createdAt).toBeInstanceOf(Date);
      });

      it("skips rows that are already there, by id or by unique key", async () => {
        await db.news.create({ stationId, title: "Existing", slug: "taken" });
        const [existing] = (await db.transfer.read("news", stationId, 1)).rows;
        expect(await db.transfer.write("news", [existing!])).toBe(0);
        const clash = { ...existing!, id: randomUUID(), title: "Copy" };
        const fresh = { ...existing!, id: randomUUID(), title: "New", slug: "new" };
        expect(await db.transfer.write("news", [clash, fresh])).toBe(1);
        expect((await db.news.list({ stationId })).items.map((item) => item.title).toSorted()).toEqual(["Existing", "New"]);
      });

      it("reads large tables a page at a time, and refuses malformed rows", async () => {
        const rows = Array.from({ length: 501 }, (_, index) => ({ id: randomUUID(), stationId, listeners: index, createdAt: new Date(Date.UTC(2026, 0, 1, 0, index)) }));
        expect(await db.transfer.write("listenerSamples", rows)).toBe(501);
        const first = await db.transfer.read("listenerSamples", stationId, 1);
        const second = await db.transfer.read("listenerSamples", stationId, 2);
        expect([first.rows.length, first.hasMore, second.rows.length, second.hasMore]).toEqual([500, true, 1, false]);
        await expect(db.transfer.write("news", [{ id: "not-a-uuid" }])).rejects.toThrow();
      });
    });

    describe("settings", () => {
      it("upserts by scope and key", async () => {
        await db.settings.set("global", "theme", { accent: "#000000" });
        await db.settings.set("global", "theme", { accent: "#ffffff" });
        await db.settings.set(stationId, "theme", "station");
        expect((await db.settings.get("global", "theme"))?.value).toEqual({ accent: "#ffffff" });
        expect(await db.settings.list("global")).toHaveLength(1);
        await db.settings.set("global", "nothing", null);
        expect((await db.settings.get("global", "nothing"))?.value).toBeNull();
        await db.settings.set("global", "nested", { list: [1, "two", { three: true }] });
        expect((await db.settings.get("global", "nested"))?.value).toEqual({ list: [1, "two", { three: true }] });
        expect(await db.settings.delete("global", "theme")).toBe(true);
        expect(await db.settings.get("global", "theme")).toBeNull();
      });
    });

    describe("activity logs", () => {
      it("returns newest first and prunes old entries", async () => {
        await db.activityLogs.record({ stationId, action: "test.one", summary: "First" });
        await new Promise((resolve) => setTimeout(resolve, 5));
        await db.activityLogs.record({ stationId, action: "test.two", summary: "Second" });
        const { items } = await db.activityLogs.list({ stationId });
        expect(items.map((item) => item.action)).toEqual(["test.two", "test.one"]);
        expect(await db.activityLogs.deleteOlderThan(new Date(Date.now() + 1000))).toBe(2);
      });
    });

    describe("integrations", () => {
      it("upserts one integration per station and type", async () => {
        const first = await db.integrations.upsert({ stationId, type: "azuracast", config: { baseUrl: "https://a.example" }, secret: "v1.cipher" });
        const second = await db.integrations.upsert({ stationId, type: "azuracast", config: { baseUrl: "https://b.example" }, secret: null });
        expect(second.id).toBe(first.id);
        expect(second.createdAt).toEqual(first.createdAt);
        expect((await db.integrations.find(stationId, "azuracast"))?.config.baseUrl).toBe("https://b.example");

        const checked = await db.integrations.markChecked(first.id, "connected");
        expect(checked.status).toBe("connected");
        expect(checked.lastCheckedAt).toBeInstanceOf(Date);
      });
    });
  });
}

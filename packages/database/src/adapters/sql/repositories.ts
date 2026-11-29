import { randomUUID } from "node:crypto";
import type { z } from "zod";
import { NotFoundError } from "../../errors";
import type {
  ActivityLogRepository,
  ApplicationRepository,
  ContactSubmissionRepository,
  ContentRepository,
  IntegrationRepository,
  ListenerSampleRepository,
  MediaAssetRepository,
  Paginated,
  PresenterRepository,
  Repositories,
  SessionRepository,
  SettingRepository,
  ShowRepository,
  StationRecordRepository,
  StationRepository,
  TrackLikeRepository,
  TrackPlayRepository,
  UserRepository,
} from "../../interfaces/repositories";
import {
  activityLogFilterSchema,
  activityLogSchema,
  applicationFilterSchema,
  applicationNoteSchema,
  applicationSchema,
  articleSchema,
  contactFilterSchema,
  contactSubmissionSchema,
  contentFilterSchema,
  createActivityLogSchema,
  createApplicationSchema,
  createArticleSchema,
  createContactSubmissionSchema,
  createListenerSampleSchema,
  createMediaAssetSchema,
  createNewsSchema,
  createPageSchema,
  createPresenterSchema,
  createSessionSchema,
  createShowSchema,
  createStationRecordSchema,
  createStationSchema,
  createTrackLikeSchema,
  createTrackPlaySchema,
  createUserSchema,
  emailSchema,
  idSchema,
  integrationSchema,
  integrationTypeSchema,
  listenerSampleFilterSchema,
  listenerSampleSchema,
  mediaAssetSchema,
  newsSchema,
  pageSchema,
  presenterFilterSchema,
  presenterSchema,
  sessionSchema,
  settingSchema,
  showFilterSchema,
  showSchema,
  slugSchema,
  stationRecordFilterSchema,
  stationRecordSchema,
  stationSchema,
  trackLikeSchema,
  trackPlayFilterSchema,
  trackPlaySchema,
  updateApplicationSchema,
  updateArticleSchema,
  updateContactSubmissionSchema,
  updateNewsSchema,
  updatePageSchema,
  updatePresenterSchema,
  updateShowSchema,
  updateStationRecordSchema,
  updateStationSchema,
  updateUserSchema,
  upsertIntegrationSchema,
  userSchema,
  type ActivityLog,
  type ActivityLogFilter,
  type Application,
  type ApplicationFilter,
  type ApplicationNote,
  type Article,
  type ContactFilter,
  type ContactSubmission,
  type ContentFilter,
  type CreateActivityLog,
  type CreateApplication,
  type CreateArticle,
  type CreateContactSubmission,
  type CreateListenerSample,
  type CreateMediaAsset,
  type CreateNews,
  type CreatePage,
  type CreatePresenter,
  type CreateSession,
  type CreateShow,
  type CreateStation,
  type CreateStationRecord,
  type CreateTrackLike,
  type CreateTrackPlay,
  type CreateUser,
  type Integration,
  type IntegrationType,
  type ListenerSample,
  type ListenerSampleFilter,
  type MediaAsset,
  type News,
  type Page,
  type PageQuery,
  type PlayedArtist,
  type PlayedTrack,
  type Presenter,
  type PresenterFilter,
  type PublishStatus,
  type RecordKind,
  type Session,
  type Setting,
  type Show,
  type ShowFilter,
  type Station,
  type StationRecord,
  type StationRecordFilter,
  type TopTrack,
  type TrackLike,
  type TrackPlay,
  type TrackPlayFilter,
  type UpdateApplication,
  type UpdateArticle,
  type UpdateContactSubmission,
  type UpdateNews,
  type UpdatePage,
  type UpdatePresenter,
  type UpdateShow,
  type UpdateStationRecord,
  type UpdateUser,
  type UpsertIntegration,
  type User,
  type UserRole,
  type ValueCount,
} from "../../schemas";
import { and, SqlRepository, TableColumns, type Condition } from "./base-repository";
import type { SqlDriver, SqlRow } from "./driver";
import { tables, type Table } from "./tables";

/** Same reserved ID as the other adapters, so exported data stays portable. */
const OWNER_CLAIM_ID = "00000000-0000-4000-8000-000000000000";
const MAX_SAMPLES = 10_000;

class SqlUserRepository extends SqlRepository<User> implements UserRepository {
  constructor(driver: SqlDriver) {
    super(driver, tables.users, "User", userSchema);
  }

  async create(input: CreateUser): Promise<User> {
    return this.insert({ ...createUserSchema.parse(input), lastLoginAt: null });
  }

  async update(id: string, patch: UpdateUser): Promise<User> {
    return this.applyUpdate(id, updateUserSchema.parse(patch));
  }

  async findByEmail(email: string): Promise<User | null> {
    return this.findWhere(this.columns.eq("email", emailSchema.parse(email)));
  }

  async list(query?: PageQuery): Promise<Paginated<User>> {
    return this.paginate(undefined, [["createdAt", "asc"]], query);
  }

  async count(): Promise<number> {
    return this.countWhere();
  }

  async countByRole(role: UserRole): Promise<number> {
    return this.countWhere(this.columns.eq("role", userSchema.shape.role.parse(role)));
  }

  async createFirstOwner(input: Omit<CreateUser, "role" | "status">): Promise<User> {
    const fields = createUserSchema.parse({ ...input, role: "owner" });
    const now = new Date();
    const settings = new TableColumns(tables.settings, this.driver);
    return this.guardUnique(() =>
      this.driver.transaction(async (transaction) => {
        const names = ["id", "scope", "key", "value", "createdAt", "updatedAt"];
        const claim = { id: OWNER_CLAIM_ID, scope: "system", key: "first-owner-claim", value: true, createdAt: now, updatedAt: now };
        await transaction.run(
          `INSERT INTO ${settings.name} (${names.map((name) => settings.quoted(name)).join(", ")}) VALUES (${names.map(() => "?").join(", ")})`,
          names.map((name) => settings.encode(name, claim[name as keyof typeof claim])),
        );
        return this.insert({ ...fields, lastLoginAt: null }, true, transaction);
      }),
    );
  }
}

class SqlSessionRepository extends SqlRepository<Session> implements SessionRepository {
  constructor(driver: SqlDriver) {
    super(driver, tables.sessions, "Session", sessionSchema);
  }

  async create(input: CreateSession): Promise<Session> {
    return this.insert({ ...createSessionSchema.parse(input), lastSeenAt: new Date() }, false);
  }

  async findByTokenHash(tokenHash: string): Promise<Session | null> {
    return this.findWhere(this.columns.eq("tokenHash", sessionSchema.shape.tokenHash.parse(tokenHash)));
  }

  async touch(id: string, lastSeenAt: Date, expiresAt: Date): Promise<void> {
    const params = [this.columns.encode("lastSeenAt", lastSeenAt), this.columns.encode("expiresAt", expiresAt), id];
    await this.driver.run(`UPDATE ${this.columns.name} SET ${this.columns.quoted("lastSeenAt")} = ?, ${this.columns.quoted("expiresAt")} = ? WHERE ${this.columns.quoted("id")} = ?`, params);
  }

  async deleteByTokenHash(tokenHash: string): Promise<boolean> {
    return (await this.deleteWhere(this.columns.eq("tokenHash", sessionSchema.shape.tokenHash.parse(tokenHash)))) === 1;
  }

  async deleteAllExcept(id: string): Promise<number> {
    return this.deleteWhere(this.columns.ne("id", idSchema.parse(id)));
  }

  async deleteByUser(userId: string): Promise<number> {
    return this.deleteWhere(this.columns.eq("userId", idSchema.parse(userId)));
  }

  async listByUser(userId: string): Promise<Session[]> {
    const sessions = await this.selectWhere(this.columns.eq("userId", idSchema.parse(userId)));
    // Sorted here, so every engine orders ties the same way.
    return sessions.toSorted((a, b) => b.lastSeenAt.getTime() - a.lastSeenAt.getTime() || a.id.localeCompare(b.id)).slice(0, 200);
  }

  async deleteExpired(now = new Date()): Promise<number> {
    return this.deleteWhere(this.columns.lte("expiresAt", now));
  }
}

class SqlStationRepository extends SqlRepository<Station> implements StationRepository {
  constructor(driver: SqlDriver) {
    super(driver, tables.stations, "Station", stationSchema);
  }

  async create(input: CreateStation): Promise<Station> {
    return this.insert(createStationSchema.parse(input));
  }

  async update(id: string, patch: Parameters<StationRepository["update"]>[1]): Promise<Station> {
    return this.applyUpdate(id, updateStationSchema.parse(patch));
  }

  async findBySlug(slug: string): Promise<Station | null> {
    return this.findWhere(this.columns.eq("slug", slugSchema.parse(slug)));
  }

  async list(query?: PageQuery): Promise<Paginated<Station>> {
    return this.paginate(undefined, [["createdAt", "asc"]], query);
  }
}

interface ContentEntity {
  id: string;
  status: PublishStatus;
  publishedAt: Date | null;
}

class SqlContentRepository<Entity extends ContentEntity, Create, Update extends object> extends SqlRepository<Entity> implements ContentRepository<Entity, Create, Update> {
  constructor(
    driver: SqlDriver,
    table: Table,
    entity: string,
    schema: z.ZodType<Entity>,
    private readonly createSchema: z.ZodType<Omit<Entity, "id" | "createdAt" | "updatedAt">, Create>,
    private readonly updateSchema: z.ZodType<Partial<Entity>, Update>,
  ) {
    super(driver, table, entity, schema);
  }

  async create(input: Create): Promise<Entity> {
    const fields = this.createSchema.parse(input);
    return this.insert(fields.status === "published" && !fields.publishedAt ? { ...fields, publishedAt: new Date() } : fields);
  }

  async update(id: string, patch: Update): Promise<Entity> {
    if (!idSchema.safeParse(id).success) throw new NotFoundError(this.entity, id);
    const fields = this.updateSchema.parse(patch);
    if (fields.status === "published" && fields.publishedAt === undefined) {
      const current = await this.findById(id);
      if (current && !current.publishedAt) return this.applyUpdate(id, { ...fields, publishedAt: new Date() });
    }
    return this.applyUpdate(id, fields);
  }

  async findBySlug(stationId: string, slug: string): Promise<Entity | null> {
    return this.findWhere(and(this.columns.eq("stationId", idSchema.parse(stationId)), this.columns.eq("slug", slugSchema.parse(slug))));
  }

  private toWhere(filter: ContentFilter): Condition | undefined {
    const { stationId, status, category, tag, search, publishedBefore, authorId } = contentFilterSchema.parse(filter);
    const { columns } = this;
    return and(
      columns.eq("stationId", stationId),
      status ? columns.eq("status", status) : undefined,
      category && "category" in this.table.columns ? columns.eq("category", category) : undefined,
      tag && "tags" in this.table.columns ? columns.contains("tags", tag) : undefined,
      search ? columns.search(["title"], search) : undefined,
      publishedBefore ? columns.lte("publishedAt", publishedBefore) : undefined,
      authorId && "authorId" in this.table.columns ? columns.eq("authorId", authorId) : undefined,
    );
  }

  async list(filter: ContentFilter, query?: PageQuery): Promise<Paginated<Entity>> {
    // Every engine here sorts a NULL last when descending, so drafts follow what has been published.
    return this.paginate(this.toWhere(filter), [["publishedAt", "desc"], ["createdAt", "desc"]], query);
  }

  async count(filter: ContentFilter): Promise<number> {
    return this.countWhere(this.toWhere(filter));
  }

  async listPublished(stationId: string, query?: PageQuery, now = new Date()): Promise<Paginated<Entity>> {
    const where = and(this.columns.eq("stationId", idSchema.parse(stationId)), this.columns.eq("status", "published"), this.columns.lte("publishedAt", now));
    return this.paginate(where, [["publishedAt", "desc"]], query);
  }
}

class SqlPresenterRepository extends SqlRepository<Presenter> implements PresenterRepository {
  constructor(driver: SqlDriver) {
    super(driver, tables.presenters, "Presenter", presenterSchema);
  }

  async create(input: CreatePresenter): Promise<Presenter> {
    return this.insert(createPresenterSchema.parse(input));
  }

  async update(id: string, patch: UpdatePresenter): Promise<Presenter> {
    return this.applyUpdate(id, updatePresenterSchema.parse(patch));
  }

  async findBySlug(stationId: string, slug: string): Promise<Presenter | null> {
    return this.findWhere(and(this.columns.eq("stationId", idSchema.parse(stationId)), this.columns.eq("slug", slugSchema.parse(slug))));
  }

  async findByIds(ids: string[]): Promise<Presenter[]> {
    const valid = idSchema.array().parse(ids);
    return valid.length === 0 ? [] : this.selectWhere(this.columns.in("id", valid));
  }

  async list(filter: PresenterFilter, query?: PageQuery): Promise<Paginated<Presenter>> {
    const { stationId, status } = presenterFilterSchema.parse(filter);
    return this.paginate(and(this.columns.eq("stationId", stationId), status ? this.columns.eq("status", status) : undefined), [["name", "asc"]], query);
  }
}

class SqlShowRepository extends SqlRepository<Show> implements ShowRepository {
  constructor(driver: SqlDriver) {
    super(driver, tables.shows, "Show", showSchema);
  }

  async create(input: CreateShow): Promise<Show> {
    return this.insert(createShowSchema.parse(input));
  }

  async update(id: string, patch: UpdateShow): Promise<Show> {
    return this.applyUpdate(id, updateShowSchema.parse(patch));
  }

  async findBySlug(stationId: string, slug: string): Promise<Show | null> {
    return this.findWhere(and(this.columns.eq("stationId", idSchema.parse(stationId)), this.columns.eq("slug", slugSchema.parse(slug))));
  }

  async list(filter: ShowFilter, query?: PageQuery): Promise<Paginated<Show>> {
    const { stationId, status, presenterId } = showFilterSchema.parse(filter);
    const where = and(this.columns.eq("stationId", stationId), status ? this.columns.eq("status", status) : undefined, presenterId ? this.columns.contains("presenterIds", presenterId) : undefined);
    return this.paginate(where, [["name", "asc"]], query);
  }

  async listActive(stationId: string): Promise<Show[]> {
    return this.selectWhere(and(this.columns.eq("stationId", idSchema.parse(stationId)), this.columns.eq("status", "active")));
  }
}

class SqlApplicationRepository extends SqlRepository<Application> implements ApplicationRepository {
  constructor(driver: SqlDriver) {
    super(driver, tables.applications, "Application", applicationSchema);
  }

  /** JSON has no date type, so note timestamps are stored as ISO strings. */
  protected override toEntity(row: SqlRow): Application {
    const fields = this.columns.decode(row);
    const notes = fields.notes as (Omit<ApplicationNote, "createdAt"> & { createdAt: string })[];
    return this.schema.parse({ ...fields, notes: notes.map((note) => ({ ...note, createdAt: new Date(note.createdAt) })) });
  }

  async create(input: CreateApplication): Promise<Application> {
    return this.insert({ ...createApplicationSchema.parse(input), notes: [] });
  }

  async update(id: string, patch: UpdateApplication): Promise<Application> {
    return this.applyUpdate(id, updateApplicationSchema.parse(patch));
  }

  async list(filter: ApplicationFilter, query?: PageQuery): Promise<Paginated<Application>> {
    const { stationId, status, position } = applicationFilterSchema.parse(filter);
    const where = and(this.columns.eq("stationId", stationId), status ? this.columns.eq("status", status) : undefined, position ? this.columns.eq("position", position) : undefined);
    return this.paginate(where, [["createdAt", "desc"]], query);
  }

  async addNote(id: string, note: Omit<ApplicationNote, "createdAt">): Promise<Application> {
    if (!idSchema.safeParse(id).success) throw new NotFoundError(this.entity, id);
    const entry = JSON.stringify(applicationNoteSchema.parse({ ...note, createdAt: new Date() }));
    const notes = this.columns.quoted("notes");
    // One statement means two simultaneous notes cannot overwrite each other.
    const statement = `UPDATE ${this.columns.name} SET ${notes} = ${this.driver.dialect.appendToJsonArray(notes)}, ${this.columns.quoted("updatedAt")} = ? WHERE ${this.columns.quoted("id")} = ?`;
    await this.driver.run(statement, [entry, this.columns.encode("updatedAt", new Date()), id]);
    const updated = await this.findById(id);
    if (!updated) throw new NotFoundError(this.entity, id);
    return updated;
  }
}

class SqlContactSubmissionRepository extends SqlRepository<ContactSubmission> implements ContactSubmissionRepository {
  constructor(driver: SqlDriver) {
    super(driver, tables.contactSubmissions, "ContactSubmission", contactSubmissionSchema);
  }

  private toWhere(filter: ContactFilter): Condition | undefined {
    const { stationId, status } = contactFilterSchema.parse(filter);
    return and(this.columns.eq("stationId", stationId), status ? this.columns.eq("status", status) : undefined);
  }

  async create(input: CreateContactSubmission): Promise<ContactSubmission> {
    return this.insert(createContactSubmissionSchema.parse(input));
  }

  async update(id: string, patch: UpdateContactSubmission): Promise<ContactSubmission> {
    return this.applyUpdate(id, updateContactSubmissionSchema.parse(patch));
  }

  async list(filter: ContactFilter, query?: PageQuery): Promise<Paginated<ContactSubmission>> {
    return this.paginate(this.toWhere(filter), [["createdAt", "desc"]], query);
  }

  async count(filter: ContactFilter): Promise<number> {
    return this.countWhere(this.toWhere(filter));
  }
}

class SqlListenerSampleRepository extends SqlRepository<ListenerSample> implements ListenerSampleRepository {
  constructor(driver: SqlDriver) {
    super(driver, tables.listenerSamples, "ListenerSample", listenerSampleSchema);
  }

  async record(input: CreateListenerSample): Promise<ListenerSample> {
    return this.insert(createListenerSampleSchema.parse(input), false);
  }

  async list(filter: ListenerSampleFilter): Promise<ListenerSample[]> {
    const { stationId, from, to } = listenerSampleFilterSchema.parse(filter);
    const where = this.columns.where(and(this.columns.eq("stationId", stationId), this.columns.gte("createdAt", from), this.columns.lte("createdAt", to)));
    const rows = await this.driver.all(`SELECT * FROM ${this.columns.name}${where.text} ORDER BY ${this.orderBy([["createdAt", "asc"]])} LIMIT ${MAX_SAMPLES}`, where.params);
    return rows.map((row) => this.toEntity(row));
  }

  async deleteOlderThan(cutoff: Date): Promise<number> {
    return this.deleteWhere(this.columns.lt("createdAt", cutoff));
  }
}

class SqlStationRecordRepository extends SqlRepository<StationRecord> implements StationRecordRepository {
  constructor(driver: SqlDriver) {
    super(driver, tables.stationRecords, "StationRecord", stationRecordSchema);
  }

  private toWhere(filter: StationRecordFilter): Condition | undefined {
    const { stationId, kind, parentId, status, value } = stationRecordFilterSchema.parse(filter);
    const { columns } = this;
    return and(
      columns.eq("stationId", stationId),
      columns.eq("kind", kind),
      parentId ? columns.eq("parentId", parentId) : undefined,
      status ? columns.eq("status", status) : undefined,
      value ? columns.eq("value", value) : undefined,
    );
  }

  async create(input: CreateStationRecord): Promise<StationRecord> {
    return this.insert(createStationRecordSchema.parse(input));
  }

  async findByUniqueKey(stationId: string, kind: RecordKind, uniqueKey: string): Promise<StationRecord | null> {
    return this.findWhere(and(this.columns.eq("stationId", idSchema.parse(stationId)), this.columns.eq("kind", kind), this.columns.eq("uniqueKey", uniqueKey)));
  }

  async update(id: string, patch: UpdateStationRecord): Promise<StationRecord> {
    return this.applyUpdate(id, updateStationRecordSchema.parse(patch));
  }

  async deleteByParent(stationId: string, parentId: string): Promise<number> {
    return this.deleteWhere(and(this.columns.eq("stationId", idSchema.parse(stationId)), this.columns.eq("parentId", idSchema.parse(parentId))));
  }

  async list(filter: StationRecordFilter, query?: PageQuery): Promise<Paginated<StationRecord>> {
    return this.paginate(this.toWhere(filter), [["createdAt", "desc"]], query);
  }

  async count(filter: StationRecordFilter): Promise<number> {
    return this.countWhere(this.toWhere(filter));
  }

  async countByValue(filter: StationRecordFilter): Promise<ValueCount[]> {
    const where = this.columns.where(this.toWhere(filter));
    const value = this.columns.quoted("value");
    const rows = await this.driver.all(`SELECT ${value} AS item, COUNT(*) AS total FROM ${this.columns.name}${where.text} GROUP BY ${value}`, where.params);
    return rows.flatMap((row) => (row.item === null ? [] : [{ value: String(row.item), count: Number(row.total) }]));
  }
}

class SqlTrackPlayRepository extends SqlRepository<TrackPlay> implements TrackPlayRepository {
  constructor(driver: SqlDriver) {
    super(driver, tables.trackPlays, "TrackPlay", trackPlaySchema);
  }

  private toWhere(filter: TrackPlayFilter): Condition | undefined {
    const { stationId, from, to, search } = trackPlayFilterSchema.parse(filter);
    const { columns } = this;
    return and(
      columns.eq("stationId", stationId),
      from ? columns.gte("playedAt", from) : undefined,
      to ? columns.lte("playedAt", to) : undefined,
      search ? columns.search(["title", "artist"], search) : undefined,
    );
  }

  async record(input: CreateTrackPlay): Promise<boolean> {
    const fields = createTrackPlaySchema.parse(input);
    const { statement, params } = this.insertStatement({ id: randomUUID(), ...fields, createdAt: new Date() }, this.driver.dialect.insertSkippingDuplicates);
    return (await this.driver.run(statement, params)) === 1;
  }

  async list(filter: TrackPlayFilter, query?: PageQuery): Promise<Paginated<TrackPlay>> {
    return this.paginate(this.toWhere(filter), [["playedAt", "desc"]], query);
  }

  async topTracks(filter: TrackPlayFilter, limit: number): Promise<PlayedTrack[]> {
    const where = this.columns.where(this.toWhere(filter));
    const key = this.columns.quoted("trackKey");
    const statement = `SELECT ${key} AS track, MAX(${this.columns.quoted("title")}) AS title, MAX(${this.columns.quoted("artist")}) AS artist, MAX(${this.columns.quoted("art")}) AS art, COUNT(*) AS plays
      FROM ${this.columns.name}${where.text} GROUP BY ${key} ORDER BY plays DESC, ${key} ASC LIMIT ${Math.floor(limit)}`;
    const rows = await this.driver.all(statement, where.params);
    return rows.map((row) => ({ trackKey: String(row.track), title: String(row.title ?? ""), artist: String(row.artist ?? ""), art: (row.art as string | null) ?? null, plays: Number(row.plays) }));
  }

  async topArtists(filter: TrackPlayFilter, limit: number): Promise<PlayedArtist[]> {
    const artist = this.columns.quoted("artist");
    const where = this.columns.where(and(this.toWhere(filter), { text: `${artist} <> ''`, params: [] }));
    const statement = `SELECT ${artist} AS name, COUNT(*) AS plays FROM ${this.columns.name}${where.text} GROUP BY ${artist} ORDER BY plays DESC, ${artist} ASC LIMIT ${Math.floor(limit)}`;
    const rows = await this.driver.all(statement, where.params);
    return rows.map((row) => ({ artist: String(row.name), plays: Number(row.plays) }));
  }

  async deleteOlderThan(cutoff: Date): Promise<number> {
    return this.deleteWhere(this.columns.lt("playedAt", cutoff));
  }
}

class SqlTrackLikeRepository extends SqlRepository<TrackLike> implements TrackLikeRepository {
  constructor(driver: SqlDriver) {
    super(driver, tables.trackLikes, "TrackLike", trackLikeSchema);
  }

  async like(input: CreateTrackLike): Promise<boolean> {
    const fields = createTrackLikeSchema.parse(input);
    const { statement, params } = this.insertStatement({ id: randomUUID(), ...fields, createdAt: new Date() }, this.driver.dialect.insertSkippingDuplicates);
    return (await this.driver.run(statement, params)) === 1;
  }

  async count(stationId: string, trackKey: string): Promise<number> {
    return this.countWhere(and(this.columns.eq("stationId", idSchema.parse(stationId)), this.columns.eq("trackKey", trackKey)));
  }

  async hasLiked(stationId: string, trackKey: string, voter: string): Promise<boolean> {
    return (await this.countWhere(and(this.columns.eq("stationId", idSchema.parse(stationId)), this.columns.eq("trackKey", trackKey), this.columns.eq("voter", voter)))) > 0;
  }

  async top(stationId: string, limit: number): Promise<TopTrack[]> {
    const where = this.columns.where(this.columns.eq("stationId", idSchema.parse(stationId)));
    const key = this.columns.quoted("trackKey");
    const statement = `SELECT ${key} AS track, MAX(${this.columns.quoted("title")}) AS title, MAX(${this.columns.quoted("artist")}) AS artist, MAX(${this.columns.quoted("art")}) AS art, COUNT(*) AS likes
      FROM ${this.columns.name}${where.text} GROUP BY ${key} ORDER BY likes DESC, ${key} ASC LIMIT ${Math.floor(limit)}`;
    const rows = await this.driver.all(statement, where.params);
    return rows.map((row) => ({ trackKey: String(row.track), title: String(row.title ?? ""), artist: String(row.artist ?? ""), art: (row.art as string | null) ?? null, likes: Number(row.likes) }));
  }
}

class SqlMediaAssetRepository extends SqlRepository<MediaAsset> implements MediaAssetRepository {
  constructor(driver: SqlDriver) {
    super(driver, tables.mediaAssets, "MediaAsset", mediaAssetSchema);
  }

  async create(input: CreateMediaAsset): Promise<MediaAsset> {
    return this.insert(createMediaAssetSchema.parse(input));
  }

  async list(stationId: string, query?: PageQuery): Promise<Paginated<MediaAsset>> {
    return this.paginate(this.columns.eq("stationId", idSchema.parse(stationId)), [["createdAt", "desc"]], query);
  }

  async totalBytes(stationId: string): Promise<number> {
    const where = this.columns.where(this.columns.eq("stationId", idSchema.parse(stationId)));
    const [row] = await this.driver.all(`SELECT SUM(${this.columns.quoted("sizeBytes")}) AS total FROM ${this.columns.name}${where.text}`, where.params);
    return Number(row?.total ?? 0);
  }
}

class SqlSettingRepository extends SqlRepository<Setting & { id: string }> implements SettingRepository {
  constructor(driver: SqlDriver) {
    super(driver, tables.settings, "Setting", settingSchema);
  }

  private whereKey(scope: string, key: string): Condition | undefined {
    return and(this.columns.eq("scope", String(scope)), this.columns.eq("key", String(key)));
  }

  async get(scope: string, key: string): Promise<Setting | null> {
    return this.findWhere(this.whereKey(scope, key));
  }

  async set(scope: string, key: string, value: Setting["value"]): Promise<Setting> {
    const fields = settingSchema.pick({ scope: true, key: true, value: true }).parse({ scope, key, value });
    const now = new Date();
    const { statement, params } = this.insertStatement({ id: randomUUID(), scope: fields.scope, key: fields.key, value: fields.value, createdAt: now, updatedAt: now });
    const conflict = ["scope", "key"].map((field) => this.columns.quoted(field));
    const update = ["value", "updatedAt"].map((field) => this.columns.quoted(field));
    await this.driver.run(`${statement} ${this.driver.dialect.upsert(conflict, update)}`, params);
    return (await this.get(fields.scope, fields.key))!;
  }

  override async delete(): Promise<boolean>;
  override async delete(scope: string, key: string): Promise<boolean>;
  override async delete(scope?: string, key?: string): Promise<boolean> {
    return (await this.deleteWhere(this.whereKey(String(scope), String(key)))) === 1;
  }

  async list(scope: string): Promise<Setting[]> {
    const where = this.columns.where(this.columns.eq("scope", String(scope)));
    const rows = await this.driver.all(`SELECT * FROM ${this.columns.name}${where.text} ORDER BY ${this.orderBy([["key", "asc"]])}`, where.params);
    return rows.map((row) => this.toEntity(row));
  }
}

class SqlActivityLogRepository extends SqlRepository<ActivityLog> implements ActivityLogRepository {
  constructor(driver: SqlDriver) {
    super(driver, tables.activityLogs, "ActivityLog", activityLogSchema);
  }

  async record(input: CreateActivityLog): Promise<ActivityLog> {
    return this.insert(createActivityLogSchema.parse(input), false);
  }

  async list(filter: ActivityLogFilter = {}, query?: PageQuery): Promise<Paginated<ActivityLog>> {
    const { stationId, actorId } = activityLogFilterSchema.parse(filter);
    const where = and(stationId ? this.columns.eq("stationId", stationId) : undefined, actorId ? this.columns.eq("actorId", actorId) : undefined);
    return this.paginate(where, [["createdAt", "desc"]], query);
  }

  async deleteOlderThan(cutoff: Date): Promise<number> {
    return this.deleteWhere(this.columns.lt("createdAt", cutoff));
  }
}

class SqlIntegrationRepository extends SqlRepository<Integration> implements IntegrationRepository {
  constructor(driver: SqlDriver) {
    super(driver, tables.integrations, "Integration", integrationSchema);
  }

  async find(stationId: string, type: IntegrationType): Promise<Integration | null> {
    return this.findWhere(and(this.columns.eq("stationId", idSchema.parse(stationId)), this.columns.eq("type", integrationTypeSchema.parse(type))));
  }

  async upsert(input: UpsertIntegration): Promise<Integration> {
    const { stationId, type, ...fields } = upsertIntegrationSchema.parse(input);
    const now = new Date();
    const { statement, params } = this.insertStatement({ id: randomUUID(), stationId, type, ...fields, createdAt: now, updatedAt: now });
    const conflict = ["stationId", "type"].map((field) => this.columns.quoted(field));
    const update = [...Object.keys(fields), "updatedAt"].map((field) => this.columns.quoted(field));
    await this.driver.run(`${statement} ${this.driver.dialect.upsert(conflict, update)}`, params);
    return (await this.find(stationId, type))!;
  }

  async markChecked(id: string, status: Integration["status"], checkedAt = new Date()): Promise<Integration> {
    return this.applyUpdate(id, { status: integrationSchema.shape.status.parse(status), lastCheckedAt: checkedAt });
  }
}

export function createSqlRepositories(driver: SqlDriver): Repositories {
  return {
    users: new SqlUserRepository(driver),
    sessions: new SqlSessionRepository(driver),
    stations: new SqlStationRepository(driver),
    news: new SqlContentRepository<News, CreateNews, UpdateNews>(driver, tables.news, "News", newsSchema, createNewsSchema, updateNewsSchema),
    articles: new SqlContentRepository<Article, CreateArticle, UpdateArticle>(driver, tables.articles, "Article", articleSchema, createArticleSchema, updateArticleSchema),
    pages: new SqlContentRepository<Page, CreatePage, UpdatePage>(driver, tables.pages, "Page", pageSchema, createPageSchema, updatePageSchema),
    presenters: new SqlPresenterRepository(driver),
    shows: new SqlShowRepository(driver),
    applications: new SqlApplicationRepository(driver),
    contactSubmissions: new SqlContactSubmissionRepository(driver),
    listenerSamples: new SqlListenerSampleRepository(driver),
    trackLikes: new SqlTrackLikeRepository(driver),
    trackPlays: new SqlTrackPlayRepository(driver),
    records: new SqlStationRecordRepository(driver),
    mediaAssets: new SqlMediaAssetRepository(driver),
    settings: new SqlSettingRepository(driver),
    activityLogs: new SqlActivityLogRepository(driver),
    integrations: new SqlIntegrationRepository(driver),
  };
}

import { randomUUID } from "node:crypto";
import { and, arrayContains, asc, desc, eq, ilike, inArray, lt, lte, ne, sql, type SQL } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import type { z } from "zod";
import { NotFoundError } from "../../errors";
import type {
  ActivityLogRepository,
  ApplicationRepository,
  ContactSubmissionRepository,
  ContentRepository,
  IntegrationRepository,
  Paginated,
  PresenterRepository,
  Repositories,
  SessionRepository,
  SettingRepository,
  ShowRepository,
  StationRepository,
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
  createNewsSchema,
  createPageSchema,
  createPresenterSchema,
  createSessionSchema,
  createShowSchema,
  createStationSchema,
  createUserSchema,
  emailSchema,
  idSchema,
  integrationSchema,
  integrationTypeSchema,
  newsSchema,
  pageSchema,
  presenterFilterSchema,
  presenterSchema,
  sessionSchema,
  settingSchema,
  showFilterSchema,
  showSchema,
  slugSchema,
  stationSchema,
  updateApplicationSchema,
  updateArticleSchema,
  updateContactSubmissionSchema,
  updateNewsSchema,
  updatePageSchema,
  updatePresenterSchema,
  updateShowSchema,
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
  type CreateNews,
  type CreatePage,
  type CreatePresenter,
  type CreateSession,
  type CreateShow,
  type CreateStation,
  type CreateUser,
  type Integration,
  type IntegrationType,
  type News,
  type Page,
  type PageQuery,
  type Presenter,
  type PresenterFilter,
  type PublishStatus,
  type Session,
  type Setting,
  type Show,
  type ShowFilter,
  type Station,
  type UpdateApplication,
  type UpdateArticle,
  type UpdateContactSubmission,
  type UpdateNews,
  type UpdatePage,
  type UpdatePresenter,
  type UpdateShow,
  type UpdateStation,
  type UpdateUser,
  type UpsertIntegration,
  type User,
  type UserRole,
} from "../../schemas";
import { escapeLike, guardUnique, PostgresRepository, type Database } from "./base-repository";
import { PostgresListenerSampleRepository, PostgresMediaAssetRepository, PostgresStationRecordRepository, PostgresTrackLikeRepository, PostgresTrackPlayRepository } from "./insight-repositories";
import * as tables from "./schema";

/** Same reserved ID as the MongoDB adapter, so exported data stays portable. */
const OWNER_CLAIM_ID = "00000000-0000-4000-8000-000000000000";

const descNullsLast = (column: AnyPgColumn) => sql`${column} desc nulls last`;

class PostgresUserRepository extends PostgresRepository<User> implements UserRepository {
  constructor(db: Database) {
    super(db, tables.users, "User", userSchema);
  }

  async create(input: CreateUser): Promise<User> {
    return this.insert({ ...createUserSchema.parse(input), lastLoginAt: null });
  }

  async update(id: string, patch: UpdateUser): Promise<User> {
    return this.applyUpdate(id, updateUserSchema.parse(patch));
  }

  async findByEmail(email: string): Promise<User | null> {
    return this.findOne(eq(tables.users.email, emailSchema.parse(email)));
  }

  async list(query?: PageQuery): Promise<Paginated<User>> {
    return this.paginate(undefined, [asc(tables.users.createdAt)], query);
  }

  async count(): Promise<number> {
    return this.db.$count(tables.users);
  }

  async countByRole(role: UserRole): Promise<number> {
    return this.db.$count(tables.users, eq(tables.users.role, userSchema.shape.role.parse(role)));
  }

  async createFirstOwner(input: Omit<CreateUser, "role" | "status">): Promise<User> {
    const fields = createUserSchema.parse({ ...input, role: "owner" });
    const now = new Date();
    return guardUnique("Owner", () =>
      this.db.transaction(async (transaction) => {
        await transaction.insert(tables.settings).values({
          id: OWNER_CLAIM_ID,
          scope: "system",
          key: "first-owner-claim",
          value: true,
          createdAt: now,
          updatedAt: now,
        });
        const [user] = await transaction
          .insert(tables.users)
          .values({ id: randomUUID(), ...fields, lastLoginAt: null, createdAt: now, updatedAt: now })
          .returning();
        return this.toEntity(user as Record<string, unknown>);
      }),
    );
  }
}

class PostgresSessionRepository extends PostgresRepository<Session> implements SessionRepository {
  constructor(db: Database) {
    super(db, tables.sessions, "Session", sessionSchema);
  }

  async create(input: CreateSession): Promise<Session> {
    return this.insert({ ...createSessionSchema.parse(input), lastSeenAt: new Date() }, false);
  }

  async findByTokenHash(tokenHash: string): Promise<Session | null> {
    return this.findOne(eq(tables.sessions.tokenHash, sessionSchema.shape.tokenHash.parse(tokenHash)));
  }

  async touch(id: string, lastSeenAt: Date, expiresAt: Date): Promise<void> {
    await this.db.update(tables.sessions).set({ lastSeenAt, expiresAt }).where(eq(tables.sessions.id, id));
  }

  async deleteByTokenHash(tokenHash: string): Promise<boolean> {
    const hash = sessionSchema.shape.tokenHash.parse(tokenHash);
    const rows = await this.db.delete(tables.sessions).where(eq(tables.sessions.tokenHash, hash)).returning({ id: tables.sessions.id });
    return rows.length === 1;
  }

  async deleteAllExcept(id: string): Promise<number> {
    const rows = await this.db
      .delete(tables.sessions)
      .where(ne(tables.sessions.id, idSchema.parse(id)))
      .returning({ id: tables.sessions.id });
    return rows.length;
  }

  async deleteByUser(userId: string): Promise<number> {
    const rows = await this.db
      .delete(tables.sessions)
      .where(eq(tables.sessions.userId, idSchema.parse(userId)))
      .returning({ id: tables.sessions.id });
    return rows.length;
  }

  async listByUser(userId: string): Promise<Session[]> {
    const rows = await this.db
      .select()
      .from(tables.sessions)
      .where(eq(tables.sessions.userId, idSchema.parse(userId)))
      .orderBy(desc(tables.sessions.lastSeenAt), asc(tables.sessions.id))
      .limit(200);
    return rows.map((row) => this.toEntity(row));
  }

  async deleteExpired(now = new Date()): Promise<number> {
    const rows = await this.db.delete(tables.sessions).where(lte(tables.sessions.expiresAt, now)).returning({ id: tables.sessions.id });
    return rows.length;
  }
}

class PostgresStationRepository extends PostgresRepository<Station> implements StationRepository {
  constructor(db: Database) {
    super(db, tables.stations, "Station", stationSchema);
  }

  async create(input: CreateStation): Promise<Station> {
    return this.insert(createStationSchema.parse(input));
  }

  async update(id: string, patch: UpdateStation): Promise<Station> {
    return this.applyUpdate(id, updateStationSchema.parse(patch));
  }

  async findBySlug(slug: string): Promise<Station | null> {
    return this.findOne(eq(tables.stations.slug, slugSchema.parse(slug)));
  }

  async list(query?: PageQuery): Promise<Paginated<Station>> {
    return this.paginate(undefined, [asc(tables.stations.createdAt)], query);
  }
}

interface ContentEntity {
  id: string;
  status: PublishStatus;
  publishedAt: Date | null;
}

type ContentTable = typeof tables.news | typeof tables.articles | typeof tables.pages;

class PostgresContentRepository<Entity extends ContentEntity, Create, Update extends object>
  extends PostgresRepository<Entity>
  implements ContentRepository<Entity, Create, Update>
{
  private readonly columns: ContentTable;

  constructor(
    db: Database,
    table: ContentTable,
    entity: string,
    schema: z.ZodType<Entity>,
    private readonly createSchema: z.ZodType<Omit<Entity, "id" | "createdAt" | "updatedAt">, Create>,
    private readonly updateSchema: z.ZodType<Partial<Entity>, Update>,
  ) {
    super(db, table, entity, schema);
    this.columns = table;
  }

  async create(input: Create): Promise<Entity> {
    const fields = this.createSchema.parse(input);
    const stamped = fields.status === "published" && !fields.publishedAt ? { ...fields, publishedAt: new Date() } : fields;
    return this.insert(stamped);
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
    return this.findOne(and(eq(this.columns.stationId, idSchema.parse(stationId)), eq(this.columns.slug, slugSchema.parse(slug))));
  }

  private toWhere(filter: ContentFilter): SQL | undefined {
    const { stationId, status, category, tag, search, publishedBefore, authorId } = contentFilterSchema.parse(filter);
    const tags = (this.columns as typeof tables.articles).tags;
    const conditions = [
      eq(this.columns.stationId, stationId),
      status ? eq(this.columns.status, status) : undefined,
      category && "category" in this.columns ? eq(this.columns.category, category) : undefined,
      tag && tags ? arrayContains(tags, [tag]) : undefined,
      search ? ilike(this.columns.title, `%${escapeLike(search)}%`) : undefined,
      publishedBefore ? lte(this.columns.publishedAt, publishedBefore) : undefined,
      authorId && "authorId" in this.columns ? eq(this.columns.authorId, authorId) : undefined,
    ];
    return and(...conditions);
  }

  async list(filter: ContentFilter, query?: PageQuery): Promise<Paginated<Entity>> {
    return this.paginate(this.toWhere(filter), [descNullsLast(this.columns.publishedAt), desc(this.columns.createdAt)], query);
  }

  async count(filter: ContentFilter): Promise<number> {
    return this.db.$count(this.columns, this.toWhere(filter));
  }

  async listPublished(stationId: string, query?: PageQuery, now = new Date()): Promise<Paginated<Entity>> {
    const where = and(
      eq(this.columns.stationId, idSchema.parse(stationId)),
      eq(this.columns.status, "published"),
      lte(this.columns.publishedAt, now),
    );
    return this.paginate(where, [desc(this.columns.publishedAt)], query);
  }
}

class PostgresPresenterRepository extends PostgresRepository<Presenter> implements PresenterRepository {
  constructor(db: Database) {
    super(db, tables.presenters, "Presenter", presenterSchema);
  }

  async create(input: CreatePresenter): Promise<Presenter> {
    return this.insert(createPresenterSchema.parse(input));
  }

  async update(id: string, patch: UpdatePresenter): Promise<Presenter> {
    return this.applyUpdate(id, updatePresenterSchema.parse(patch));
  }

  async findBySlug(stationId: string, slug: string): Promise<Presenter | null> {
    return this.findOne(and(eq(tables.presenters.stationId, idSchema.parse(stationId)), eq(tables.presenters.slug, slugSchema.parse(slug))));
  }

  async findByIds(ids: string[]): Promise<Presenter[]> {
    const valid = idSchema.array().parse(ids);
    if (valid.length === 0) return [];
    const rows = await this.db.select().from(tables.presenters).where(inArray(tables.presenters.id, valid));
    return rows.map((row) => this.toEntity(row));
  }

  async list(filter: PresenterFilter, query?: PageQuery): Promise<Paginated<Presenter>> {
    const { stationId, status } = presenterFilterSchema.parse(filter);
    const where = and(eq(tables.presenters.stationId, stationId), status ? eq(tables.presenters.status, status) : undefined);
    return this.paginate(where, [asc(tables.presenters.name)], query);
  }
}

class PostgresShowRepository extends PostgresRepository<Show> implements ShowRepository {
  constructor(db: Database) {
    super(db, tables.shows, "Show", showSchema);
  }

  async create(input: CreateShow): Promise<Show> {
    return this.insert(createShowSchema.parse(input));
  }

  async update(id: string, patch: UpdateShow): Promise<Show> {
    return this.applyUpdate(id, updateShowSchema.parse(patch));
  }

  async findBySlug(stationId: string, slug: string): Promise<Show | null> {
    return this.findOne(and(eq(tables.shows.stationId, idSchema.parse(stationId)), eq(tables.shows.slug, slugSchema.parse(slug))));
  }

  async list(filter: ShowFilter, query?: PageQuery): Promise<Paginated<Show>> {
    const { stationId, status, presenterId } = showFilterSchema.parse(filter);
    const where = and(
      eq(tables.shows.stationId, stationId),
      status ? eq(tables.shows.status, status) : undefined,
      presenterId ? arrayContains(tables.shows.presenterIds, [presenterId]) : undefined,
    );
    return this.paginate(where, [asc(tables.shows.name)], query);
  }

  async listActive(stationId: string): Promise<Show[]> {
    const rows = await this.db
      .select()
      .from(tables.shows)
      .where(and(eq(tables.shows.stationId, idSchema.parse(stationId)), eq(tables.shows.status, "active")));
    return rows.map((row) => this.toEntity(row));
  }
}

class PostgresApplicationRepository extends PostgresRepository<Application> implements ApplicationRepository {
  constructor(db: Database) {
    super(db, tables.applications, "Application", applicationSchema);
  }

  /** JSONB has no date type, so note timestamps are stored as ISO strings. */
  protected override toEntity(row: Record<string, unknown>): Application {
    const notes = row.notes as (Omit<ApplicationNote, "createdAt"> & { createdAt: string })[];
    return super.toEntity({ ...row, notes: notes.map((note) => ({ ...note, createdAt: new Date(note.createdAt) })) });
  }

  async create(input: CreateApplication): Promise<Application> {
    return this.insert({ ...createApplicationSchema.parse(input), notes: [] });
  }

  async update(id: string, patch: UpdateApplication): Promise<Application> {
    return this.applyUpdate(id, updateApplicationSchema.parse(patch));
  }

  async list(filter: ApplicationFilter, query?: PageQuery): Promise<Paginated<Application>> {
    const { stationId, status, position } = applicationFilterSchema.parse(filter);
    const where = and(
      eq(tables.applications.stationId, stationId),
      status ? eq(tables.applications.status, status) : undefined,
      position ? eq(tables.applications.position, position) : undefined,
    );
    return this.paginate(where, [desc(tables.applications.createdAt)], query);
  }

  async addNote(id: string, note: Omit<ApplicationNote, "createdAt">): Promise<Application> {
    const entry = applicationNoteSchema.parse({ ...note, createdAt: new Date() });
    // Appending in SQL means two simultaneous notes cannot overwrite each other.
    return this.applyUpdate(id, { notes: sql`${tables.applications.notes} || ${JSON.stringify([entry])}::jsonb` });
  }
}

class PostgresContactSubmissionRepository extends PostgresRepository<ContactSubmission> implements ContactSubmissionRepository {
  constructor(db: Database) {
    super(db, tables.contactSubmissions, "ContactSubmission", contactSubmissionSchema);
  }

  private toWhere(filter: ContactFilter): SQL | undefined {
    const { stationId, status } = contactFilterSchema.parse(filter);
    return and(
      eq(tables.contactSubmissions.stationId, stationId),
      status ? eq(tables.contactSubmissions.status, status) : undefined,
    );
  }

  async create(input: CreateContactSubmission): Promise<ContactSubmission> {
    return this.insert(createContactSubmissionSchema.parse(input));
  }

  async update(id: string, patch: UpdateContactSubmission): Promise<ContactSubmission> {
    return this.applyUpdate(id, updateContactSubmissionSchema.parse(patch));
  }

  async list(filter: ContactFilter, query?: PageQuery): Promise<Paginated<ContactSubmission>> {
    return this.paginate(this.toWhere(filter), [desc(tables.contactSubmissions.createdAt)], query);
  }

  async count(filter: ContactFilter): Promise<number> {
    return this.db.$count(tables.contactSubmissions, this.toWhere(filter));
  }
}

class PostgresSettingRepository implements SettingRepository {
  constructor(private readonly db: Database) {}

  private readonly toEntity = (row: Record<string, unknown>): Setting => settingSchema.parse(row);

  async get(scope: string, key: string): Promise<Setting | null> {
    const [row] = await this.db
      .select()
      .from(tables.settings)
      .where(and(eq(tables.settings.scope, String(scope)), eq(tables.settings.key, String(key))))
      .limit(1);
    return row ? this.toEntity(row) : null;
  }

  async set(scope: string, key: string, value: Setting["value"]): Promise<Setting> {
    const fields = settingSchema.pick({ scope: true, key: true, value: true }).parse({ scope, key, value });
    const now = new Date();
    // `sql` keeps a JSON null as jsonb 'null': Drizzle would otherwise send SQL NULL.
    const json = sql`${JSON.stringify(fields.value)}::jsonb`;
    const [row] = await this.db
      .insert(tables.settings)
      .values({ id: randomUUID(), scope: fields.scope, key: fields.key, value: json, createdAt: now, updatedAt: now })
      .onConflictDoUpdate({ target: [tables.settings.scope, tables.settings.key], set: { value: json, updatedAt: now } })
      .returning();
    return this.toEntity(row as Record<string, unknown>);
  }

  async delete(scope: string, key: string): Promise<boolean> {
    const rows = await this.db
      .delete(tables.settings)
      .where(and(eq(tables.settings.scope, String(scope)), eq(tables.settings.key, String(key))))
      .returning({ id: tables.settings.id });
    return rows.length === 1;
  }

  async list(scope: string): Promise<Setting[]> {
    const rows = await this.db
      .select()
      .from(tables.settings)
      .where(eq(tables.settings.scope, String(scope)))
      .orderBy(asc(tables.settings.key));
    return rows.map(this.toEntity);
  }
}

class PostgresActivityLogRepository extends PostgresRepository<ActivityLog> implements ActivityLogRepository {
  constructor(db: Database) {
    super(db, tables.activityLogs, "ActivityLog", activityLogSchema);
  }

  async record(input: CreateActivityLog): Promise<ActivityLog> {
    return this.insert(createActivityLogSchema.parse(input), false);
  }

  async list(filter: ActivityLogFilter = {}, query?: PageQuery): Promise<Paginated<ActivityLog>> {
    const { stationId, actorId } = activityLogFilterSchema.parse(filter);
    const where = and(
      stationId ? eq(tables.activityLogs.stationId, stationId) : undefined,
      actorId ? eq(tables.activityLogs.actorId, actorId) : undefined,
    );
    return this.paginate(where, [desc(tables.activityLogs.createdAt)], query);
  }

  async deleteOlderThan(cutoff: Date): Promise<number> {
    const rows = await this.db.delete(tables.activityLogs).where(lt(tables.activityLogs.createdAt, cutoff)).returning({ id: tables.activityLogs.id });
    return rows.length;
  }
}

class PostgresIntegrationRepository extends PostgresRepository<Integration> implements IntegrationRepository {
  constructor(db: Database) {
    super(db, tables.integrations, "Integration", integrationSchema);
  }

  async find(stationId: string, type: IntegrationType): Promise<Integration | null> {
    return this.findOne(
      and(eq(tables.integrations.stationId, idSchema.parse(stationId)), eq(tables.integrations.type, integrationTypeSchema.parse(type))),
    );
  }

  async upsert(input: UpsertIntegration): Promise<Integration> {
    const { stationId, type, ...fields } = upsertIntegrationSchema.parse(input);
    const now = new Date();
    const [row] = await this.db
      .insert(tables.integrations)
      .values({ id: randomUUID(), stationId, type, ...fields, createdAt: now, updatedAt: now })
      .onConflictDoUpdate({
        target: [tables.integrations.stationId, tables.integrations.type],
        set: { ...fields, updatedAt: now },
      })
      .returning();
    return this.toEntity(row as Record<string, unknown>);
  }

  async markChecked(id: string, status: Integration["status"], checkedAt = new Date()): Promise<Integration> {
    return this.applyUpdate(id, { status: integrationSchema.shape.status.parse(status), lastCheckedAt: checkedAt });
  }
}

export function createPostgresRepositories(db: Database): Repositories {
  return {
    users: new PostgresUserRepository(db),
    sessions: new PostgresSessionRepository(db),
    stations: new PostgresStationRepository(db),
    news: new PostgresContentRepository<News, CreateNews, UpdateNews>(
      db, tables.news, "News", newsSchema, createNewsSchema, updateNewsSchema,
    ),
    articles: new PostgresContentRepository<Article, CreateArticle, UpdateArticle>(
      db, tables.articles, "Article", articleSchema, createArticleSchema, updateArticleSchema,
    ),
    pages: new PostgresContentRepository<Page, CreatePage, UpdatePage>(
      db, tables.pages, "Page", pageSchema, createPageSchema, updatePageSchema,
    ),
    presenters: new PostgresPresenterRepository(db),
    shows: new PostgresShowRepository(db),
    applications: new PostgresApplicationRepository(db),
    contactSubmissions: new PostgresContactSubmissionRepository(db),
    listenerSamples: new PostgresListenerSampleRepository(db),
    trackLikes: new PostgresTrackLikeRepository(db),
    trackPlays: new PostgresTrackPlayRepository(db),
    records: new PostgresStationRecordRepository(db),
    mediaAssets: new PostgresMediaAssetRepository(db),
    settings: new PostgresSettingRepository(db),
    activityLogs: new PostgresActivityLogRepository(db),
    integrations: new PostgresIntegrationRepository(db),
  };
}

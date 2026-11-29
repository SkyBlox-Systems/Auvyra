import { randomUUID } from "node:crypto";
import type { Db } from "mongodb";
import { NotFoundError } from "../../errors";
import type {
  ActivityLogRepository,
  ApplicationRepository,
  ContactSubmissionRepository,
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
import { definedFields, guardUnique, MongoRepository, type StoredDocument } from "./base-repository";
import { MongoContentRepository } from "./content-repository";
import { MongoListenerSampleRepository, MongoMediaAssetRepository, MongoStationRecordRepository, MongoTrackLikeRepository, MongoTrackPlayRepository } from "./insight-repositories";

/** Reserved `_id` in `settings`: its unique index makes the first-owner claim atomic. */
const OWNER_CLAIM_ID = "00000000-0000-4000-8000-000000000000";

class MongoUserRepository extends MongoRepository<User> implements UserRepository {
  constructor(private readonly db: Db) {
    super(db.collection<StoredDocument>("users"), "User", userSchema);
  }

  async create(input: CreateUser): Promise<User> {
    return this.insert({ ...createUserSchema.parse(input), lastLoginAt: null });
  }

  async update(id: string, patch: UpdateUser): Promise<User> {
    return this.applyUpdate(id, { $set: updateUserSchema.parse(patch) });
  }

  async findByEmail(email: string): Promise<User | null> {
    return this.findOne({ email: emailSchema.parse(email) });
  }

  async list(query?: PageQuery): Promise<Paginated<User>> {
    return this.paginate({}, { createdAt: 1 }, query);
  }

  async count(): Promise<number> {
    return this.collection.countDocuments({});
  }

  async countByRole(role: UserRole): Promise<number> {
    return this.collection.countDocuments({ role: userSchema.shape.role.parse(role) });
  }

  async createFirstOwner(input: Omit<CreateUser, "role" | "status">): Promise<User> {
    const fields = createUserSchema.parse({ ...input, role: "owner" });
    const claims = this.db.collection<StoredDocument>("settings");
    await guardUnique("Owner", () =>
      claims.insertOne({ _id: OWNER_CLAIM_ID, scope: "system", key: "first-owner-claim", value: true, createdAt: new Date(), updatedAt: new Date() }),
    );
    try {
      return await this.insert({ ...fields, lastLoginAt: null });
    } catch (error) {
      await claims.deleteOne({ _id: OWNER_CLAIM_ID });
      throw error;
    }
  }
}

class MongoSessionRepository extends MongoRepository<Session> implements SessionRepository {
  constructor(db: Db) {
    super(db.collection<StoredDocument>("sessions"), "Session", sessionSchema);
  }

  async create(input: CreateSession): Promise<Session> {
    return this.insert({ ...createSessionSchema.parse(input), lastSeenAt: new Date() }, false);
  }

  async findByTokenHash(tokenHash: string): Promise<Session | null> {
    return this.findOne({ tokenHash: sessionSchema.shape.tokenHash.parse(tokenHash) });
  }

  async touch(id: string, lastSeenAt: Date, expiresAt: Date): Promise<void> {
    await this.collection.updateOne({ _id: id }, { $set: { lastSeenAt, expiresAt } });
  }

  async deleteByTokenHash(tokenHash: string): Promise<boolean> {
    const result = await this.collection.deleteOne({ tokenHash: sessionSchema.shape.tokenHash.parse(tokenHash) });
    return result.deletedCount === 1;
  }

  async deleteAllExcept(id: string): Promise<number> {
    const result = await this.collection.deleteMany({ _id: { $ne: idSchema.parse(id) } });
    return result.deletedCount;
  }

  async deleteByUser(userId: string): Promise<number> {
    const result = await this.collection.deleteMany({ userId: idSchema.parse(userId) });
    return result.deletedCount;
  }

  async listByUser(userId: string): Promise<Session[]> {
    const documents = await this.collection.find({ userId: idSchema.parse(userId) }).sort({ lastSeenAt: -1, _id: 1 }).limit(200).toArray();
    return documents.map((document) => this.toEntity(document));
  }

  async deleteExpired(now = new Date()): Promise<number> {
    const result = await this.collection.deleteMany({ expiresAt: { $lte: now } });
    return result.deletedCount;
  }
}

class MongoStationRepository extends MongoRepository<Station> implements StationRepository {
  constructor(db: Db) {
    super(db.collection<StoredDocument>("stations"), "Station", stationSchema);
  }

  async create(input: CreateStation): Promise<Station> {
    return this.insert(createStationSchema.parse(input));
  }

  async update(id: string, patch: UpdateStation): Promise<Station> {
    return this.applyUpdate(id, { $set: updateStationSchema.parse(patch) });
  }

  async findBySlug(slug: string): Promise<Station | null> {
    return this.findOne({ slug: slugSchema.parse(slug) });
  }

  async list(query?: PageQuery): Promise<Paginated<Station>> {
    return this.paginate({}, { createdAt: 1 }, query);
  }
}

class MongoPresenterRepository extends MongoRepository<Presenter> implements PresenterRepository {
  constructor(db: Db) {
    super(db.collection<StoredDocument>("presenters"), "Presenter", presenterSchema);
  }

  async create(input: CreatePresenter): Promise<Presenter> {
    return this.insert(createPresenterSchema.parse(input));
  }

  async update(id: string, patch: UpdatePresenter): Promise<Presenter> {
    return this.applyUpdate(id, { $set: updatePresenterSchema.parse(patch) });
  }

  async findBySlug(stationId: string, slug: string): Promise<Presenter | null> {
    return this.findOne({ stationId: idSchema.parse(stationId), slug: slugSchema.parse(slug) });
  }

  async findByIds(ids: string[]): Promise<Presenter[]> {
    const documents = await this.collection.find({ _id: { $in: idSchema.array().parse(ids) } }).toArray();
    return documents.map((document) => this.toEntity(document));
  }

  async list(filter: PresenterFilter, query?: PageQuery): Promise<Paginated<Presenter>> {
    return this.paginate(definedFields(presenterFilterSchema.parse(filter)), { name: 1 }, query);
  }
}

class MongoShowRepository extends MongoRepository<Show> implements ShowRepository {
  constructor(db: Db) {
    super(db.collection<StoredDocument>("shows"), "Show", showSchema);
  }

  async create(input: CreateShow): Promise<Show> {
    return this.insert(createShowSchema.parse(input));
  }

  async update(id: string, patch: UpdateShow): Promise<Show> {
    return this.applyUpdate(id, { $set: updateShowSchema.parse(patch) });
  }

  async findBySlug(stationId: string, slug: string): Promise<Show | null> {
    return this.findOne({ stationId: idSchema.parse(stationId), slug: slugSchema.parse(slug) });
  }

  async list(filter: ShowFilter, query?: PageQuery): Promise<Paginated<Show>> {
    const { stationId, status, presenterId } = showFilterSchema.parse(filter);
    return this.paginate(definedFields({ stationId, status, presenterIds: presenterId }), { name: 1 }, query);
  }

  async listActive(stationId: string): Promise<Show[]> {
    const documents = await this.collection
      .find({ stationId: idSchema.parse(stationId), status: "active" })
      .toArray();
    return documents.map((document) => this.toEntity(document));
  }
}

class MongoApplicationRepository extends MongoRepository<Application> implements ApplicationRepository {
  constructor(db: Db) {
    super(db.collection<StoredDocument>("applications"), "Application", applicationSchema);
  }

  async create(input: CreateApplication): Promise<Application> {
    return this.insert({ ...createApplicationSchema.parse(input), notes: [] });
  }

  async update(id: string, patch: UpdateApplication): Promise<Application> {
    return this.applyUpdate(id, { $set: updateApplicationSchema.parse(patch) });
  }

  async list(filter: ApplicationFilter, query?: PageQuery): Promise<Paginated<Application>> {
    return this.paginate(definedFields(applicationFilterSchema.parse(filter)), { createdAt: -1 }, query);
  }

  async addNote(id: string, note: Omit<ApplicationNote, "createdAt">): Promise<Application> {
    const entry = applicationNoteSchema.parse({ ...note, createdAt: new Date() });
    return this.applyUpdate(id, { $push: { notes: entry } });
  }
}

class MongoContactSubmissionRepository extends MongoRepository<ContactSubmission> implements ContactSubmissionRepository {
  constructor(db: Db) {
    super(db.collection<StoredDocument>("contact_submissions"), "ContactSubmission", contactSubmissionSchema);
  }

  async create(input: CreateContactSubmission): Promise<ContactSubmission> {
    return this.insert(createContactSubmissionSchema.parse(input));
  }

  async update(id: string, patch: UpdateContactSubmission): Promise<ContactSubmission> {
    return this.applyUpdate(id, { $set: updateContactSubmissionSchema.parse(patch) });
  }

  async list(filter: ContactFilter, query?: PageQuery): Promise<Paginated<ContactSubmission>> {
    return this.paginate(definedFields(contactFilterSchema.parse(filter)), { createdAt: -1 }, query);
  }

  async count(filter: ContactFilter): Promise<number> {
    return this.collection.countDocuments(definedFields(contactFilterSchema.parse(filter)));
  }
}

class MongoSettingRepository implements SettingRepository {
  private readonly collection;

  constructor(db: Db) {
    this.collection = db.collection<StoredDocument>("settings");
  }

  private toEntity({ _id, ...fields }: StoredDocument): Setting {
    return settingSchema.parse({ id: _id, ...fields });
  }

  async get(scope: string, key: string): Promise<Setting | null> {
    const document = await this.collection.findOne({ scope: String(scope), key: String(key) });
    return document ? this.toEntity(document) : null;
  }

  async set(scope: string, key: string, value: Setting["value"]): Promise<Setting> {
    const now = new Date();
    const { scope: validScope, key: validKey, value: validValue } = settingSchema
      .pick({ scope: true, key: true, value: true })
      .parse({ scope, key, value });
    const document = await this.collection.findOneAndUpdate(
      { scope: validScope, key: validKey },
      {
        $set: { value: validValue, updatedAt: now },
        $setOnInsert: { _id: randomUUID(), createdAt: now },
      },
      { upsert: true, returnDocument: "after" },
    );
    return this.toEntity(document!);
  }

  async delete(scope: string, key: string): Promise<boolean> {
    const result = await this.collection.deleteOne({ scope: String(scope), key: String(key) });
    return result.deletedCount === 1;
  }

  async list(scope: string): Promise<Setting[]> {
    const documents = await this.collection.find({ scope: String(scope) }).sort({ key: 1 }).toArray();
    return documents.map((document) => this.toEntity(document));
  }
}

class MongoActivityLogRepository extends MongoRepository<ActivityLog> implements ActivityLogRepository {
  constructor(db: Db) {
    super(db.collection<StoredDocument>("activity_logs"), "ActivityLog", activityLogSchema);
  }

  async record(input: CreateActivityLog): Promise<ActivityLog> {
    return this.insert(createActivityLogSchema.parse(input), false);
  }

  async list(filter: ActivityLogFilter = {}, query?: PageQuery): Promise<Paginated<ActivityLog>> {
    return this.paginate(definedFields(activityLogFilterSchema.parse(filter)), { createdAt: -1 }, query);
  }

  async deleteOlderThan(cutoff: Date): Promise<number> {
    const result = await this.collection.deleteMany({ createdAt: { $lt: cutoff } });
    return result.deletedCount;
  }
}

class MongoIntegrationRepository extends MongoRepository<Integration> implements IntegrationRepository {
  constructor(db: Db) {
    super(db.collection<StoredDocument>("integrations"), "Integration", integrationSchema);
  }

  find(stationId: string, type: IntegrationType): Promise<Integration | null> {
    return this.findOne({ stationId: idSchema.parse(stationId), type: integrationTypeSchema.parse(type) });
  }

  async upsert(input: UpsertIntegration): Promise<Integration> {
    const { stationId, type, ...fields } = upsertIntegrationSchema.parse(input);
    const now = new Date();
    const document = await guardUnique(this.entity, () =>
      this.collection.findOneAndUpdate(
        { stationId, type },
        {
          $set: { ...fields, updatedAt: now },
          $setOnInsert: { _id: randomUUID(), createdAt: now },
        },
        { upsert: true, returnDocument: "after" },
      ),
    );
    return this.toEntity(document!);
  }

  async markChecked(id: string, status: Integration["status"], checkedAt = new Date()): Promise<Integration> {
    if (!idSchema.safeParse(id).success) throw new NotFoundError(this.entity, id);
    return this.applyUpdate(id, {
      $set: { status: integrationSchema.shape.status.parse(status), lastCheckedAt: checkedAt },
    });
  }
}

export function createMongoRepositories(db: Db): Repositories {
  const collection = (name: string) => db.collection<StoredDocument>(name);
  return {
    users: new MongoUserRepository(db),
    sessions: new MongoSessionRepository(db),
    stations: new MongoStationRepository(db),
    news: new MongoContentRepository<News, CreateNews, UpdateNews>(
      collection("news"), "News", newsSchema, createNewsSchema, updateNewsSchema,
    ),
    articles: new MongoContentRepository<Article, CreateArticle, UpdateArticle>(
      collection("articles"), "Article", articleSchema, createArticleSchema, updateArticleSchema,
    ),
    pages: new MongoContentRepository<Page, CreatePage, UpdatePage>(
      collection("pages"), "Page", pageSchema, createPageSchema, updatePageSchema,
    ),
    presenters: new MongoPresenterRepository(db),
    shows: new MongoShowRepository(db),
    applications: new MongoApplicationRepository(db),
    contactSubmissions: new MongoContactSubmissionRepository(db),
    listenerSamples: new MongoListenerSampleRepository(db),
    trackLikes: new MongoTrackLikeRepository(db),
    trackPlays: new MongoTrackPlayRepository(db),
    records: new MongoStationRecordRepository(db),
    mediaAssets: new MongoMediaAssetRepository(db),
    settings: new MongoSettingRepository(db),
    activityLogs: new MongoActivityLogRepository(db),
    integrations: new MongoIntegrationRepository(db),
  };
}

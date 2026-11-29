import type {
  ActivityLog,
  ActivityLogFilter,
  Application,
  ApplicationFilter,
  ApplicationNote,
  Article,
  ContactFilter,
  ContactSubmission,
  ContentFilter,
  CreateActivityLog,
  CreateApplication,
  CreateArticle,
  CreateContactSubmission,
  CreateNews,
  CreatePage,
  CreatePresenter,
  CreateSession,
  CreateShow,
  CreateStation,
  CreateUser,
  CreateListenerSample,
  CreateStationRecord,
  CreateTrackPlay,
  CreateMediaAsset,
  CreateTrackLike,
  Integration,
  IntegrationType,
  ListenerSample,
  ListenerSampleFilter,
  MediaAsset,
  News,
  Page,
  PlayedArtist,
  PlayedTrack,
  RecordKind,
  StationRecord,
  StationRecordFilter,
  TopTrack,
  TrackPlay,
  TrackPlayFilter,
  UpdateStationRecord,
  ValueCount,
  PageQuery,
  Presenter,
  PresenterFilter,
  Session,
  Setting,
  Show,
  ShowFilter,
  Station,
  UpdateApplication,
  UpdateArticle,
  UpdateContactSubmission,
  UpdateNews,
  UpdatePage,
  UpdatePresenter,
  UpdateShow,
  UpdateStation,
  UpdateUser,
  UpsertIntegration,
  User,
  UserRole,
} from "../schemas";

export interface Paginated<T> {
  items: T[];
  total: number;
  page: number;
  perPage: number;
  totalPages: number;
}

/** `update` and `findById` semantics every adapter must honour: see the contract suite. */
export interface CrudRepository<Entity, Create, Update> {
  create(input: Create): Promise<Entity>;
  findById(id: string): Promise<Entity | null>;
  /** Throws `NotFoundError` if the record does not exist. */
  update(id: string, patch: Update): Promise<Entity>;
  /** Returns false if there was nothing to delete. */
  delete(id: string): Promise<boolean>;
}

export interface UserRepository extends CrudRepository<User, CreateUser, UpdateUser> {
  findByEmail(email: string): Promise<User | null>;
  list(query?: PageQuery): Promise<Paginated<User>>;
  count(): Promise<number>;
  countByRole(role: UserRole): Promise<number>;
  /**
   * Atomically creates the single first owner. Throws `ConflictError` if an
   * owner was already claimed, including by a concurrent request.
   */
  createFirstOwner(input: Omit<CreateUser, "role" | "status">): Promise<User>;
}

export interface SessionRepository {
  create(input: CreateSession): Promise<Session>;
  findByTokenHash(tokenHash: string): Promise<Session | null>;
  touch(id: string, lastSeenAt: Date, expiresAt: Date): Promise<void>;
  delete(id: string): Promise<boolean>;
  deleteByTokenHash(tokenHash: string): Promise<boolean>;
  /** Revokes every session except one. Returns the number removed. */
  deleteAllExcept(id: string): Promise<number>;
  /** Revokes every session for a user. Returns the number removed. */
  deleteByUser(userId: string): Promise<number>;
  /** A user's sessions, most recently used first, including any past their expiry. */
  listByUser(userId: string): Promise<Session[]>;
  deleteExpired(now?: Date): Promise<number>;
}

export interface StationRepository extends CrudRepository<Station, CreateStation, UpdateStation> {
  findBySlug(slug: string): Promise<Station | null>;
  /** Oldest first, so the first item is the original station. */
  list(query?: PageQuery): Promise<Paginated<Station>>;
}

export interface ContentRepository<Entity, Create, Update> extends CrudRepository<Entity, Create, Update> {
  findBySlug(stationId: string, slug: string): Promise<Entity | null>;
  /** Newest first. */
  list(filter: ContentFilter, query?: PageQuery): Promise<Paginated<Entity>>;
  count(filter: ContentFilter): Promise<number>;
  /** Published and due: excludes items with a future `publishedAt`. */
  listPublished(stationId: string, query?: PageQuery, now?: Date): Promise<Paginated<Entity>>;
}

export type NewsRepository = ContentRepository<News, CreateNews, UpdateNews>;
export type ArticleRepository = ContentRepository<Article, CreateArticle, UpdateArticle>;
export type PageRepository = ContentRepository<Page, CreatePage, UpdatePage>;

export interface PresenterRepository extends CrudRepository<Presenter, CreatePresenter, UpdatePresenter> {
  findBySlug(stationId: string, slug: string): Promise<Presenter | null>;
  findByIds(ids: string[]): Promise<Presenter[]>;
  list(filter: PresenterFilter, query?: PageQuery): Promise<Paginated<Presenter>>;
}

export interface ShowRepository extends CrudRepository<Show, CreateShow, UpdateShow> {
  findBySlug(stationId: string, slug: string): Promise<Show | null>;
  list(filter: ShowFilter, query?: PageQuery): Promise<Paginated<Show>>;
  /** Every non-archived, non-draft show, for expanding into occurrences. */
  listActive(stationId: string): Promise<Show[]>;
}

export interface ApplicationRepository extends CrudRepository<Application, CreateApplication, UpdateApplication> {
  list(filter: ApplicationFilter, query?: PageQuery): Promise<Paginated<Application>>;
  addNote(id: string, note: Omit<ApplicationNote, "createdAt">): Promise<Application>;
}

export interface ContactSubmissionRepository
  extends CrudRepository<ContactSubmission, CreateContactSubmission, UpdateContactSubmission> {
  /** Newest first. */
  list(filter: ContactFilter, query?: PageQuery): Promise<Paginated<ContactSubmission>>;
  count(filter: ContactFilter): Promise<number>;
}

export interface StationRecordRepository {
  create(input: CreateStationRecord): Promise<StationRecord>;
  findById(id: string): Promise<StationRecord | null>;
  findByUniqueKey(stationId: string, kind: RecordKind, uniqueKey: string): Promise<StationRecord | null>;
  update(id: string, patch: UpdateStationRecord): Promise<StationRecord>;
  delete(id: string): Promise<boolean>;
  /** Removes everything that belongs to a record, such as a poll's votes. */
  deleteByParent(stationId: string, parentId: string): Promise<number>;
  /** Newest first. */
  list(filter: StationRecordFilter, query?: PageQuery): Promise<Paginated<StationRecord>>;
  count(filter: StationRecordFilter): Promise<number>;
  countByValue(filter: StationRecordFilter): Promise<ValueCount[]>;
}

export interface TrackPlayRepository {
  /** False when this play is already in the log. */
  record(input: CreateTrackPlay): Promise<boolean>;
  /** Newest first. */
  list(filter: TrackPlayFilter, query?: PageQuery): Promise<Paginated<TrackPlay>>;
  topTracks(filter: TrackPlayFilter, limit: number): Promise<PlayedTrack[]>;
  topArtists(filter: TrackPlayFilter, limit: number): Promise<PlayedArtist[]>;
  deleteOlderThan(cutoff: Date): Promise<number>;
}

export interface TrackLikeRepository {
  /** False when this voter has already liked the track. */
  like(input: CreateTrackLike): Promise<boolean>;
  count(stationId: string, trackKey: string): Promise<number>;
  hasLiked(stationId: string, trackKey: string, voter: string): Promise<boolean>;
  /** Most liked first. */
  top(stationId: string, limit: number): Promise<TopTrack[]>;
}

export interface ListenerSampleRepository {
  record(input: CreateListenerSample): Promise<ListenerSample>;
  /** Oldest first. */
  list(filter: ListenerSampleFilter): Promise<ListenerSample[]>;
  deleteOlderThan(cutoff: Date): Promise<number>;
}

export interface MediaAssetRepository {
  create(input: CreateMediaAsset): Promise<MediaAsset>;
  findById(id: string): Promise<MediaAsset | null>;
  /** Newest first. */
  list(stationId: string, query?: PageQuery): Promise<Paginated<MediaAsset>>;
  totalBytes(stationId: string): Promise<number>;
  delete(id: string): Promise<boolean>;
}

export interface SettingRepository {
  get(scope: string, key: string): Promise<Setting | null>;
  set(scope: string, key: string, value: Setting["value"]): Promise<Setting>;
  delete(scope: string, key: string): Promise<boolean>;
  list(scope: string): Promise<Setting[]>;
}

export interface ActivityLogRepository {
  record(input: CreateActivityLog): Promise<ActivityLog>;
  /** Newest first. */
  list(filter?: ActivityLogFilter, query?: PageQuery): Promise<Paginated<ActivityLog>>;
  deleteOlderThan(cutoff: Date): Promise<number>;
}

export interface IntegrationRepository {
  findById(id: string): Promise<Integration | null>;
  find(stationId: string, type: IntegrationType): Promise<Integration | null>;
  /** One integration of each type per station. */
  upsert(input: UpsertIntegration): Promise<Integration>;
  markChecked(id: string, status: Integration["status"], checkedAt?: Date): Promise<Integration>;
  delete(id: string): Promise<boolean>;
}

export interface Repositories {
  users: UserRepository;
  sessions: SessionRepository;
  stations: StationRepository;
  news: NewsRepository;
  articles: ArticleRepository;
  pages: PageRepository;
  presenters: PresenterRepository;
  shows: ShowRepository;
  applications: ApplicationRepository;
  contactSubmissions: ContactSubmissionRepository;
  listenerSamples: ListenerSampleRepository;
  trackLikes: TrackLikeRepository;
  trackPlays: TrackPlayRepository;
  records: StationRecordRepository;
  mediaAssets: MediaAssetRepository;
  settings: SettingRepository;
  activityLogs: ActivityLogRepository;
  integrations: IntegrationRepository;
}

import { boolean, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";

/** Millisecond precision, so a JavaScript Date survives a round trip exactly. */
const timestamptz = (name: string) => timestamp(name, { withTimezone: true, mode: "date", precision: 3 });

const entity = {
  id: uuid("id").primaryKey(),
  createdAt: timestamptz("created_at").notNull(),
  updatedAt: timestamptz("updated_at").notNull(),
};

export const users = pgTable("users", {
  ...entity,
  email: text("email").notNull().unique("users_email_key"),
  name: text("name").notNull(),
  passwordHash: text("password_hash").notNull(),
  role: text("role").notNull(),
  status: text("status").notNull(),
  lastLoginAt: timestamptz("last_login_at"),
});

export const sessions = pgTable(
  "sessions",
  {
    id: uuid("id").primaryKey(),
    tokenHash: text("token_hash").notNull().unique("sessions_token_hash_key"),
    userId: uuid("user_id").notNull(),
    userAgent: text("user_agent"),
    createdAt: timestamptz("created_at").notNull(),
    lastSeenAt: timestamptz("last_seen_at").notNull(),
    expiresAt: timestamptz("expires_at").notNull(),
  },
  (table) => [index("sessions_user_id_idx").on(table.userId), index("sessions_expires_at_idx").on(table.expiresAt)],
);

export const stations = pgTable("stations", {
  ...entity,
  name: text("name").notNull(),
  slug: text("slug").notNull().unique("stations_slug_key"),
  description: text("description"),
  timezone: text("timezone").notNull(),
  branding: jsonb("branding").notNull(),
  socialLinks: jsonb("social_links").notNull(),
});

const content = {
  ...entity,
  stationId: uuid("station_id").notNull(),
  title: text("title").notNull(),
  slug: text("slug").notNull(),
  body: text("body").notNull(),
  status: text("status").notNull(),
  publishedAt: timestamptz("published_at"),
  seo: jsonb("seo").notNull(),
};

const publishable = {
  authorId: uuid("author_id"),
  category: text("category"),
  featuredImageUrl: text("featured_image_url"),
};

export const news = pgTable("news", { ...content, ...publishable }, (table) => [
  uniqueIndex("news_station_slug_key").on(table.stationId, table.slug),
  index("news_listing_idx").on(table.stationId, table.status, table.publishedAt),
]);

export const articles = pgTable(
  "articles",
  { ...content, ...publishable, excerpt: text("excerpt"), tags: text("tags").array().notNull() },
  (table) => [
    uniqueIndex("articles_station_slug_key").on(table.stationId, table.slug),
    index("articles_listing_idx").on(table.stationId, table.status, table.publishedAt),
    index("articles_tags_idx").using("gin", table.tags),
  ],
);

export const pages = pgTable(
  "pages",
  { ...content, showInNavigation: boolean("show_in_navigation").notNull() },
  (table) => [
    uniqueIndex("pages_station_slug_key").on(table.stationId, table.slug),
    index("pages_listing_idx").on(table.stationId, table.status, table.publishedAt),
  ],
);

export const presenters = pgTable(
  "presenters",
  {
    ...entity,
    stationId: uuid("station_id").notNull(),
    userId: uuid("user_id"),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    photoUrl: text("photo_url"),
    bio: text("bio").notNull(),
    socialLinks: jsonb("social_links").notNull(),
    status: text("status").notNull(),
  },
  (table) => [uniqueIndex("presenters_station_slug_key").on(table.stationId, table.slug)],
);

export const shows = pgTable(
  "shows",
  {
    ...entity,
    stationId: uuid("station_id").notNull(),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    description: text("description").notNull(),
    artworkUrl: text("artwork_url"),
    presenterIds: text("presenter_ids").array().notNull(),
    timezone: text("timezone").notNull(),
    startDate: text("start_date").notNull(),
    startTime: text("start_time").notNull(),
    durationMinutes: integer("duration_minutes").notNull(),
    recurrence: jsonb("recurrence").notNull(),
    exceptions: jsonb("exceptions").notNull(),
    isSpecialEvent: boolean("is_special_event").notNull(),
    status: text("status").notNull(),
  },
  (table) => [
    uniqueIndex("shows_station_slug_key").on(table.stationId, table.slug),
    index("shows_status_idx").on(table.stationId, table.status),
  ],
);

export const applications = pgTable(
  "applications",
  {
    ...entity,
    stationId: uuid("station_id").notNull(),
    position: text("position").notNull(),
    applicantName: text("applicant_name").notNull(),
    applicantEmail: text("applicant_email").notNull(),
    answers: jsonb("answers").notNull(),
    status: text("status").notNull(),
    notes: jsonb("notes").notNull(),
  },
  (table) => [index("applications_listing_idx").on(table.stationId, table.status, table.createdAt)],
);

export const contactSubmissions = pgTable(
  "contact_submissions",
  {
    ...entity,
    stationId: uuid("station_id").notNull(),
    name: text("name").notNull(),
    email: text("email").notNull(),
    subject: text("subject"),
    message: text("message").notNull(),
    status: text("status").notNull(),
  },
  (table) => [index("contact_submissions_listing_idx").on(table.stationId, table.status, table.createdAt)],
);

export const listenerSamples = pgTable(
  "listener_samples",
  {
    id: uuid("id").primaryKey(),
    stationId: uuid("station_id").notNull(),
    listeners: integer("listeners").notNull(),
    createdAt: timestamptz("created_at").notNull(),
  },
  (table) => [index("listener_samples_station_idx").on(table.stationId, table.createdAt), index("listener_samples_created_idx").on(table.createdAt)],
);

export const trackPlays = pgTable(
  "track_plays",
  {
    id: uuid("id").primaryKey(),
    stationId: uuid("station_id").notNull(),
    trackKey: text("track_key").notNull(),
    title: text("title").notNull(),
    artist: text("artist").notNull(),
    art: text("art"),
    playedAt: timestamp("played_at", { withTimezone: true }).notNull(),
    isRequest: boolean("is_request").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("track_plays_moment_idx").on(table.stationId, table.playedAt), index("track_plays_key_idx").on(table.stationId, table.trackKey)],
);

export const stationRecords = pgTable(
  "station_records",
  {
    id: uuid("id").primaryKey(),
    stationId: uuid("station_id").notNull(),
    kind: text("kind").notNull(),
    parentId: uuid("parent_id"),
    uniqueKey: text("unique_key"),
    value: text("value"),
    status: text("status").notNull(),
    data: jsonb("data").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("station_records_kind_idx").on(table.stationId, table.kind, table.status, table.createdAt), index("station_records_parent_idx").on(table.stationId, table.parentId, table.value)],
);

export const trackLikes = pgTable(
  "track_likes",
  {
    id: uuid("id").primaryKey(),
    stationId: uuid("station_id").notNull(),
    trackKey: text("track_key").notNull(),
    voter: text("voter").notNull(),
    title: text("title").notNull(),
    artist: text("artist").notNull(),
    art: text("art"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("track_likes_voter_idx").on(table.stationId, table.trackKey, table.voter), index("track_likes_track_idx").on(table.stationId, table.trackKey)],
);

export const mediaAssets = pgTable(
  "media_assets",
  {
    ...entity,
    stationId: uuid("station_id").notNull(),
    uploadedBy: uuid("uploaded_by"),
    fileName: text("file_name").notNull(),
    storedName: text("stored_name").notNull(),
    mimeType: text("mime_type").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
  },
  (table) => [index("media_assets_station_idx").on(table.stationId, table.createdAt)],
);

export const settings = pgTable(
  "settings",
  {
    ...entity,
    scope: text("scope").notNull(),
    key: text("key").notNull(),
    value: jsonb("value").notNull(),
  },
  (table) => [uniqueIndex("settings_scope_key_key").on(table.scope, table.key)],
);

export const activityLogs = pgTable(
  "activity_logs",
  {
    id: uuid("id").primaryKey(),
    stationId: uuid("station_id"),
    actorId: uuid("actor_id"),
    action: text("action").notNull(),
    entityType: text("entity_type"),
    entityId: text("entity_id"),
    summary: text("summary").notNull(),
    createdAt: timestamptz("created_at").notNull(),
  },
  (table) => [index("activity_logs_station_idx").on(table.stationId, table.createdAt)],
);

export const integrations = pgTable(
  "integrations",
  {
    ...entity,
    stationId: uuid("station_id").notNull(),
    type: text("type").notNull(),
    config: jsonb("config").notNull(),
    secret: text("secret"),
    status: text("status").notNull(),
    lastCheckedAt: timestamptz("last_checked_at"),
  },
  (table) => [uniqueIndex("integrations_station_type_key").on(table.stationId, table.type)],
);

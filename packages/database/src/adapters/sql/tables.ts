import { UNIQUE_KEY_LENGTH } from "../../schemas/community";
import type { ColumnType, SqlDialect } from "./driver";

export interface Column {
  name: string;
  type: ColumnType;
  length?: number;
  nullable?: boolean;
}

export interface Index {
  name: string;
  columns: string[];
  unique?: boolean;
}

export interface Table {
  name: string;
  columns: Record<string, Column>;
  indexes: Index[];
}

const id = (name: string): Column => ({ name, type: "id" });
const key = (name: string, length: number): Column => ({ name, type: "key", length });
const text = (name: string): Column => ({ name, type: "text" });
const integer = (name: string): Column => ({ name, type: "integer" });
const flag = (name: string): Column => ({ name, type: "boolean" });
const date = (name: string): Column => ({ name, type: "date" });
const json = (name: string): Column => ({ name, type: "json" });
const list = (name: string): Column => ({ name, type: "list" });
const optional = (column: Column): Column => ({ ...column, nullable: true });

const entity = { id: id("id"), createdAt: date("created_at"), updatedAt: date("updated_at") };

const unique = (name: string, ...columns: string[]): Index => ({ name, columns, unique: true });
const index = (name: string, ...columns: string[]): Index => ({ name, columns });

const content = {
  ...entity,
  stationId: id("station_id"),
  title: text("title"),
  slug: key("slug", 120),
  body: text("body"),
  status: key("status", 40),
  publishedAt: optional(date("published_at")),
  seo: json("seo"),
};

const publishable = { authorId: optional(id("author_id")), category: optional(text("category")), featuredImageUrl: optional(text("featured_image_url")) };

const contentIndexes = (name: string) => [unique(`${name}_station_slug_key`, "station_id", "slug"), index(`${name}_listing_idx`, "station_id", "status", "published_at")];

/** One definition for all three engines. Only key columns have a length, because MySQL can only index those. */
export const tables = {
  users: {
    name: "users",
    columns: {
      ...entity,
      email: key("email", 254),
      name: text("name"),
      passwordHash: text("password_hash"),
      role: key("role", 40),
      status: key("status", 40),
      lastLoginAt: optional(date("last_login_at")),
    },
    indexes: [unique("users_email_key", "email")],
  },
  sessions: {
    name: "sessions",
    columns: {
      id: id("id"),
      tokenHash: key("token_hash", 64),
      userId: id("user_id"),
      userAgent: optional(text("user_agent")),
      createdAt: date("created_at"),
      lastSeenAt: date("last_seen_at"),
      expiresAt: date("expires_at"),
    },
    indexes: [unique("sessions_token_hash_key", "token_hash"), index("sessions_user_id_idx", "user_id"), index("sessions_expires_at_idx", "expires_at")],
  },
  stations: {
    name: "stations",
    columns: {
      ...entity,
      name: text("name"),
      slug: key("slug", 120),
      description: optional(text("description")),
      timezone: text("timezone"),
      branding: json("branding"),
      socialLinks: json("social_links"),
    },
    indexes: [unique("stations_slug_key", "slug")],
  },
  news: { name: "news", columns: { ...content, ...publishable }, indexes: contentIndexes("news") },
  articles: { name: "articles", columns: { ...content, ...publishable, excerpt: optional(text("excerpt")), tags: list("tags") }, indexes: contentIndexes("articles") },
  pages: { name: "pages", columns: { ...content, showInNavigation: flag("show_in_navigation") }, indexes: contentIndexes("pages") },
  presenters: {
    name: "presenters",
    columns: {
      ...entity,
      stationId: id("station_id"),
      userId: optional(id("user_id")),
      name: text("name"),
      slug: key("slug", 120),
      photoUrl: optional(text("photo_url")),
      bio: text("bio"),
      socialLinks: json("social_links"),
      status: key("status", 40),
    },
    indexes: [unique("presenters_station_slug_key", "station_id", "slug")],
  },
  shows: {
    name: "shows",
    columns: {
      ...entity,
      stationId: id("station_id"),
      name: text("name"),
      slug: key("slug", 120),
      description: text("description"),
      artworkUrl: optional(text("artwork_url")),
      presenterIds: list("presenter_ids"),
      timezone: text("timezone"),
      startDate: text("start_date"),
      startTime: text("start_time"),
      durationMinutes: integer("duration_minutes"),
      recurrence: json("recurrence"),
      exceptions: json("exceptions"),
      isSpecialEvent: flag("is_special_event"),
      status: key("status", 40),
    },
    indexes: [unique("shows_station_slug_key", "station_id", "slug"), index("shows_status_idx", "station_id", "status")],
  },
  applications: {
    name: "applications",
    columns: {
      ...entity,
      stationId: id("station_id"),
      position: text("position"),
      applicantName: text("applicant_name"),
      applicantEmail: text("applicant_email"),
      answers: json("answers"),
      status: key("status", 40),
      notes: json("notes"),
    },
    indexes: [index("applications_listing_idx", "station_id", "status", "created_at")],
  },
  contactSubmissions: {
    name: "contact_submissions",
    columns: {
      ...entity,
      stationId: id("station_id"),
      name: text("name"),
      email: text("email"),
      subject: optional(text("subject")),
      message: text("message"),
      status: key("status", 40),
    },
    indexes: [index("contact_submissions_listing_idx", "station_id", "status", "created_at")],
  },
  listenerSamples: {
    name: "listener_samples",
    columns: { id: id("id"), stationId: id("station_id"), listeners: integer("listeners"), createdAt: date("created_at") },
    indexes: [index("listener_samples_station_idx", "station_id", "created_at"), index("listener_samples_created_idx", "created_at")],
  },
  trackPlays: {
    name: "track_plays",
    columns: {
      id: id("id"),
      stationId: id("station_id"),
      trackKey: key("track_key", 64),
      title: text("title"),
      artist: text("artist"),
      art: optional(text("art")),
      playedAt: date("played_at"),
      isRequest: flag("is_request"),
      createdAt: date("created_at"),
    },
    indexes: [unique("track_plays_moment_idx", "station_id", "played_at"), index("track_plays_key_idx", "station_id", "track_key")],
  },
  stationRecords: {
    name: "station_records",
    columns: {
      ...entity,
      stationId: id("station_id"),
      kind: key("kind", 40),
      parentId: optional(id("parent_id")),
      uniqueKey: optional(key("unique_key", UNIQUE_KEY_LENGTH)),
      value: optional(key("value", 200)),
      status: key("status", 40),
      data: json("data"),
    },
    indexes: [
      // Every engine here lets a unique index hold many NULLs, so records without a key never clash.
      unique("station_records_unique_idx", "station_id", "kind", "unique_key"),
      index("station_records_kind_idx", "station_id", "kind", "status", "created_at"),
      index("station_records_parent_idx", "station_id", "parent_id", "value"),
    ],
  },
  trackLikes: {
    name: "track_likes",
    columns: {
      id: id("id"),
      stationId: id("station_id"),
      trackKey: key("track_key", 64),
      voter: key("voter", 64),
      title: text("title"),
      artist: text("artist"),
      art: optional(text("art")),
      createdAt: date("created_at"),
    },
    indexes: [unique("track_likes_voter_idx", "station_id", "track_key", "voter"), index("track_likes_track_idx", "station_id", "track_key")],
  },
  mediaAssets: {
    name: "media_assets",
    columns: {
      ...entity,
      stationId: id("station_id"),
      uploadedBy: optional(id("uploaded_by")),
      fileName: text("file_name"),
      storedName: text("stored_name"),
      mimeType: text("mime_type"),
      sizeBytes: integer("size_bytes"),
    },
    indexes: [index("media_assets_station_idx", "station_id", "created_at")],
  },
  settings: {
    name: "settings",
    columns: { ...entity, scope: key("scope", 64), key: key("key", 120), value: json("value") },
    indexes: [unique("settings_scope_key_key", "scope", "key")],
  },
  activityLogs: {
    name: "activity_logs",
    columns: {
      id: id("id"),
      stationId: optional(id("station_id")),
      actorId: optional(id("actor_id")),
      action: text("action"),
      entityType: optional(text("entity_type")),
      entityId: optional(text("entity_id")),
      summary: text("summary"),
      createdAt: date("created_at"),
    },
    indexes: [index("activity_logs_station_idx", "station_id", "created_at")],
  },
  integrations: {
    name: "integrations",
    columns: {
      ...entity,
      stationId: id("station_id"),
      type: key("type", 40),
      config: json("config"),
      secret: optional(text("secret")),
      status: key("status", 40),
      lastCheckedAt: optional(date("last_checked_at")),
    },
    indexes: [unique("integrations_station_type_key", "station_id", "type")],
  },
} satisfies Record<string, Table>;

/** The statements that create a table and its indexes. Each is safe to run twice. */
export function createTableStatements(table: Table, dialect: SqlDialect): string[] {
  const { quote } = dialect;
  const columns = Object.values(table.columns).map((column) => {
    const primary = column.name === "id" ? " PRIMARY KEY" : "";
    return `${quote(column.name)} ${dialect.columnType(column.type, column.length)}${column.nullable ? "" : " NOT NULL"}${primary}`;
  });
  const names = (item: Index) => item.columns.map(quote).join(", ");

  if (dialect.indexesInTable) {
    const keys = table.indexes.map((item) => `${item.unique ? "UNIQUE " : ""}KEY ${quote(item.name)} (${names(item)})`);
    return [`CREATE TABLE IF NOT EXISTS ${quote(table.name)} (${[...columns, ...keys].join(", ")}) ${dialect.tableOptions}`];
  }
  return [
    `CREATE TABLE IF NOT EXISTS ${quote(table.name)} (${columns.join(", ")}) ${dialect.tableOptions}`,
    ...table.indexes.map((item) => `CREATE ${item.unique ? "UNIQUE " : ""}INDEX IF NOT EXISTS ${quote(item.name)} ON ${quote(table.name)} (${names(item)})`),
  ];
}

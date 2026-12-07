import { STATION_TABLE_SCHEMAS, type DatabaseAdapter, type RecordKind, type Setting, type Station, type StationTable, type User } from "@auvyra/database";
import { z } from "zod";
import { can } from "../auth/permissions";
import { SITE_DRAFT_KEY } from "../site-config";
import { detectImageType, MAX_UPLOAD_BYTES, readStored, saveStored } from "./media";
import { clearLiveHosts } from "./live-host";

const FORMAT = "auvyra-station-export";
const VERSION = 2;

export type ExportScope = "website" | "everything";

const WEBSITE_TABLES: StationTable[] = ["news", "articles", "pages", "presenters", "shows", "mediaAssets", "records"];
const LISTENER_TABLES: StationTable[] = ["applications", "contactSubmissions", "trackPlays", "trackLikes", "listenerSamples"];

/** What staff made. Safe to hand around, because no listener's details are in it. */
const WEBSITE_KINDS: RecordKind[] = ["poll", "competition", "event", "campaign"];
/** What listeners and the team made. Sessions, sign-in links, alerts, the chat and the mail queue never move. */
const LISTENER_KINDS: RecordKind[] = ["poll_vote", "shoutout", "comment", "competition_entry", "subscriber", "listener", "favorite", "notice", "post_views"];

const SETTINGS_MOVED = ["site.config", "site.history", "system.config", "applications.config", "site.seasonal", "site.announcements", "app.config"];

/**
 * Settings that go with the data, not the design: the DJ names linked to presenters, which say whose
 * photo shows while they're live. They move whenever presenters do, and add to what is already there.
 */
const SETTINGS_WITH_DATA = ["live.djNames"];

const DATE_FIELDS = new Set(["createdAt", "updatedAt", "publishedAt", "playedAt"]);

/** Base64 adds a third, and one file has to fit in a single string on the way back in. */
const MOST_MEDIA_BYTES = 350 * 1024 * 1024;

async function everyRow(db: DatabaseAdapter, table: StationTable, stationId: string) {
  const rows: Record<string, unknown>[] = [];
  for (let page = 1; ; page += 1) {
    const result = await db.transfer.read(table, stationId, page);
    rows.push(...result.rows);
    if (!result.hasMore) return rows;
  }
}


/**
 * A listener account's password never leaves, even as a hash: the account moves, and its listener sets
 * a new password with "Forgot password". The same goes for a file coming in, which could carry a hash
 * chosen by whoever made it.
 */
function withoutPassword(row: Record<string, unknown>): Record<string, unknown> {
  if (row.kind !== "listener" || !row.data || typeof row.data !== "object") return row;
  return { ...row, data: { ...(row.data as Record<string, unknown>), passwordHash: "" } };
}

/**
 * One file with everything a station needs on another server or database engine.
 * Team accounts, sign-in sessions, API keys, email passwords and listeners' passwords never leave.
 */
export async function buildStationExport(db: DatabaseAdapter, station: Station, scope: ExportScope, appUrl: string) {
  const kinds = scope === "everything" ? [...WEBSITE_KINDS, ...LISTENER_KINDS] : WEBSITE_KINDS;
  const names = scope === "everything" ? [...WEBSITE_TABLES, ...LISTENER_TABLES] : WEBSITE_TABLES;
  const tables: Partial<Record<StationTable, Record<string, unknown>[]>> = {};
  for (const table of names) {
    const rows = await everyRow(db, table, station.id);
    tables[table] = table === "records" ? rows.filter((row) => kinds.includes(row.kind as RecordKind)).map(withoutPassword) : rows;
  }

  const settings: Record<string, unknown> = {};
  for (const key of [...SETTINGS_MOVED, ...SETTINGS_WITH_DATA]) {
    const saved = await db.settings.get(station.id, key);
    if (saved) settings[key] = saved.value;
  }

  const media: { storedName: string; data: string }[] = [];
  let mediaBytes = 0;
  let mediaLeftOut = 0;
  for (const asset of tables.mediaAssets ?? []) {
    const storedName = String(asset.storedName);
    // From the server or the station's S3-compatible storage, wherever the picture is kept.
    const bytes = await readStored(db, station.id, storedName).catch(() => null);
    if (!bytes) continue;
    if (mediaBytes + bytes.byteLength > MOST_MEDIA_BYTES) {
      mediaLeftOut += 1;
      continue;
    }
    mediaBytes += bytes.byteLength;
    media.push({ storedName, data: bytes.toString("base64") });
  }

  return {
    format: FORMAT,
    version: VERSION,
    scope,
    exportedAt: new Date().toISOString(),
    appUrl,
    station: { name: station.name, description: station.description, timezone: station.timezone, branding: station.branding, socialLinks: station.socialLinks },
    settings,
    tables,
    media,
    mediaLeftOut,
  };
}

const fileSchema = z.object({
  format: z.literal(FORMAT),
  version: z.literal(VERSION),
  scope: z.enum(["website", "everything"]),
  exportedAt: z.string(),
  appUrl: z.string(),
  station: z.object({
    name: z.string().min(1).max(120),
    description: z.string().nullable(),
    timezone: z.string(),
    branding: z.record(z.string(), z.unknown()),
    socialLinks: z.array(z.unknown()),
  }),
  settings: z.record(z.string(), z.unknown()),
  tables: z.record(z.string(), z.array(z.record(z.string(), z.unknown()))),
  media: z.array(z.object({ storedName: z.string(), data: z.string() })),
  mediaLeftOut: z.number().default(0),
});

/** Files made before this format had their tables at the top level and no media. */
const legacySchema = z.object({
  exportedAt: z.string(),
  station: z.object({ name: z.string().min(1).max(120), description: z.string().nullable(), branding: z.record(z.string(), z.unknown()) }),
  siteConfig: z.unknown(),
  news: z.array(z.record(z.string(), z.unknown())),
  articles: z.array(z.record(z.string(), z.unknown())),
  pages: z.array(z.record(z.string(), z.unknown())),
  presenters: z.array(z.record(z.string(), z.unknown())),
  shows: z.array(z.record(z.string(), z.unknown())),
});

export type StationFile = z.infer<typeof fileSchema>;

function readFormat(json: unknown): StationFile | null {
  const current = fileSchema.safeParse(json);
  if (current.success) return current.data;
  const legacy = legacySchema.safeParse(json);
  if (!legacy.success) return null;
  const { exportedAt, station, siteConfig, news, articles, pages, presenters, shows } = legacy.data;
  return {
    format: FORMAT,
    version: VERSION,
    scope: "website",
    exportedAt,
    appUrl: "",
    station: { ...station, timezone: "", socialLinks: [] },
    settings: { "site.config": siteConfig },
    tables: { news, articles, pages, presenters, shows },
    media: [],
    mediaLeftOut: 0,
  };
}

/** JSON has no date type, so dates come back from the file as text. */
function reviveDates(row: Record<string, unknown>): Record<string, unknown> {
  const revived = Object.fromEntries(Object.entries(row).map(([key, value]) => [key, DATE_FIELDS.has(key) && typeof value === "string" ? new Date(value) : value]));
  if (Array.isArray(revived.notes)) revived.notes = revived.notes.map((note: Record<string, unknown>) => ({ ...note, createdAt: new Date(String(note.createdAt)) }));
  return revived;
}

const tableNames = Object.keys(STATION_TABLE_SCHEMAS) as StationTable[];

export interface ImportSummary {
  stationName: string;
  exportedAt: string;
  scope: ExportScope;
  /** Rows in the file that could be read, per table. */
  counts: Partial<Record<StationTable, number>>;
  images: number;
  /** Image files too big to fit in one export, which have to be copied by hand. */
  imagesLeftOut: number;
  /** Rows that would be left out because they do not match what this version expects. */
  invalid: number;
}

/**
 * Only what an export of the same kind would hold comes in. A file is made by someone else, and could
 * otherwise carry sessions, sign-in links or queued emails, which a real export never has: an email
 * in the queue would be sent from this station's own address within a minute.
 */
function prepare(file: StationFile, stationId: string) {
  const rows: Partial<Record<StationTable, Record<string, unknown>[]>> = {};
  const tables = file.scope === "everything" ? [...WEBSITE_TABLES, ...LISTENER_TABLES] : WEBSITE_TABLES;
  const kinds = file.scope === "everything" ? [...WEBSITE_KINDS, ...LISTENER_KINDS] : WEBSITE_KINDS;
  let invalid = 0;
  for (const table of tableNames) {
    const incoming = file.tables[table];
    if (!incoming) continue;
    if (!tables.includes(table)) {
      invalid += incoming.length;
      continue;
    }
    rows[table] = incoming.flatMap((row) => {
      if (table === "records" && !kinds.includes(row.kind as RecordKind)) {
        invalid += 1;
        return [];
      }
      row = table === "records" ? withoutPassword(row) : row;
      const parsed = STATION_TABLE_SCHEMAS[table].safeParse(reviveDates({ ...row, stationId }));
      if (!parsed.success) invalid += 1;
      return parsed.success ? [parsed.data as Record<string, unknown>] : [];
    });
  }
  return { rows, invalid };
}

function summarize(file: StationFile, rows: ReturnType<typeof prepare>): ImportSummary {
  return {
    stationName: file.station.name,
    exportedAt: file.exportedAt,
    scope: file.scope,
    counts: Object.fromEntries(Object.entries(rows.rows).map(([table, list]) => [table, list.length])),
    images: file.media.length,
    imagesLeftOut: file.mediaLeftOut,
    invalid: rows.invalid,
  };
}

/** Reads the upload. Addresses of images on the old server are rewritten to this one first. */
export function parseStationFile(text: string, appUrl: string): StationFile | null {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return null;
  }
  const file = readFormat(json);
  const from = file?.appUrl.replace(/\/$/, "");
  const to = appUrl.replace(/\/$/, "");
  if (!file || !from || from === to) return file;
  return readFormat(JSON.parse(text.replaceAll(`${JSON.stringify(from).slice(1, -1)}/media/`, () => `${to}/media/`)));
}

export async function previewImport(file: StationFile, stationId: string): Promise<ImportSummary> {
  return summarize(file, prepare(file, stationId));
}

async function restoreImages(db: DatabaseAdapter, file: StationFile, rows: Record<string, unknown>[]) {
  const known = new Map(rows.map((row) => [String(row.storedName), String(row.stationId)]));
  for (const { storedName, data } of file.media) {
    // Only a name that passed the database schema, which refuses anything like a path.
    const stationId = known.get(storedName);
    if (!stationId) continue;
    const bytes = Buffer.from(data, "base64");
    const type = bytes.byteLength <= MAX_UPLOAD_BYTES ? detectImageType(bytes) : null;
    if (!type) continue;
    // Into the station's S3-compatible storage when its Media Library uses it, or onto the server.
    await saveStored(db, stationId, storedName, bytes, type.mimeType).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "EEXIST") throw error;
    });
  }
}

export interface ImportResult extends ImportSummary {
  added: Partial<Record<StationTable, number>>;
}

interface Context {
  db: DatabaseAdapter;
  user: User;
  station: Station;
}

/**
 * Adds a file's data to this station, skipping anything already here, so running
 * it twice changes nothing. Team accounts stay as they are.
 */
export async function importStation({ db, user, station }: Context, file: StationFile, options: { applyDesign: boolean }): Promise<ImportResult | null> {
  if (!can(user.role, "system.manage")) return null;
  const prepared = prepare(file, station.id);
  const added: Partial<Record<StationTable, number>> = {};
  if (prepared.rows.mediaAssets) await restoreImages(db, file, prepared.rows.mediaAssets);
  for (const table of tableNames) {
    const rows = prepared.rows[table];
    if (rows) added[table] = await db.transfer.write(table, rows);
  }

  for (const key of SETTINGS_WITH_DATA) {
    const moved = file.settings[key];
    if (!moved || typeof moved !== "object" || Array.isArray(moved)) continue;
    const here = (await db.settings.get(station.id, key))?.value;
    await db.settings.set(station.id, key, { ...moved, ...(here && typeof here === "object" && !Array.isArray(here) ? here : {}) } as Setting["value"]);
  }
  clearLiveHosts();

  if (options.applyDesign) {
    const { name, description, timezone, branding, socialLinks } = file.station;
    await db.stations.update(station.id, { name, description, branding: { ...station.branding, ...branding } as Station["branding"], socialLinks: socialLinks as Station["socialLinks"], ...(timezone ? { timezone } : {}) });
    for (const key of SETTINGS_MOVED) {
      if (key in file.settings) await db.settings.set(station.id, key, file.settings[key] as Setting["value"]);
    }
    // An old draft would open in the Site Builder, and could overwrite this on publishing.
    await db.settings.delete(station.id, SITE_DRAFT_KEY);
  }

  await db.activityLogs.record({ stationId: station.id, actorId: user.id, action: "system.imported", summary: `${user.name} imported data from ${file.station.name}` });
  return { ...summarize(file, prepared), added };
}

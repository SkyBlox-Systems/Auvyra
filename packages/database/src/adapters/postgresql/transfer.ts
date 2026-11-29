import { eq } from "drizzle-orm";
import type { AnyPgColumn, AnyPgTable } from "drizzle-orm/pg-core";
import type { StationTransfer } from "../../interfaces/adapter";
import { STATION_TABLE_SCHEMAS, type StationTable } from "../../schemas";
import type { Database } from "./base-repository";
import * as tables from "./schema";

type Source = AnyPgTable & { id: AnyPgColumn; stationId: AnyPgColumn };

const SOURCES: Record<StationTable, Source> = {
  news: tables.news,
  articles: tables.articles,
  pages: tables.pages,
  presenters: tables.presenters,
  shows: tables.shows,
  applications: tables.applications,
  contactSubmissions: tables.contactSubmissions,
  records: tables.stationRecords,
  trackPlays: tables.trackPlays,
  trackLikes: tables.trackLikes,
  listenerSamples: tables.listenerSamples,
  mediaAssets: tables.mediaAssets,
};

const PAGE = 500;

export function createPostgresTransfer(db: Database): StationTransfer {
  const toRow = (table: StationTable, row: Record<string, unknown>) => {
    // JSONB has no date type, so note timestamps are stored as ISO strings.
    const revived = table === "applications" ? { ...row, notes: (row.notes as { createdAt: string }[]).map((note) => ({ ...note, createdAt: new Date(note.createdAt) })) } : row;
    return STATION_TABLE_SCHEMAS[table].parse(revived) as Record<string, unknown>;
  };

  return {
    async read(table, stationId, page) {
      const source = SOURCES[table];
      const rows = await db
        .select()
        .from(source)
        .where(eq(source.stationId, stationId))
        .orderBy(source.id)
        .limit(PAGE + 1)
        .offset((page - 1) * PAGE);
      return { rows: rows.slice(0, PAGE).map((row) => toRow(table, row as Record<string, unknown>)), hasMore: rows.length > PAGE };
    },

    async write(table, rows) {
      if (rows.length === 0) return 0;
      const source = SOURCES[table];
      const values = rows.map((row) => STATION_TABLE_SCHEMAS[table].parse(row));
      let added = 0;
      for (let start = 0; start < values.length; start += PAGE) {
        const batch = values.slice(start, start + PAGE);
        added += (await db.insert(source).values(batch as never).onConflictDoNothing().returning({ id: source.id })).length;
      }
      return added;
    },
  };
}

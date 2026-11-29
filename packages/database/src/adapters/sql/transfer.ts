import type { StationTransfer } from "../../interfaces/adapter";
import { STATION_TABLE_SCHEMAS, type StationTable } from "../../schemas";
import { and, TableColumns } from "./base-repository";
import type { SqlDriver, SqlRow } from "./driver";
import { tables, type Table } from "./tables";

const SOURCES: Record<StationTable, Table> = {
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

export function createSqlTransfer(driver: SqlDriver): StationTransfer {
  const access = (table: StationTable) => new TableColumns(SOURCES[table], driver);

  const toRow = (table: StationTable, row: SqlRow) => {
    const fields = access(table).decode(row);
    // JSON has no date type, so note timestamps are stored as ISO strings.
    if (table === "applications") fields.notes = (fields.notes as { createdAt: string }[]).map((note) => ({ ...note, createdAt: new Date(note.createdAt) }));
    return STATION_TABLE_SCHEMAS[table].parse(fields) as Record<string, unknown>;
  };

  return {
    async read(table, stationId, page) {
      const columns = access(table);
      const where = columns.where(and(columns.eq("stationId", stationId)));
      const rows = await driver.all(`SELECT * FROM ${columns.name}${where.text} ORDER BY ${columns.quoted("id")} ASC LIMIT ${PAGE + 1} OFFSET ${(page - 1) * PAGE}`, where.params);
      return { rows: rows.slice(0, PAGE).map((row) => toRow(table, row)), hasMore: rows.length > PAGE };
    },

    async write(table, rows) {
      const columns = access(table);
      const parsed = rows.map((row) => STATION_TABLE_SCHEMAS[table].parse(row) as Record<string, unknown>);
      return driver.transaction(async (transaction) => {
        let added = 0;
        for (const row of parsed) {
          const names = Object.keys(row).filter((field) => row[field] !== undefined);
          const statement = `${driver.dialect.insertSkippingDuplicates} ${columns.name} (${names.map((field) => columns.quoted(field)).join(", ")}) VALUES (${names.map(() => "?").join(", ")})`;
          added += await transaction.run(statement, names.map((field) => columns.encode(field, row[field])));
        }
        return added;
      });
    },
  };
}

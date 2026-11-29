import { MongoBulkWriteError, type Db } from "mongodb";
import type { StationTransfer } from "../../interfaces/adapter";
import { STATION_TABLE_SCHEMAS, type StationTable } from "../../schemas";
import type { StoredDocument } from "./base-repository";

const COLLECTIONS: Record<StationTable, string> = {
  news: "news",
  articles: "articles",
  pages: "pages",
  presenters: "presenters",
  shows: "shows",
  applications: "applications",
  contactSubmissions: "contact_submissions",
  records: "station_records",
  trackPlays: "track_plays",
  trackLikes: "track_likes",
  listenerSamples: "listener_samples",
  mediaAssets: "media_assets",
};

const PAGE = 500;

export function createMongoTransfer(db: Db): StationTransfer {
  return {
    async read(table, stationId, page) {
      const documents = await db
        .collection<StoredDocument>(COLLECTIONS[table])
        .find({ stationId })
        .sort({ _id: 1 })
        .skip((page - 1) * PAGE)
        .limit(PAGE + 1)
        .toArray();
      const rows = documents.slice(0, PAGE).map(({ _id, ...fields }) => STATION_TABLE_SCHEMAS[table].parse({ id: _id, ...fields }) as Record<string, unknown>);
      return { rows, hasMore: documents.length > PAGE };
    },

    async write(table, rows) {
      if (rows.length === 0) return 0;
      const documents = rows.map((row) => {
        const { id, ...fields } = STATION_TABLE_SCHEMAS[table].parse(row) as Record<string, unknown> & { id: string };
        return { _id: id, ...fields };
      });
      try {
        return (await db.collection<StoredDocument>(COLLECTIONS[table]).insertMany(documents, { ordered: false })).insertedCount;
      } catch (error) {
        // Unordered, so everything that could go in has. Clashing rows are the only ones missing.
        if (error instanceof MongoBulkWriteError && error.code === 11000) return error.insertedCount;
        throw error;
      }
    },
  };
}

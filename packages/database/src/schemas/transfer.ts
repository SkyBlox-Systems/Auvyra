import type { z } from "zod";
import { stationRecordSchema, trackPlaySchema } from "./community";
import { articleSchema, newsSchema, pageSchema } from "./content";
import { listenerSampleSchema, mediaAssetSchema, trackLikeSchema } from "./insights";
import { applicationSchema, presenterSchema, showSchema } from "./radio";
import { contactSubmissionSchema } from "./system";

/** Everything that belongs to a station and can move with it. Accounts and credentials stay behind. */
export const STATION_TABLE_SCHEMAS = {
  news: newsSchema,
  articles: articleSchema,
  pages: pageSchema,
  presenters: presenterSchema,
  shows: showSchema,
  applications: applicationSchema,
  contactSubmissions: contactSubmissionSchema,
  records: stationRecordSchema,
  trackPlays: trackPlaySchema,
  trackLikes: trackLikeSchema,
  listenerSamples: listenerSampleSchema,
  mediaAssets: mediaAssetSchema,
} satisfies Record<string, z.ZodType>;

export type StationTable = keyof typeof STATION_TABLE_SCHEMAS;

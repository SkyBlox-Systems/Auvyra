import { z } from "zod";
import { entityFields, idSchema } from "./common";

export const recordKindSchema = z.enum([
  "poll",
  "poll_vote",
  "shoutout",
  "competition",
  "competition_entry",
  "event",
  "subscriber",
  "comment",
  "campaign",
  "email",
  "notification",
  "listener",
  "listener_session",
  "listener_token",
  "favorite",
  "chat_message",
  "chat_mute",
  "announced",
  "post_views",
  "notice",
  /** A phone with the Auvyra app, and what it wants notifications about. */
  "app_device",
]);

/**
 * Everything listeners and staff create together. These features share one store,
 * so a new one needs no migration on any engine. Each feature validates `data`
 * with its own schema, in `apps/web/lib/services/community.ts`.
 */
/** Room for an ID, a separator and the longest email address. */
export const UNIQUE_KEY_LENGTH = 300;

export const stationRecordSchema = z.object({
  ...entityFields,
  stationId: idSchema,
  kind: recordKindSchema,
  /** The record this one belongs to, such as the poll a vote was cast in. */
  parentId: idSchema.nullable(),
  /** Refuses a second record with the same key, which is how a vote stays one vote. */
  uniqueKey: z.string().min(1).max(UNIQUE_KEY_LENGTH).nullable(),
  /** A short field that can be filtered and counted, such as a poll option or a slug. */
  value: z.string().max(200).nullable(),
  status: z.string().min(1).max(40),
  data: z.record(z.string(), z.json()),
});

export const createStationRecordSchema = stationRecordSchema.omit({ id: true, createdAt: true, updatedAt: true }).extend({
  parentId: idSchema.nullable().default(null),
  uniqueKey: z.string().min(1).max(UNIQUE_KEY_LENGTH).nullable().default(null),
  value: z.string().max(200).nullable().default(null),
  data: z.record(z.string(), z.json()).default({}),
});

export const updateStationRecordSchema = stationRecordSchema.pick({ value: true, status: true, data: true }).partial();

export const stationRecordFilterSchema = z.object({
  stationId: idSchema,
  kind: recordKindSchema,
  parentId: idSchema.optional(),
  status: z.string().max(40).optional(),
  value: z.string().max(200).optional(),
});

/** One song going out, in Auvyra's own log. AzuraCast's public history only keeps the last few. */
export const trackPlaySchema = z.object({
  id: idSchema,
  stationId: idSchema,
  trackKey: z.string().min(1).max(64),
  title: z.string().min(1).max(300),
  artist: z.string().max(300),
  art: z.string().max(2048).nullable(),
  playedAt: z.date(),
  isRequest: z.boolean(),
  createdAt: z.date(),
});
export const createTrackPlaySchema = trackPlaySchema.omit({ id: true, createdAt: true });
export const trackPlayFilterSchema = z.object({
  stationId: idSchema,
  from: z.date().optional(),
  to: z.date().optional(),
  /** Case-insensitive match anywhere in the title or artist. Treated as plain text. */
  search: z.string().trim().max(120).optional(),
});

export interface PlayedTrack {
  trackKey: string;
  title: string;
  artist: string;
  art: string | null;
  plays: number;
}

export interface PlayedArtist {
  artist: string;
  plays: number;
}

export interface ValueCount {
  value: string;
  count: number;
}

export type RecordKind = z.infer<typeof recordKindSchema>;
export type StationRecord = z.infer<typeof stationRecordSchema>;
export type CreateStationRecord = z.input<typeof createStationRecordSchema>;
export type UpdateStationRecord = z.input<typeof updateStationRecordSchema>;
export type StationRecordFilter = z.input<typeof stationRecordFilterSchema>;
export type TrackPlay = z.infer<typeof trackPlaySchema>;
export type CreateTrackPlay = z.input<typeof createTrackPlaySchema>;
export type TrackPlayFilter = z.input<typeof trackPlayFilterSchema>;

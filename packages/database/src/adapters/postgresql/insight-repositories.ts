import { and, asc, count, desc, eq, gte, ilike, lt, lte, max, or, sql, sum, type SQL } from "drizzle-orm";
import { isConflictError } from "../../errors";
import type { ListenerSampleRepository, MediaAssetRepository, Paginated, StationRecordRepository, TrackLikeRepository, TrackPlayRepository } from "../../interfaces/repositories";
import {
  createListenerSampleSchema,
  createMediaAssetSchema,
  createStationRecordSchema,
  createTrackLikeSchema,
  createTrackPlaySchema,
  idSchema,
  listenerSampleFilterSchema,
  listenerSampleSchema,
  mediaAssetSchema,
  stationRecordFilterSchema,
  stationRecordSchema,
  trackLikeSchema,
  trackPlayFilterSchema,
  trackPlaySchema,
  updateStationRecordSchema,
  type CreateListenerSample,
  type CreateMediaAsset,
  type CreateStationRecord,
  type CreateTrackLike,
  type CreateTrackPlay,
  type ListenerSample,
  type ListenerSampleFilter,
  type MediaAsset,
  type PageQuery,
  type PlayedArtist,
  type PlayedTrack,
  type RecordKind,
  type StationRecord,
  type StationRecordFilter,
  type TopTrack,
  type TrackLike,
  type TrackPlay,
  type TrackPlayFilter,
  type UpdateStationRecord,
  type ValueCount,
} from "../../schemas";
import { escapeLike, PostgresRepository, type Database } from "./base-repository";
import * as tables from "./schema";

const MAX_SAMPLES = 10_000;

export class PostgresListenerSampleRepository extends PostgresRepository<ListenerSample> implements ListenerSampleRepository {
  constructor(db: Database) {
    super(db, tables.listenerSamples, "ListenerSample", listenerSampleSchema);
  }

  async record(input: CreateListenerSample): Promise<ListenerSample> {
    return this.insert(createListenerSampleSchema.parse(input), false);
  }

  async list(filter: ListenerSampleFilter): Promise<ListenerSample[]> {
    const { stationId, from, to } = listenerSampleFilterSchema.parse(filter);
    const rows = await this.db
      .select()
      .from(tables.listenerSamples)
      .where(
        and(
          eq(tables.listenerSamples.stationId, stationId),
          gte(tables.listenerSamples.createdAt, from),
          lte(tables.listenerSamples.createdAt, to),
        ),
      )
      .orderBy(asc(tables.listenerSamples.createdAt))
      .limit(MAX_SAMPLES);
    return rows.map((row) => this.toEntity(row));
  }

  async deleteOlderThan(cutoff: Date): Promise<number> {
    const rows = await this.db
      .delete(tables.listenerSamples)
      .where(lt(tables.listenerSamples.createdAt, cutoff))
      .returning({ id: tables.listenerSamples.id });
    return rows.length;
  }
}

export class PostgresStationRecordRepository extends PostgresRepository<StationRecord> implements StationRecordRepository {
  constructor(db: Database) {
    super(db, tables.stationRecords, "StationRecord", stationRecordSchema);
  }

  private toWhere(filter: StationRecordFilter): SQL | undefined {
    const { stationId, kind, parentId, status, value } = stationRecordFilterSchema.parse(filter);
    return and(
      eq(tables.stationRecords.stationId, stationId),
      eq(tables.stationRecords.kind, kind),
      parentId ? eq(tables.stationRecords.parentId, parentId) : undefined,
      status ? eq(tables.stationRecords.status, status) : undefined,
      value ? eq(tables.stationRecords.value, value) : undefined,
    );
  }

  async create(input: CreateStationRecord): Promise<StationRecord> {
    return this.insert(createStationRecordSchema.parse(input));
  }

  async findByUniqueKey(stationId: string, kind: RecordKind, uniqueKey: string): Promise<StationRecord | null> {
    return this.findOne(and(eq(tables.stationRecords.stationId, idSchema.parse(stationId)), eq(tables.stationRecords.kind, kind), eq(tables.stationRecords.uniqueKey, uniqueKey)));
  }

  async update(id: string, patch: UpdateStationRecord): Promise<StationRecord> {
    return this.applyUpdate(id, updateStationRecordSchema.parse(patch));
  }

  async deleteByParent(stationId: string, parentId: string): Promise<number> {
    const rows = await this.db
      .delete(tables.stationRecords)
      .where(and(eq(tables.stationRecords.stationId, idSchema.parse(stationId)), eq(tables.stationRecords.parentId, idSchema.parse(parentId))))
      .returning({ id: tables.stationRecords.id });
    return rows.length;
  }

  async list(filter: StationRecordFilter, query?: PageQuery): Promise<Paginated<StationRecord>> {
    return this.paginate(this.toWhere(filter), [desc(tables.stationRecords.createdAt)], query);
  }

  async count(filter: StationRecordFilter): Promise<number> {
    return this.db.$count(tables.stationRecords, this.toWhere(filter));
  }

  async countByValue(filter: StationRecordFilter): Promise<ValueCount[]> {
    const rows = await this.db
      .select({ value: tables.stationRecords.value, count: count() })
      .from(tables.stationRecords)
      .where(this.toWhere(filter))
      .groupBy(tables.stationRecords.value);
    return rows.flatMap((row) => (row.value === null ? [] : [{ value: row.value, count: row.count }]));
  }
}

export class PostgresTrackPlayRepository extends PostgresRepository<TrackPlay> implements TrackPlayRepository {
  constructor(db: Database) {
    super(db, tables.trackPlays, "TrackPlay", trackPlaySchema);
  }

  private toWhere(filter: TrackPlayFilter): SQL | undefined {
    const { stationId, from, to, search } = trackPlayFilterSchema.parse(filter);
    const pattern = `%${escapeLike(search ?? "")}%`;
    return and(
      eq(tables.trackPlays.stationId, stationId),
      from ? gte(tables.trackPlays.playedAt, from) : undefined,
      to ? lte(tables.trackPlays.playedAt, to) : undefined,
      search ? or(ilike(tables.trackPlays.title, pattern), ilike(tables.trackPlays.artist, pattern)) : undefined,
    );
  }

  async record(input: CreateTrackPlay): Promise<boolean> {
    try {
      await this.insert(createTrackPlaySchema.parse(input), false);
      return true;
    } catch (error) {
      if (isConflictError(error)) return false;
      throw error;
    }
  }

  async list(filter: TrackPlayFilter, query?: PageQuery): Promise<Paginated<TrackPlay>> {
    return this.paginate(this.toWhere(filter), [desc(tables.trackPlays.playedAt)], query);
  }

  async topTracks(filter: TrackPlayFilter, limit: number): Promise<PlayedTrack[]> {
    const rows = await this.db
      .select({
        trackKey: tables.trackPlays.trackKey,
        title: max(tables.trackPlays.title),
        artist: max(tables.trackPlays.artist),
        art: max(tables.trackPlays.art),
        plays: count(),
      })
      .from(tables.trackPlays)
      .where(this.toWhere(filter))
      .groupBy(tables.trackPlays.trackKey)
      .orderBy(desc(count()), asc(tables.trackPlays.trackKey))
      .limit(limit);
    return rows.map((row) => ({ trackKey: row.trackKey, title: row.title ?? "", artist: row.artist ?? "", art: row.art, plays: row.plays }));
  }

  async topArtists(filter: TrackPlayFilter, limit: number): Promise<PlayedArtist[]> {
    const rows = await this.db
      .select({ artist: tables.trackPlays.artist, plays: count() })
      .from(tables.trackPlays)
      .where(and(this.toWhere(filter), sql`${tables.trackPlays.artist} <> ''`))
      .groupBy(tables.trackPlays.artist)
      .orderBy(desc(count()), asc(tables.trackPlays.artist))
      .limit(limit);
    return rows;
  }

  async deleteOlderThan(cutoff: Date): Promise<number> {
    const rows = await this.db.delete(tables.trackPlays).where(lt(tables.trackPlays.playedAt, cutoff)).returning({ id: tables.trackPlays.id });
    return rows.length;
  }
}

export class PostgresTrackLikeRepository extends PostgresRepository<TrackLike> implements TrackLikeRepository {
  constructor(db: Database) {
    super(db, tables.trackLikes, "TrackLike", trackLikeSchema);
  }

  async like(input: CreateTrackLike): Promise<boolean> {
    try {
      await this.insert(createTrackLikeSchema.parse(input), false);
      return true;
    } catch (error) {
      if (isConflictError(error)) return false;
      throw error;
    }
  }

  async count(stationId: string, trackKey: string): Promise<number> {
    return this.db.$count(tables.trackLikes, and(eq(tables.trackLikes.stationId, idSchema.parse(stationId)), eq(tables.trackLikes.trackKey, trackKey)));
  }

  async hasLiked(stationId: string, trackKey: string, voter: string): Promise<boolean> {
    const match = and(eq(tables.trackLikes.stationId, idSchema.parse(stationId)), eq(tables.trackLikes.trackKey, trackKey), eq(tables.trackLikes.voter, voter));
    return (await this.db.$count(tables.trackLikes, match)) > 0;
  }

  async top(stationId: string, limit: number): Promise<TopTrack[]> {
    const rows = await this.db
      .select({
        trackKey: tables.trackLikes.trackKey,
        title: max(tables.trackLikes.title),
        artist: max(tables.trackLikes.artist),
        art: max(tables.trackLikes.art),
        likes: count(),
      })
      .from(tables.trackLikes)
      .where(eq(tables.trackLikes.stationId, idSchema.parse(stationId)))
      .groupBy(tables.trackLikes.trackKey)
      .orderBy(desc(count()), asc(tables.trackLikes.trackKey))
      .limit(limit);
    return rows.map((row) => ({ trackKey: row.trackKey, title: row.title ?? "", artist: row.artist ?? "", art: row.art, likes: row.likes }));
  }
}

export class PostgresMediaAssetRepository extends PostgresRepository<MediaAsset> implements MediaAssetRepository {
  constructor(db: Database) {
    super(db, tables.mediaAssets, "MediaAsset", mediaAssetSchema);
  }

  async create(input: CreateMediaAsset): Promise<MediaAsset> {
    return this.insert(createMediaAssetSchema.parse(input));
  }

  async list(stationId: string, query?: PageQuery): Promise<Paginated<MediaAsset>> {
    return this.paginate(eq(tables.mediaAssets.stationId, idSchema.parse(stationId)), [desc(tables.mediaAssets.createdAt)], query);
  }

  async totalBytes(stationId: string): Promise<number> {
    const [row] = await this.db
      .select({ total: sum(tables.mediaAssets.sizeBytes) })
      .from(tables.mediaAssets)
      .where(eq(tables.mediaAssets.stationId, idSchema.parse(stationId)));
    return Number(row?.total ?? 0);
  }
}

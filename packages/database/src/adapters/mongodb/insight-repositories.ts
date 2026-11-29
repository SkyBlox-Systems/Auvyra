import type { Db } from "mongodb";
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
import { definedFields, MongoRepository, type StoredDocument } from "./base-repository";

const escapeRegex = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const MAX_SAMPLES = 10_000;

export class MongoListenerSampleRepository extends MongoRepository<ListenerSample> implements ListenerSampleRepository {
  constructor(db: Db) {
    super(db.collection<StoredDocument>("listener_samples"), "ListenerSample", listenerSampleSchema);
  }

  async record(input: CreateListenerSample): Promise<ListenerSample> {
    return this.insert(createListenerSampleSchema.parse(input), false);
  }

  async list(filter: ListenerSampleFilter): Promise<ListenerSample[]> {
    const { stationId, from, to } = listenerSampleFilterSchema.parse(filter);
    const documents = await this.collection
      .find({ stationId, createdAt: { $gte: from, $lte: to } })
      .sort({ createdAt: 1 })
      .limit(MAX_SAMPLES)
      .toArray();
    return documents.map((document) => this.toEntity(document));
  }

  async deleteOlderThan(cutoff: Date): Promise<number> {
    const result = await this.collection.deleteMany({ createdAt: { $lt: cutoff } });
    return result.deletedCount;
  }
}

export class MongoStationRecordRepository extends MongoRepository<StationRecord> implements StationRecordRepository {
  constructor(db: Db) {
    super(db.collection<StoredDocument>("station_records"), "StationRecord", stationRecordSchema);
  }

  async create(input: CreateStationRecord): Promise<StationRecord> {
    return this.insert(createStationRecordSchema.parse(input));
  }

  async findByUniqueKey(stationId: string, kind: RecordKind, uniqueKey: string): Promise<StationRecord | null> {
    return this.findOne({ stationId: idSchema.parse(stationId), kind, uniqueKey });
  }

  async update(id: string, patch: UpdateStationRecord): Promise<StationRecord> {
    return this.applyUpdate(id, { $set: updateStationRecordSchema.parse(patch) });
  }

  async deleteByParent(stationId: string, parentId: string): Promise<number> {
    const result = await this.collection.deleteMany({ stationId: idSchema.parse(stationId), parentId: idSchema.parse(parentId) });
    return result.deletedCount;
  }

  async list(filter: StationRecordFilter, query?: PageQuery): Promise<Paginated<StationRecord>> {
    return this.paginate(definedFields(stationRecordFilterSchema.parse(filter)), { createdAt: -1 }, query);
  }

  async count(filter: StationRecordFilter): Promise<number> {
    return this.collection.countDocuments(definedFields(stationRecordFilterSchema.parse(filter)));
  }

  async countByValue(filter: StationRecordFilter): Promise<ValueCount[]> {
    const rows = await this.collection
      .aggregate<{ _id: string | null; count: number }>([{ $match: definedFields(stationRecordFilterSchema.parse(filter)) }, { $group: { _id: "$value", count: { $sum: 1 } } }])
      .toArray();
    return rows.flatMap((row) => (row._id === null ? [] : [{ value: row._id, count: row.count }]));
  }
}

export class MongoTrackPlayRepository extends MongoRepository<TrackPlay> implements TrackPlayRepository {
  constructor(db: Db) {
    super(db.collection<StoredDocument>("track_plays"), "TrackPlay", trackPlaySchema);
  }

  private toFilter(filter: TrackPlayFilter) {
    const { stationId, from, to, search } = trackPlayFilterSchema.parse(filter);
    const pattern = search ? { $regex: escapeRegex(search), $options: "i" } : undefined;
    return {
      stationId,
      ...(from || to ? { playedAt: definedFields({ $gte: from, $lte: to }) } : {}),
      ...(pattern ? { $or: [{ title: pattern }, { artist: pattern }] } : {}),
    };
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
    return this.paginate(this.toFilter(filter), { playedAt: -1 }, query);
  }

  async topTracks(filter: TrackPlayFilter, limit: number): Promise<PlayedTrack[]> {
    const rows = await this.collection
      .aggregate<PlayedTrack & { _id: string }>([
        { $match: this.toFilter(filter) },
        { $group: { _id: "$trackKey", title: { $max: "$title" }, artist: { $max: "$artist" }, art: { $max: "$art" }, plays: { $sum: 1 } } },
        { $sort: { plays: -1, _id: 1 } },
        { $limit: limit },
      ])
      .toArray();
    return rows.map(({ _id, ...row }) => ({ ...row, trackKey: _id }));
  }

  async topArtists(filter: TrackPlayFilter, limit: number): Promise<PlayedArtist[]> {
    const rows = await this.collection
      .aggregate<{ _id: string; plays: number }>([
        { $match: { ...this.toFilter(filter), artist: { $ne: "" } } },
        { $group: { _id: "$artist", plays: { $sum: 1 } } },
        { $sort: { plays: -1, _id: 1 } },
        { $limit: limit },
      ])
      .toArray();
    return rows.map((row) => ({ artist: row._id, plays: row.plays }));
  }

  async deleteOlderThan(cutoff: Date): Promise<number> {
    const result = await this.collection.deleteMany({ playedAt: { $lt: cutoff } });
    return result.deletedCount;
  }
}

export class MongoTrackLikeRepository extends MongoRepository<TrackLike> implements TrackLikeRepository {
  constructor(db: Db) {
    super(db.collection<StoredDocument>("track_likes"), "TrackLike", trackLikeSchema);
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
    return this.collection.countDocuments({ stationId: idSchema.parse(stationId), trackKey });
  }

  async hasLiked(stationId: string, trackKey: string, voter: string): Promise<boolean> {
    return (await this.collection.countDocuments({ stationId: idSchema.parse(stationId), trackKey, voter }, { limit: 1 })) > 0;
  }

  async top(stationId: string, limit: number): Promise<TopTrack[]> {
    const rows = await this.collection
      .aggregate<TopTrack & { _id: string }>([
        { $match: { stationId: idSchema.parse(stationId) } },
        { $group: { _id: "$trackKey", title: { $max: "$title" }, artist: { $max: "$artist" }, art: { $max: "$art" }, likes: { $sum: 1 } } },
        { $sort: { likes: -1, _id: 1 } },
        { $limit: limit },
      ])
      .toArray();
    return rows.map(({ _id, ...row }) => ({ ...row, trackKey: _id }));
  }
}

export class MongoMediaAssetRepository extends MongoRepository<MediaAsset> implements MediaAssetRepository {
  constructor(db: Db) {
    super(db.collection<StoredDocument>("media_assets"), "MediaAsset", mediaAssetSchema);
  }

  async create(input: CreateMediaAsset): Promise<MediaAsset> {
    return this.insert(createMediaAssetSchema.parse(input));
  }

  async list(stationId: string, query?: PageQuery): Promise<Paginated<MediaAsset>> {
    return this.paginate({ stationId: idSchema.parse(stationId) }, { createdAt: -1 }, query);
  }

  async totalBytes(stationId: string): Promise<number> {
    const [row] = await this.collection
      .aggregate<{ total: number }>([
        { $match: { stationId: idSchema.parse(stationId) } },
        { $group: { _id: null, total: { $sum: "$sizeBytes" } } },
      ])
      .toArray();
    return row?.total ?? 0;
  }
}

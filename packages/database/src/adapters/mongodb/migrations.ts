import type { Db } from "mongodb";
import type { Migration } from "../../interfaces/adapter";

export const mongoMigrations: Migration<Db>[] = [
  {
    id: "0001-initial-indexes",
    async up(db) {
      await Promise.all([
        db.collection("users").createIndex({ email: 1 }, { unique: true }),
        db.collection("sessions").createIndex({ tokenHash: 1 }, { unique: true }),
        db.collection("sessions").createIndex({ userId: 1 }),
        // TTL index: MongoDB purges a session once `expiresAt` has passed.
        db.collection("sessions").createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
        db.collection("stations").createIndex({ slug: 1 }, { unique: true }),
        ...["news", "articles", "pages"].flatMap((name) => [
          db.collection(name).createIndex({ stationId: 1, slug: 1 }, { unique: true }),
          db.collection(name).createIndex({ stationId: 1, status: 1, publishedAt: -1 }),
        ]),
        db.collection("articles").createIndex({ stationId: 1, tags: 1 }),
        db.collection("presenters").createIndex({ stationId: 1, slug: 1 }, { unique: true }),
        db.collection("shows").createIndex({ stationId: 1, slug: 1 }, { unique: true }),
        db.collection("shows").createIndex({ stationId: 1, status: 1 }),
        db.collection("applications").createIndex({ stationId: 1, status: 1, createdAt: -1 }),
        db.collection("settings").createIndex({ scope: 1, key: 1 }, { unique: true }),
        db.collection("activity_logs").createIndex({ stationId: 1, createdAt: -1 }),
        db.collection("integrations").createIndex({ stationId: 1, type: 1 }, { unique: true }),
      ]);
    },
  },
  {
    id: "0002-contact-submissions",
    async up(db) {
      await db.collection("contact_submissions").createIndex({ stationId: 1, status: 1, createdAt: -1 });
    },
  },
  {
    id: "0005-records-and-song-log",
    async up(db) {
      await Promise.all([
        db.collection("track_plays").createIndex({ stationId: 1, playedAt: 1 }, { unique: true }),
        db.collection("track_plays").createIndex({ stationId: 1, trackKey: 1 }),
        db.collection("station_records").createIndex({ stationId: 1, kind: 1, status: 1, createdAt: -1 }),
        db.collection("station_records").createIndex({ stationId: 1, parentId: 1, value: 1 }),
        db.collection("station_records").createIndex({ stationId: 1, kind: 1, uniqueKey: 1 }, { unique: true, partialFilterExpression: { uniqueKey: { $type: "string" } } }),
      ]);
    },
  },
  {
    id: "0004-track-likes",
    async up(db) {
      await Promise.all([
        db.collection("track_likes").createIndex({ stationId: 1, trackKey: 1, voter: 1 }, { unique: true }),
        db.collection("track_likes").createIndex({ stationId: 1, trackKey: 1 }),
      ]);
    },
  },
  {
    id: "0003-listener-samples-and-media",
    async up(db) {
      await Promise.all([
        db.collection("listener_samples").createIndex({ stationId: 1, createdAt: 1 }),
        db.collection("listener_samples").createIndex({ createdAt: 1 }),
        db.collection("media_assets").createIndex({ stationId: 1, createdAt: -1 }),
      ]);
    },
  },
];

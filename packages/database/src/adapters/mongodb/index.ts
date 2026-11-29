import { MongoClient, type Db } from "mongodb";
import { DatabaseConnectionError } from "../../errors";
import type { DatabaseAdapter, DatabaseHealth } from "../../interfaces/adapter";
import type { Repositories } from "../../interfaces/repositories";
import { runMigrations, type MigrationLedger } from "../../migrations";
import { mongoMigrations } from "./migrations";
import { createMongoRepositories } from "./repositories";
import { createMongoTransfer } from "./transfer";

const DEFAULT_DATABASE = "auvyra";

export interface MongoAdapterOptions {
  url: string;
  serverSelectionTimeoutMS?: number;
}

function databaseNameFrom(url: string): string {
  return /^mongodb(?:\+srv)?:\/\/[^/]+\/([^?]+)/.exec(url)?.[1] ?? DEFAULT_DATABASE;
}

function createLedger(db: Db): MigrationLedger {
  const ledger = db.collection<{ _id: string; appliedAt: Date }>("_migrations");
  return {
    async appliedIds() {
      const rows = await ledger.find().toArray();
      return new Set(rows.map((row) => row._id));
    },
    async markApplied(id) {
      await ledger.updateOne({ _id: id }, { $setOnInsert: { appliedAt: new Date() } }, { upsert: true });
    },
  };
}

export function createMongoAdapter(options: MongoAdapterOptions): DatabaseAdapter {
  const client = new MongoClient(options.url, {
    appName: "auvyra",
    ignoreUndefined: true,
    serverSelectionTimeoutMS: options.serverSelectionTimeoutMS ?? 5000,
  });
  const db = client.db(databaseNameFrom(options.url));
  const repositories: Repositories = createMongoRepositories(db);

  return {
    ...repositories,
    provider: "mongodb",
    transfer: createMongoTransfer(db),

    async connect() {
      try {
        await client.connect();
        await db.command({ ping: 1 });
      } catch (error) {
        await client.close().catch(() => undefined);
        const hint = error instanceof Error ? error.name : "unknown error";
        throw new DatabaseConnectionError(`Could not connect to MongoDB (${hint}). Check DATABASE_URL.`);
      }
    },

    async disconnect() {
      await client.close();
    },

    async ping(): Promise<DatabaseHealth> {
      const started = performance.now();
      try {
        const info = await db.command({ buildInfo: 1 });
        return {
          ok: true,
          latencyMs: Math.round(performance.now() - started),
          serverVersion: typeof info.version === "string" ? info.version : null,
        };
      } catch {
        return { ok: false, latencyMs: Math.round(performance.now() - started), serverVersion: null };
      }
    },

    async initialize() {
      return { applied: await runMigrations(mongoMigrations, db, createLedger(db)) };
    },
  };
}

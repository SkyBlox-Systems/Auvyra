import { drizzle } from "drizzle-orm/postgres-js";
import postgres, { type TransactionSql } from "postgres";
import { DatabaseConnectionError } from "../../errors";
import type { DatabaseAdapter, DatabaseHealth } from "../../interfaces/adapter";
import { runMigrations, type MigrationLedger } from "../../migrations";
import { postgresMigrations } from "./migrations";
import { createPostgresRepositories } from "./repositories";
import { createPostgresTransfer } from "./transfer";

/** Arbitrary, stable key: serializes migrations across replicas starting together. */
const MIGRATION_LOCK = 7_204_881;

export interface PostgresAdapterOptions {
  url: string;
  connectTimeoutSeconds?: number;
}

function createLedger(sql: TransactionSql): MigrationLedger {
  return {
    async appliedIds() {
      await sql`CREATE TABLE IF NOT EXISTS _migrations (id text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`;
      const rows = await sql<{ id: string }[]>`SELECT id FROM _migrations`;
      return new Set(rows.map((row) => row.id));
    },
    async markApplied(id) {
      await sql`INSERT INTO _migrations (id) VALUES (${id}) ON CONFLICT DO NOTHING`;
    },
  };
}

export function createPostgresAdapter(options: PostgresAdapterOptions): DatabaseAdapter {
  const sql = postgres(options.url, {
    connection: { application_name: "auvyra" },
    connect_timeout: options.connectTimeoutSeconds ?? 5,
    max: 10,
    onnotice: () => undefined,
  });
  const database = drizzle({ client: sql });
  const repositories = createPostgresRepositories(database);

  return {
    ...repositories,
    provider: "postgresql",
    transfer: createPostgresTransfer(database),

    async connect() {
      try {
        await sql`SELECT 1`;
      } catch (error) {
        await sql.end({ timeout: 1 }).catch(() => undefined);
        const hint = (error as { code?: string }).code ?? "unknown error";
        throw new DatabaseConnectionError(`Could not connect to PostgreSQL (${hint}). Check DATABASE_URL.`);
      }
    },

    async disconnect() {
      await sql.end({ timeout: 5 });
    },

    async ping(): Promise<DatabaseHealth> {
      const started = performance.now();
      try {
        const [row] = await sql<{ server_version: string }[]>`SHOW server_version`;
        return {
          ok: true,
          latencyMs: Math.round(performance.now() - started),
          serverVersion: row?.server_version ?? null,
        };
      } catch {
        return { ok: false, latencyMs: Math.round(performance.now() - started), serverVersion: null };
      }
    },

    async initialize() {
      const applied = await sql.begin(async (transaction) => {
        await transaction`SELECT pg_advisory_xact_lock(${MIGRATION_LOCK})`;
        return runMigrations(postgresMigrations, transaction, createLedger(transaction));
      });
      return { applied };
    },
  };
}

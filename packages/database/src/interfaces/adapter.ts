import type { StationTable } from "../schemas";
import type { Repositories } from "./repositories";

export const DATABASE_ENGINES = [
  { provider: "mongodb", label: "MongoDB", status: "supported" },
  { provider: "postgresql", label: "PostgreSQL", status: "supported" },
  { provider: "mysql", label: "MySQL", status: "supported" },
  { provider: "mariadb", label: "MariaDB", status: "supported" },
  { provider: "sqlite", label: "SQLite", status: "supported" },
] as const;

export type DatabaseProvider = (typeof DATABASE_ENGINES)[number]["provider"];

export interface DatabaseHealth {
  ok: boolean;
  latencyMs: number;
  serverVersion: string | null;
}

export interface Migration<Context> {
  /** Sortable and unique, such as `0001-initial-indexes`. Must be safe to run twice. */
  id: string;
  up(context: Context): Promise<void>;
}

/** Moves a station's rows between installations and engines, ids and timestamps intact. */
export interface StationTransfer {
  read(table: StationTable, stationId: string, page: number): Promise<{ rows: Record<string, unknown>[]; hasMore: boolean }>;
  /** Skips any row that clashes with an existing id or unique key, and returns how many were added. */
  write(table: StationTable, rows: Record<string, unknown>[]): Promise<number>;
}

export interface DatabaseAdapter extends Repositories {
  readonly provider: DatabaseProvider;
  readonly transfer: StationTransfer;
  /** Throws `DatabaseConnectionError` with a credential-free message on failure. */
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  ping(): Promise<DatabaseHealth>;
  /** Applies pending migrations, creating collections, tables and indexes. */
  initialize(): Promise<{ applied: string[] }>;
}

export type SqlValue = string | number | null;
export type SqlRow = Record<string, unknown>;

export interface SqlExecutor {
  all(statement: string, params?: SqlValue[]): Promise<SqlRow[]>;
  /** Returns how many rows changed. */
  run(statement: string, params?: SqlValue[]): Promise<number>;
}

export type ColumnType = "id" | "key" | "text" | "integer" | "boolean" | "date" | "json" | "list";

/** Everything that differs between engines. The repositories above this know none of it. */
export interface SqlDialect {
  quote(name: string): string;
  columnType(type: ColumnType, length?: number): string;
  /** Added to the end of CREATE TABLE. */
  tableOptions: string;
  /** MySQL has no CREATE INDEX IF NOT EXISTS, so its indexes are declared with the table. */
  indexesInTable: boolean;
  encodeDate(date: Date): SqlValue;
  decodeDate(value: unknown): Date;
  /** Follows a single-row INSERT, turning it into an update when a unique key clashes. */
  upsert(conflict: string[], update: string[]): string;
  /** An INSERT that skips a row which clashes with a unique key. */
  insertSkippingDuplicates: string;
  /** Appends one JSON value to a JSON array column in a single statement. */
  appendToJsonArray(column: string): string;
}

export interface SqlDriver extends SqlExecutor {
  readonly dialect: SqlDialect;
  /** Throws `DatabaseConnectionError`, with no credentials, on failure. */
  connect(): Promise<void>;
  close(): Promise<void>;
  version(): Promise<string | null>;
  transaction<T>(work: (executor: SqlExecutor) => Promise<T>): Promise<T>;
  /** Runs work one process at a time, so replicas starting together cannot migrate twice. */
  exclusive<T>(work: (executor: SqlExecutor) => Promise<T>): Promise<T>;
  isUniqueViolation(error: unknown): boolean;
}

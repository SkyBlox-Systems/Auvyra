import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync, type StatementSync } from "node:sqlite";
import { DatabaseConnectionError } from "../../errors";
import type { SqlDialect, SqlDriver, SqlExecutor, SqlRow, SqlValue } from "./driver";

const BUSY_TIMEOUT_MS = 5000;

const COLUMN_TYPES = { id: "TEXT", key: "TEXT", text: "TEXT", integer: "INTEGER", boolean: "INTEGER", date: "INTEGER", json: "TEXT", list: "TEXT" };

const dialect: SqlDialect = {
  quote: (name) => `"${name}"`,
  columnType: (type) => COLUMN_TYPES[type],
  tableOptions: "",
  indexesInTable: false,
  encodeDate: (date) => date.getTime(),
  decodeDate: (value) => new Date(Number(value)),
  upsert: (conflict, update) => `ON CONFLICT (${conflict.join(", ")}) DO UPDATE SET ${update.map((column) => `${column} = excluded.${column}`).join(", ")}`,
  insertSkippingDuplicates: "INSERT OR IGNORE INTO",
  appendToJsonArray: (column) => `substr(${column}, 1, length(${column}) - 1) || CASE WHEN ${column} = '[]' THEN '' ELSE ',' END || ? || ']'`,
};

/** Accepts `file:/data/auvyra.sqlite`, `sqlite:/data/auvyra.sqlite` or a plain path. */
export function sqlitePath(url: string): string {
  return url.replace(/^(?:file|sqlite):(?:\/\/(?=\/))?/, "");
}

/**
 * Node's built-in SQLite, so this engine needs no compiled module and no separate
 * server. It suits one small station on one machine, and writes happen one at a time.
 */
export function createSqliteDriver({ url }: { url: string }): SqlDriver {
  const file = sqlitePath(url);
  const database = new DatabaseSync(file === ":memory:" ? file : path.resolve(file), { open: false, enableForeignKeyConstraints: false });
  const statements = new Map<string, StatementSync>();
  let tail: Promise<unknown> = Promise.resolve();

  const prepared = (text: string) => {
    let statement = statements.get(text);
    if (!statement) {
      statement = database.prepare(text);
      statements.set(text, statement);
    }
    return statement;
  };

  const direct: SqlExecutor = {
    all: (text, params: SqlValue[] = []) => Promise.resolve(prepared(text).all(...params) as SqlRow[]),
    run: (text, params: SqlValue[] = []) => Promise.resolve(Number(prepared(text).run(...params).changes)),
  };

  /** One connection cannot hold two transactions, so they wait their turn, as does everything else. */
  const transaction = <T>(work: (executor: SqlExecutor) => Promise<T>): Promise<T> => {
    const run = async () => {
      database.exec("BEGIN IMMEDIATE");
      try {
        const result = await work(direct);
        database.exec("COMMIT");
        return result;
      } catch (error) {
        database.exec("ROLLBACK");
        throw error;
      }
    };
    const result = tail.then(run, run);
    tail = result.catch(() => undefined);
    return result;
  };

  return {
    all: async (text, params) => {
      await tail;
      return direct.all(text, params);
    },
    run: async (text, params) => {
      await tail;
      return direct.run(text, params);
    },
    dialect,

    async connect() {
      try {
        if (file !== ":memory:") mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
        database.open();
        database.exec(`PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA busy_timeout = ${BUSY_TIMEOUT_MS};`);
        // SQLite only folds ASCII by itself, and search should treat É and é the same on every engine.
        database.function("lower", { deterministic: true }, (value) => (typeof value === "string" ? value.toLowerCase() : value));
      } catch (error) {
        const hint = (error as { code?: string }).code ?? "unknown error";
        throw new DatabaseConnectionError(`Could not open the SQLite database (${hint}). Check DATABASE_URL.`);
      }
    },

    async close() {
      await tail;
      statements.clear();
      if (database.isOpen) database.close();
    },

    async version() {
      const [row] = await direct.all("SELECT sqlite_version() AS version");
      return typeof row?.version === "string" ? row.version : null;
    },

    transaction,
    exclusive: transaction,

    isUniqueViolation: (error) => /UNIQUE constraint failed|PRIMARY KEY constraint failed/.test((error as Error | null)?.message ?? ""),
  };
}

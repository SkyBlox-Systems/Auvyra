import { createPool, type Pool, type PoolConnection, type ResultSetHeader } from "mysql2/promise";
import { DatabaseConnectionError } from "../../errors";
import type { SqlDialect, SqlDriver, SqlExecutor, SqlRow, SqlValue } from "./driver";

const LOCK_NAME = "auvyra_migrations";
const LOCK_TIMEOUT_SECONDS = 60;
const DUPLICATE_ENTRY = 1062;

export interface MysqlDriverOptions {
  url: string;
  label: string;
  connectTimeoutSeconds?: number;
}

const COLUMN_TYPES = { id: "CHAR(36)", key: "VARCHAR", text: "LONGTEXT", integer: "INT", boolean: "TINYINT(1)", date: "DATETIME(3)", json: "LONGTEXT", list: "LONGTEXT" };

/**
 * JSON is stored as text because MariaDB's JSON type is only an alias for it, and
 * `utf8mb4_bin` makes every comparison exact, as on the other engines.
 */
const dialect: SqlDialect = {
  quote: (name) => `\`${name}\``,
  columnType: (type, length) => (type === "key" ? `${COLUMN_TYPES.key}(${length})` : COLUMN_TYPES[type]),
  tableOptions: "ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin",
  indexesInTable: true,
  // UTC, stored without a zone, and read back as text so a server's time zone cannot shift it.
  encodeDate: (date) => date.toISOString().slice(0, 23).replace("T", " "),
  decodeDate: (value) => new Date(`${String(value).replace(" ", "T")}Z`),
  upsert: (_conflict, update) => `ON DUPLICATE KEY UPDATE ${update.map((column) => `${column} = VALUES(${column})`).join(", ")}`,
  insertSkippingDuplicates: "INSERT IGNORE INTO",
  appendToJsonArray: (column) => `CONCAT(LEFT(${column}, CHAR_LENGTH(${column}) - 1), IF(${column} = '[]', '', ','), ?, ']')`,
};

function executorFor(source: Pool | PoolConnection): SqlExecutor {
  return {
    async all(statement, params = []) {
      const [rows] = await source.execute(statement, params as SqlValue[]);
      return rows as SqlRow[];
    },
    async run(statement, params = []) {
      // CREATE TABLE cannot be prepared on every server version, and needs no parameters.
      const [result] = params.length === 0 ? await source.query(statement) : await source.execute(statement, params as SqlValue[]);
      return (result as ResultSetHeader).affectedRows ?? 0;
    },
  };
}

/** A bad address fails while being parsed, and that error quotes it, password included. */
function openPool(url: string, label: string, connectTimeoutSeconds: number): Pool {
  try {
    return createPool({
      uri: url.replace(/^mariadb:/, "mysql:"),
      connectionLimit: 10,
      connectTimeout: connectTimeoutSeconds * 1000,
      charset: "utf8mb4",
      timezone: "Z",
      dateStrings: true,
    });
  } catch {
    throw new DatabaseConnectionError(`DATABASE_URL is not a valid ${label} address.`);
  }
}

/** The same driver serves MySQL and MariaDB, which share a wire protocol. */
export function createMysqlDriver({ url, label, connectTimeoutSeconds = 5 }: MysqlDriverOptions): SqlDriver {
  const pool = openPool(url, label, connectTimeoutSeconds);
  const executor = executorFor(pool);

  const withConnection = async <T>(work: (connection: PoolConnection) => Promise<T>): Promise<T> => {
    const connection = await pool.getConnection();
    try {
      return await work(connection);
    } finally {
      connection.release();
    }
  };

  return {
    ...executor,
    dialect,

    async connect() {
      try {
        await pool.query("SELECT 1");
      } catch (error) {
        await pool.end().catch(() => undefined);
        const hint = (error as { code?: string }).code ?? "unknown error";
        throw new DatabaseConnectionError(`Could not connect to ${label} (${hint}). Check DATABASE_URL.`);
      }
    },

    close: () => pool.end(),

    async version() {
      const [row] = await executor.all("SELECT VERSION() AS version");
      return typeof row?.version === "string" ? row.version : null;
    },

    transaction: (work) =>
      withConnection(async (connection) => {
        await connection.beginTransaction();
        try {
          const result = await work(executorFor(connection));
          await connection.commit();
          return result;
        } catch (error) {
          await connection.rollback();
          throw error;
        }
      }),

    exclusive: (work) =>
      withConnection(async (connection) => {
        await connection.query("SELECT GET_LOCK(?, ?)", [LOCK_NAME, LOCK_TIMEOUT_SECONDS]);
        try {
          return await work(executorFor(connection));
        } finally {
          await connection.query("SELECT RELEASE_LOCK(?)", [LOCK_NAME]);
        }
      }),

    isUniqueViolation: (error) => {
      const candidates = [error, (error as { cause?: unknown } | null)?.cause] as ({ errno?: number } | undefined)[];
      return candidates.some((candidate) => candidate?.errno === DUPLICATE_ENTRY);
    },
  };
}

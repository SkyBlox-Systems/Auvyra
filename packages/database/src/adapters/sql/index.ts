import type { DatabaseAdapter, DatabaseHealth, DatabaseProvider, Migration } from "../../interfaces/adapter";
import { runMigrations, type MigrationLedger } from "../../migrations";
import type { SqlDriver, SqlExecutor } from "./driver";
import { createSqlRepositories } from "./repositories";
import { createTableStatements, tables } from "./tables";
import { createSqlTransfer } from "./transfer";

function createLedger(driver: SqlDriver, executor: SqlExecutor): MigrationLedger {
  const { quote, columnType, encodeDate, tableOptions } = driver.dialect;
  const table = quote("_migrations");
  const id = quote("id");
  return {
    async appliedIds() {
      await executor.run(`CREATE TABLE IF NOT EXISTS ${table} (${id} ${columnType("key", 120)} NOT NULL PRIMARY KEY, ${quote("applied_at")} ${columnType("date")} NOT NULL) ${tableOptions}`);
      const rows = await executor.all(`SELECT ${id} AS item FROM ${table}`);
      return new Set(rows.map((row) => String(row.item)));
    },
    async markApplied(migration) {
      await executor.run(`INSERT INTO ${table} (${id}, ${quote("applied_at")}) VALUES (?, ?)`, [migration, encodeDate(new Date())]);
    },
  };
}

/**
 * `tables` is the current shape, so a later change to a table needs its own
 * migration here as well, written to cope with a table that already matches.
 */
function sqlMigrations(driver: SqlDriver): Migration<SqlExecutor>[] {
  return [
    {
      id: "0001-initial-schema",
      async up(executor) {
        for (const table of Object.values(tables)) {
          for (const statement of createTableStatements(table, driver.dialect)) await executor.run(statement);
        }
      },
    },
  ];
}

export function createSqlAdapter(provider: Extract<DatabaseProvider, "mysql" | "mariadb" | "sqlite">, driver: SqlDriver): DatabaseAdapter {
  return {
    ...createSqlRepositories(driver),
    provider,
    transfer: createSqlTransfer(driver),

    connect: () => driver.connect(),
    disconnect: () => driver.close(),

    async ping(): Promise<DatabaseHealth> {
      const started = performance.now();
      try {
        const serverVersion = await driver.version();
        return { ok: true, latencyMs: Math.round(performance.now() - started), serverVersion };
      } catch {
        return { ok: false, latencyMs: Math.round(performance.now() - started), serverVersion: null };
      }
    },

    async initialize() {
      const applied = await driver.exclusive((executor) => runMigrations(sqlMigrations(driver), executor, createLedger(driver, executor)));
      return { applied };
    },
  };
}

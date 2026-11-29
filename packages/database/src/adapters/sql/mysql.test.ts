import { createConnection, type Connection, type RowDataPacket } from "mysql2/promise";
import { describe, it } from "vitest";
import { createDatabase } from "../../index";
import type { DatabaseAdapter } from "../../interfaces/adapter";
import { describeDatabaseContract } from "../../repositories/contract-suite";
import { createSqlAdapter } from "./index";
import { createMysqlDriver } from "./mysql-driver";

/**
 * Each needs a real server: TEST_MYSQL_URL=mysql://root:test@localhost:3306 and
 * TEST_MARIADB_URL=mariadb://root:test@localhost:3306
 * The suite wipes its data, so it always uses its own database name.
 */
const DATABASE = "auvyra_contract";
const secret = "s3cret-password";

function describeEngine(provider: "mysql" | "mariadb", label: string, server: string | undefined) {
  if (!server) {
    describe(`database contract: ${provider}`, () => {
      it.skip(`set the ${label} test address to run this suite`, () => undefined);
    });
    return;
  }

  let adapter: DatabaseAdapter;
  let admin: Connection;
  const scheme = `${provider}://`;
  const database = new URL(server.replace(scheme, "http://"));
  database.pathname = `/${DATABASE}`;
  const url = database.href.replace("http://", scheme);

  describeDatabaseContract(provider, {
    unreachableSecret: secret,

    async setup() {
      admin = await createConnection({ uri: server.replace(/^mariadb:/, "mysql:") });
      await admin.query(`DROP DATABASE IF EXISTS ${DATABASE}`);
      await admin.query(`CREATE DATABASE ${DATABASE}`);
      await admin.query(`USE ${DATABASE}`);
      adapter = await createDatabase({ provider, url });
      await adapter.connect();
      await adapter.initialize();
      return adapter;
    },

    async reset() {
      const [rows] = await admin.query<RowDataPacket[]>("SELECT TABLE_NAME AS name FROM information_schema.tables WHERE table_schema = ? AND TABLE_NAME <> '_migrations'", [DATABASE]);
      for (const row of rows) await admin.query(`TRUNCATE TABLE \`${String(row.name)}\``);
    },

    async teardown() {
      await adapter.disconnect();
      await admin.end();
    },

    async unreachable() {
      return createSqlAdapter(provider, createMysqlDriver({ url: `${scheme}auvyra:${secret}@127.0.0.1:1/auvyra`, label, connectTimeoutSeconds: 1 }));
    },
  });
}

describeEngine("mysql", "MySQL", process.env.TEST_MYSQL_URL);
describeEngine("mariadb", "MariaDB", process.env.TEST_MARIADB_URL);

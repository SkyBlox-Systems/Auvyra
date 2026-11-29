import postgres from "postgres";
import { describe, it } from "vitest";
import { createDatabase } from "../../index";
import type { DatabaseAdapter } from "../../interfaces/adapter";
import { describeDatabaseContract } from "../../repositories/contract-suite";
import { createPostgresAdapter } from "./index";

/**
 * Needs a real server: TEST_POSTGRES_URL=postgresql://postgres:test@localhost:5432/postgres
 * The suite wipes its data, so it always uses its own database name.
 */
const DATABASE = "auvyra_contract";
const externalUrl = process.env.TEST_POSTGRES_URL;
const secret = "s3cret-password";

function withDatabase(server: string): string {
  const url = new URL(server);
  url.pathname = `/${DATABASE}`;
  return url.href;
}

if (!externalUrl) {
  describe("database contract: postgresql", () => {
    it.skip("set TEST_POSTGRES_URL to run this suite", () => undefined);
  });
} else {
  let adapter: DatabaseAdapter;
  let admin: postgres.Sql;

  describeDatabaseContract("postgresql", {
    unreachableSecret: secret,

    async setup() {
      const bootstrap = postgres(externalUrl, { onnotice: () => undefined });
      const existing = await bootstrap`SELECT 1 FROM pg_database WHERE datname = ${DATABASE}`;
      if (existing.length === 0) await bootstrap.unsafe(`CREATE DATABASE ${DATABASE}`);
      await bootstrap.end();

      const url = withDatabase(externalUrl);
      admin = postgres(url, { onnotice: () => undefined });
      await admin.unsafe("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
      adapter = await createDatabase({ provider: "postgresql", url });
      await adapter.connect();
      await adapter.initialize();
      return adapter;
    },

    async reset() {
      const rows = await admin<{ tablename: string }[]>`
        SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_migrations'
      `;
      await admin.unsafe(`TRUNCATE ${rows.map((row) => `"${row.tablename}"`).join(", ")}`);
    },

    async teardown() {
      await adapter.disconnect();
      await admin.end();
    },

    async unreachable() {
      return createPostgresAdapter({
        url: `postgresql://auvyra:${secret}@127.0.0.1:1/auvyra`,
        connectTimeoutSeconds: 1,
      });
    },
  });
}

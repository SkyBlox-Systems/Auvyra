import { tmpdir } from "node:os";
import path from "node:path";

const ENGINES = ["mongodb", "postgresql", "mysql", "mariadb", "sqlite"] as const;

export const engine = ENGINES.find((name) => name === process.env.E2E_ENGINE) ?? "mongodb";

export const PORT = 3210;
export const WEBSITE_PORT = 3211;
/** Set to run the suite against a server that is already running, such as a container. */
export const EXTERNAL_BASE_URL = process.env.E2E_BASE_URL;
export const BASE_URL = EXTERNAL_BASE_URL ?? `http://localhost:${PORT}`;
export const WEBSITE_URL = `http://localhost:${WEBSITE_PORT}`;
export const AZURACAST_URL = process.env.E2E_AZURACAST_URL ?? "http://127.0.0.1:4010";

export const MAIL_HOST = process.env.E2E_MAIL_HOST ?? "127.0.0.1";
export const MAIL_PORT = 4025;
export const MAIL_API_PORT = 4026;

export const SETUP_TOKEN = "e2e-setup-token-e2e-setup-token";
export const ENCRYPTION_KEY = "ab".repeat(32);

// The folder the station shares with the updater. The tests play the updater's part.
process.env.AUVYRA_E2E_UPDATES ??= path.join(tmpdir(), `auvyra-e2e-updates-${Date.now()}`);
export const UPDATES_DIR = process.env.AUVYRA_E2E_UPDATES;

const defaults = {
  mongodb: "mongodb://127.0.0.1:27017/auvyra_e2e",
  postgresql: "postgresql://postgres:test@127.0.0.1:5432/auvyra_e2e",
  mysql: "mysql://root:test@127.0.0.1:3306/auvyra_e2e",
  mariadb: "mariadb://root:test@127.0.0.1:3306/auvyra_e2e",
  sqlite: `file:${path.join(tmpdir(), "auvyra_e2e.sqlite")}`,
};

const configured = {
  mongodb: process.env.E2E_MONGODB_URL,
  postgresql: process.env.E2E_POSTGRES_URL,
  mysql: process.env.E2E_MYSQL_URL,
  mariadb: process.env.E2E_MARIADB_URL,
  sqlite: process.env.E2E_SQLITE_URL,
};

export function databaseUrl(): string {
  const url = configured[engine] ?? defaults[engine];
  // The suite wipes this database, so it refuses anything not clearly meant for it.
  if (!new URL(url).pathname.includes("e2e")) {
    throw new Error("The E2E database name must contain 'e2e', because the suite wipes it.");
  }
  return url;
}

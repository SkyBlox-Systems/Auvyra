import { parseServerEnv, redactCredentials } from "@auvyra/config";
import { createDatabase } from "../index";

/** `pnpm db:init`: verifies the configured database and applies pending migrations. */
async function main() {
  const env = parseServerEnv(process.env);
  const database = await createDatabase({ provider: env.DATABASE_PROVIDER, url: env.DATABASE_URL });
  await database.connect();
  const health = await database.ping();
  const { applied } = await database.initialize();
  console.log(`Connected to ${database.provider} ${health.serverVersion ?? ""} in ${health.latencyMs}ms.`);
  console.log(applied.length ? `Applied: ${applied.join(", ")}` : "Database is up to date.");
  await database.disconnect();
}

main().catch((error: unknown) => {
  console.error(redactCredentials(error instanceof Error ? error.message : "Database initialization failed."));
  process.exit(1);
});

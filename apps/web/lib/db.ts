import "server-only";
import { createDatabase, type DatabaseAdapter } from "@auvyra/database";
import { getEnv } from "./env";

// Kept on globalThis so hot reloads in development reuse one connection pool.
const state = globalThis as typeof globalThis & { __auvyraDatabase?: Promise<DatabaseAdapter>; __auvyraDatabaseHold?: Promise<void> };

async function open(): Promise<DatabaseAdapter> {
  const env = getEnv();
  const database = await createDatabase({ provider: env.DATABASE_PROVIDER, url: env.DATABASE_URL });
  await database.connect();
  await database.initialize();
  return database;
}

function connection(): Promise<DatabaseAdapter> {
  state.__auvyraDatabase ??= open().catch((error: unknown) => {
    // Allow the next request to retry once the database is reachable.
    state.__auvyraDatabase = undefined;
    throw error;
  });
  return state.__auvyraDatabase;
}

export async function getDb(): Promise<DatabaseAdapter> {
  // While the demo resets, everyone else waits for the fresh station.
  while (state.__auvyraDatabaseHold) await state.__auvyraDatabaseHold;
  return connection();
}

/** Closes the connection; the next request opens a new one. */
export async function closeDb(): Promise<void> {
  const current = state.__auvyraDatabase;
  state.__auvyraDatabase = undefined;
  const database = await current?.catch(() => null);
  await database?.disconnect();
}

/** Runs work with the database to itself: other requests wait in getDb until it's done. */
export async function holdDb(work: (database: () => Promise<DatabaseAdapter>) => Promise<void>): Promise<void> {
  while (state.__auvyraDatabaseHold) await state.__auvyraDatabaseHold;
  const run = work(connection);
  state.__auvyraDatabaseHold = run.then(
    () => undefined,
    () => undefined,
  );
  try {
    await run;
  } finally {
    state.__auvyraDatabaseHold = undefined;
  }
}

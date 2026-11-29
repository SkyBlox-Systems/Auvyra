import "server-only";
import { readdir, rm } from "node:fs/promises";
import path from "node:path";
import { closeDb, getDb, holdDb } from "../db";
import { getEnv } from "../env";
import { pauseEmailQueue } from "../services/email";
import { isSetupComplete } from "../setup";
import { nextReset } from "./mode";
import { seedDemo } from "./seed";

/**
 * Puts the demo back to how it started: a fresh database file and an empty uploads folder, then the
 * sample station again. Requests that arrive meanwhile wait for it (see holdDb), so nobody sees
 * half a station. Runs at start-up if the demo isn't set up, and at the top of every hour.
 */
const shared = globalThis as typeof globalThis & { __auvyraDemoTimer?: ReturnType<typeof setTimeout> };

function sqliteFile(): string {
  const url = getEnv().DATABASE_URL;
  return url.startsWith("file:") ? url.slice("file:".length) : url;
}

const uploadsDir = () => process.env.UPLOADS_DIR ?? path.join(process.cwd(), "data", "uploads");

async function seed(database: () => Promise<import("@auvyra/database").DatabaseAdapter>): Promise<void> {
  const env = getEnv();
  await seedDemo(await database(), {
    appUrl: env.APP_URL, azuracastUrl: env.AUVYRA_DEMO_AZURACAST_URL, azuracastStation: env.AUVYRA_DEMO_STATION,
    discord: { applicationId: env.AUVYRA_DEMO_DISCORD_APP_ID, clientSecret: env.AUVYRA_DEMO_DISCORD_SECRET },
  });
}

export async function resetDemo(): Promise<void> {
  await holdDb(async (database) => {
    await closeDb();
    for (const suffix of ["", "-wal", "-shm"]) await rm(`${sqliteFile()}${suffix}`, { force: true });
    const uploads = uploadsDir();
    const names = await readdir(uploads).catch(() => [] as string[]);
    for (const name of names) await rm(path.join(uploads, name), { recursive: true, force: true });
    await seed(database);
  });
}

/** At start-up: set the demo up if this is a fresh server, then reset on every hour. */
export function startDemo(): void {
  pauseEmailQueue(true);
  void getDb()
    .then(async (db) => {
      if (!(await isSetupComplete(db))) await resetDemo();
    })
    .catch((error: unknown) => console.error("The demo couldn't set itself up:", error instanceof Error ? error.message : error));
  const schedule = () => {
    clearTimeout(shared.__auvyraDemoTimer);
    shared.__auvyraDemoTimer = setTimeout(() => {
      void resetDemo()
        .catch((error: unknown) => console.error("The demo couldn't reset:", error instanceof Error ? error.message : error))
        .finally(schedule);
    }, nextReset().getTime() - Date.now());
    shared.__auvyraDemoTimer.unref?.();
  };
  schedule();
}

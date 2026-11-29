import { getDb } from "./db";
import { getEnv } from "./env";
import { runBackupSchedule } from "./services/backups";

const CHECK_MS = 10 * 60 * 1000;

/** Makes each station's nightly backup once its chosen hour has come. Off until switched on in System Settings. */
export function startBackupWorker(): void {
  const shared = globalThis as typeof globalThis & { __auvyraBackupWorker?: boolean };
  if (shared.__auvyraBackupWorker) return;
  shared.__auvyraBackupWorker = true;
  const check = () => void getDb().then((db) => runBackupSchedule(db, getEnv().APP_URL).catch(() => undefined), () => undefined);
  setInterval(check, CHECK_MS).unref();
  check();
}

import { getDb } from "./db";
import { runUpdateSchedule } from "./services/updates";

const CHECK_MS = 10 * 60 * 1000;

/** Checks for a new Auvyra now and then, and installs it overnight when automatic updates are on. */
export function startUpdateWorker(): void {
  const shared = globalThis as typeof globalThis & { __auvyraUpdateWorker?: boolean };
  if (shared.__auvyraUpdateWorker) return;
  shared.__auvyraUpdateWorker = true;
  const check = () => void getDb().then((db) => runUpdateSchedule(db).catch(() => undefined), () => undefined);
  setInterval(check, CHECK_MS).unref();
  check();
}

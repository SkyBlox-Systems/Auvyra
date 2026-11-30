import { createWriteStream } from "node:fs";
import { mkdir, readdir, rename, rm, stat } from "node:fs/promises";
import path from "node:path";
import { once } from "node:events";
import type { DatabaseAdapter, Station, User } from "@auvyra/database";
import { z } from "zod";
import { can } from "../auth/permissions";
import { fieldErrors, type FormResult } from "../forms";
import { uploadsDirectory } from "./media";
import { deleteObject, listObjects, openBucket, putFile, storageProblem } from "./storage";
import { buildStationExport } from "./transfer";

const SETTINGS_KEY = "system.backups";
const STATE_KEY = "system.backups.state";

export const backupSettingsSchema = z.object({
  enabled: z.boolean().default(false),
  /** The hour it runs, in the station's own time. */
  hour: z.number().int().min(0).max(23).default(3),
  keep: z.number().int().min(1).max(60).default(7),
});

export type BackupSettings = z.infer<typeof backupSettingsSchema>;

const stateSchema = z.object({
  lastDay: z.string().default(""),
  lastError: z.string().default(""),
  /** The last time a copy went to S3-compatible storage, and why the last one didn't, if it didn't. */
  offsiteAt: z.string().default(""),
  offsiteError: z.string().default(""),
});

export interface BackupFile {
  name: string;
  bytes: number;
  madeAt: Date;
  /** Set when the station copies backups to S3-compatible storage: whether this one got there. */
  offsite?: { ok: true } | { ok: false; problem: string };
}

/**
 * Copies a backup to the station's S3-compatible storage, when it keeps backups there, and removes the
 * oldest copies there beyond `keep`. A copy that fails never spoils the backup on the server.
 */
async function copyOffsite(db: DatabaseAdapter, stationId: string, name: string, keep: number): Promise<BackupFile["offsite"]> {
  const bucket = await openBucket(db, stationId).catch(() => null);
  if (!bucket?.backups) return undefined;
  try {
    await putFile(bucket, `backups/${name}`, backupPath(name), "application/json");
    const there = (await listObjects(bucket, "backups/"))
      .map((key) => key.slice("backups/".length))
      .filter((other) => isBackupName(other, stationId))
      .toSorted((a, b) => b.localeCompare(a));
    await Promise.all(there.slice(keep).map((old) => deleteObject(bucket, `backups/${old}`).catch(() => undefined)));
    return { ok: true };
  } catch (error) {
    return { ok: false, problem: storageProblem(error) };
  }
}

/** Beside the uploads, which is on a volume in Docker, and never inside them: uploads are served to the public. */
export function backupsDirectory(): string {
  return process.env.BACKUPS_DIR ?? path.join(/*turbopackIgnore: true*/ uploadsDirectory(), "..", "backups");
}

const safeId = (stationId: string) => stationId.replace(/[^A-Za-z0-9]/g, "");
const prefix = (stationId: string) => `auvyra-backup-${safeId(stationId)}-`;
/** A name is only ever trusted if it has exactly this shape, so a download can never reach another file. */
const NAME = /^auvyra-backup-[A-Za-z0-9]+-\d{8}-\d{6}\.json$/;

export function isBackupName(name: string, stationId: string): boolean {
  return NAME.test(name) && name.startsWith(prefix(stationId));
}

export const backupPath = (name: string) => path.join(/*turbopackIgnore: true*/ backupsDirectory(), name);

export async function loadBackupSettings(db: DatabaseAdapter, stationId: string): Promise<BackupSettings> {
  const saved = await db.settings.get(stationId, SETTINGS_KEY);
  const parsed = backupSettingsSchema.safeParse(saved?.value ?? {});
  return parsed.success ? parsed.data : backupSettingsSchema.parse({});
}

export async function loadBackupState(db: DatabaseAdapter, stationId: string) {
  const saved = await db.settings.get(stationId, STATE_KEY);
  const parsed = stateSchema.safeParse(saved?.value ?? {});
  return parsed.success ? parsed.data : stateSchema.parse({});
}

/** Newest first. */
export async function listBackups(stationId: string): Promise<BackupFile[]> {
  const names = await readdir(backupsDirectory()).catch(() => [] as string[]);
  const files = await Promise.all(
    names
      .filter((name) => isBackupName(name, stationId))
      .map(async (name) => {
        const info = await stat(backupPath(name)).catch(() => null);
        return info ? [{ name, bytes: info.size, madeAt: info.mtime }] : [];
      }),
  );
  return files.flat().toSorted((a, b) => b.name.localeCompare(a.name));
}

async function write(stream: NodeJS.WritableStream, text: string): Promise<void> {
  if (!stream.write(text)) await once(stream, "drain");
}

/**
 * Writes one backup and deletes the oldest ones beyond `keep`. The file is the same
 * as System Settings' "everything" export, so it goes back in through Import.
 * Pictures are written one at a time: together they can be too long for a single string.
 */
export async function makeBackup(db: DatabaseAdapter, station: Station, appUrl: string, keep: number, now = new Date()): Promise<BackupFile> {
  const { media, ...rest } = await buildStationExport(db, station, "everything", appUrl);
  await mkdir(backupsDirectory(), { recursive: true });
  const stamp = now.toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);
  const name = `${prefix(station.id)}${stamp}.json`;
  // Written under another name first, so a backup cut short is never mistaken for a whole one.
  const partial = backupPath(`${name}.part`);
  const stream = createWriteStream(partial, { flags: "w" });
  try {
    await write(stream, `${JSON.stringify(rest).slice(0, -1)},"media":[`);
    for (const [index, item] of media.entries()) await write(stream, `${index > 0 ? "," : ""}${JSON.stringify(item)}`);
    await write(stream, "]}");
    stream.end();
    await once(stream, "finish");
    await rename(partial, backupPath(name));
  } catch (error) {
    stream.destroy();
    await rm(partial, { force: true });
    throw error;
  }
  const all = await listBackups(station.id);
  await Promise.all(all.slice(keep).map((file) => rm(backupPath(file.name), { force: true })));
  const info = await stat(backupPath(name));
  const offsite = await copyOffsite(db, station.id, name, keep);
  if (offsite) {
    const state = await loadBackupState(db, station.id);
    await db.settings.set(station.id, STATE_KEY, { ...state, ...(offsite.ok ? { offsiteAt: now.toISOString(), offsiteError: "" } : { offsiteError: offsite.problem }) });
  }
  return { name, bytes: info.size, madeAt: info.mtime, offsite };
}

interface Context {
  db: DatabaseAdapter;
  user: User;
  station: Station;
}

const DENIED: FormResult = { ok: false, message: "You do not have permission to manage backups." };

export async function saveBackupSettings({ db, user, station }: Context, input: unknown): Promise<FormResult> {
  if (!can(user.role, "system.manage")) return DENIED;
  const parsed = backupSettingsSchema.safeParse(input);
  if (!parsed.success) return fieldErrors(parsed.error);
  await db.settings.set(station.id, SETTINGS_KEY, parsed.data);
  await db.activityLogs.record({
    stationId: station.id,
    actorId: user.id,
    action: "system.backups_updated",
    summary: `${user.name} switched nightly backups ${parsed.data.enabled ? "on" : "off"}`,
  });
  return { ok: true, message: parsed.data.enabled ? "Nightly backups are on." : "Nightly backups are off." };
}

export async function backupNow({ db, user, station }: Context, appUrl: string): Promise<FormResult> {
  if (!can(user.role, "system.manage")) return DENIED;
  const { keep } = await loadBackupSettings(db, station.id);
  try {
    // A backup made by hand is kept alongside the nightly ones, and counts towards how many are kept.
    const made = await makeBackup(db, station, appUrl, keep);
    if (made.offsite && !made.offsite.ok) return { ok: false, message: `Backup made on the server, but it couldn't be copied to S3 storage: ${made.offsite.problem}` };
    if (made.offsite?.ok) {
      await db.activityLogs.record({ stationId: station.id, actorId: user.id, action: "system.backup_made", summary: `${user.name} made a backup` });
      return { ok: true, message: "Backup made, and copied to S3 storage." };
    }
  } catch {
    return { ok: false, message: "The backup could not be written. Check the server has free space and can write to its data folder." };
  }
  await db.activityLogs.record({ stationId: station.id, actorId: user.id, action: "system.backup_made", summary: `${user.name} made a backup` });
  return { ok: true, message: "Backup made." };
}

export async function deleteBackup({ user, station }: Context, name: string): Promise<FormResult> {
  if (!can(user.role, "system.manage")) return DENIED;
  if (!isBackupName(name, station.id)) return { ok: false, message: "That backup no longer exists." };
  await rm(backupPath(name), { force: true });
  return { ok: true };
}

function localDayAndHour(now: Date, timeZone: string): { day: string; hour: number } {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" }).formatToParts(now);
    const part = (type: string) => parts.find((item) => item.type === type)?.value ?? "";
    return { day: `${part("year")}-${part("month")}-${part("day")}`, hour: Number(part("hour")) };
  } catch {
    return { day: now.toISOString().slice(0, 10), hour: now.getUTCHours() };
  }
}

/** True once today's chosen hour has come and today has no backup yet. */
export function isBackupDue(settings: BackupSettings, lastDay: string, now: Date, timeZone: string): boolean {
  if (!settings.enabled) return false;
  const { day, hour } = localDayAndHour(now, timeZone);
  return hour >= settings.hour && lastDay !== day;
}

/** Called every few minutes. Each station is backed up once a day, and one failing does not stop the others. */
export async function runBackupSchedule(db: DatabaseAdapter, appUrl: string, now = new Date()): Promise<number> {
  const { items } = await db.stations.list({ perPage: 50 });
  let made = 0;
  for (const station of items) {
    const settings = await loadBackupSettings(db, station.id);
    const state = await loadBackupState(db, station.id);
    if (!isBackupDue(settings, state.lastDay, now, station.timezone)) continue;
    const { day } = localDayAndHour(now, station.timezone);
    try {
      await makeBackup(db, station, appUrl, settings.keep, now);
      await db.settings.set(station.id, STATE_KEY, { ...(await loadBackupState(db, station.id)), lastDay: day, lastError: "" });
      made += 1;
    } catch (error) {
      // The day is noted either way, so a full disk is reported once and not retried every ten minutes.
      await db.settings.set(station.id, STATE_KEY, { ...(await loadBackupState(db, station.id)), lastDay: day, lastError: error instanceof Error ? error.message.slice(0, 200) : "The backup failed." });
    }
  }
  return made;
}

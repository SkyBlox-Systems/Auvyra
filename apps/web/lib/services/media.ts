import { randomUUID } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import type { DatabaseAdapter, MediaAsset, User } from "@auvyra/database";
import { can } from "../auth/permissions";
import type { FormResult } from "../forms";
import { loadSystemConfig } from "../system-config";
import { deleteObject, getObject, openBucket, putObject } from "./storage";

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

export function uploadsDirectory(): string {
  return process.env.UPLOADS_DIR ?? path.join(/*turbopackIgnore: true*/ process.cwd(), "data", "uploads");
}

const storedPath = (storedName: string) => path.join(/*turbopackIgnore: true*/ uploadsDirectory(), storedName);

type ImageType = Pick<MediaAsset, "mimeType"> & { extension: "png" | "jpg" | "gif" | "webp" };

const startsWith = (bytes: Uint8Array, signature: number[], offset = 0) => signature.every((value, index) => bytes[offset + index] === value);

/**
 * Identifies an image from its first bytes, ignoring the name and the type the
 * browser claimed. SVG is left out on purpose, because it can carry scripts.
 */
export function detectImageType(bytes: Uint8Array): ImageType | null {
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return { mimeType: "image/png", extension: "png" };
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return { mimeType: "image/jpeg", extension: "jpg" };
  if (startsWith(bytes, [0x47, 0x49, 0x46, 0x38])) return { mimeType: "image/gif", extension: "gif" };
  if (startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) && startsWith(bytes, [0x57, 0x45, 0x42, 0x50], 8)) return { mimeType: "image/webp", extension: "webp" };
  return null;
}

const GB = 1024 ** 3;

/** How much the Media Library holds, and how much it may hold (null for no limit). */
export async function mediaStorage(db: DatabaseAdapter, stationId: string): Promise<{ usedBytes: number; limitBytes: number | null }> {
  const [usedBytes, config] = await Promise.all([db.mediaAssets.totalBytes(stationId), loadSystemConfig(db, stationId)]);
  const limit = config.storage.mediaLimitGb;
  return { usedBytes, limitBytes: limit === 0 ? null : limit * GB };
}

const inGb = (bytes: number) => `${(bytes / GB).toFixed(bytes < 10 * GB ? 1 : 0)} GB`;

/** Whether a file of this size still fits within the station's space for uploads. */
async function roomFor(db: DatabaseAdapter, stationId: string, size: number): Promise<FormResult> {
  const { usedBytes, limitBytes } = await mediaStorage(db, stationId);
  if (limitBytes === null || usedBytes + size <= limitBytes) return { ok: true };
  return {
    ok: false,
    message: `The Media Library is full: it holds ${inGb(usedBytes)} of the ${inGb(limitBytes)} allowed. Delete pictures you no longer use, or an owner can allow more under System settings.`,
  };
}

interface Context {
  db: DatabaseAdapter;
  user: User;
  stationId: string;
}

export async function uploadMedia(context: Context, file: { name: string; bytes: Uint8Array }): Promise<FormResult> {
  if (!can(context.user.role, "content.write")) return { ok: false, message: "You do not have permission to upload files." };
  return storeImage(context, file);
}

/** Checks and keeps an uploaded image, for a caller that has already checked the person may upload it. */
export async function storeImage({ db, user, stationId }: Context, file: { name: string; bytes: Uint8Array }): Promise<FormResult> {
  if (file.bytes.byteLength === 0) return { ok: false, message: "That file is empty." };
  if (file.bytes.byteLength > MAX_UPLOAD_BYTES) return { ok: false, message: "Images can be 10 MB at most." };
  const type = detectImageType(file.bytes);
  if (!type) return { ok: false, message: "Upload a PNG, JPEG, GIF or WebP image." };
  const room = await roomFor(db, stationId, file.bytes.byteLength);
  if (!room.ok) return room;

  const storedName = `${randomUUID()}.${type.extension}`;
  await saveStored(db, stationId, storedName, file.bytes, type.mimeType);
  try {
    const asset = await db.mediaAssets.create({
      stationId,
      uploadedBy: user.id,
      fileName: file.name.slice(0, 255) || "image",
      storedName,
      mimeType: type.mimeType,
      sizeBytes: file.bytes.byteLength,
    });
    return { ok: true, id: asset.id };
  } catch (error) {
    await removeStored(db, stationId, storedName);
    throw error;
  }
}

export async function deleteMedia({ db, user, stationId }: Context, id: string): Promise<FormResult> {
  const asset = await db.mediaAssets.findById(id);
  if (!asset || asset.stationId !== stationId) return { ok: false, message: "That file no longer exists." };
  if (!can(user.role, "content.edit_any") && asset.uploadedBy !== user.id) {
    return { ok: false, message: "You can only delete your own uploads." };
  }
  await db.mediaAssets.delete(id);
  await removeStored(db, stationId, asset.storedName);
  return { ok: true };
}

/** Where a picture is kept in S3-compatible storage, under the bucket's own folder. */
const bucketKey = (storedName: string) => `media/${storedName}`;

/**
 * Keeps a picture's file: in the station's S3-compatible storage when the Media Library uses it
 * (see storage.ts), and otherwise on the server, beside the database.
 */
export async function saveStored(db: DatabaseAdapter, stationId: string, storedName: string, bytes: Uint8Array, mimeType: string): Promise<void> {
  const bucket = await openBucket(db, stationId);
  if (bucket?.media) {
    await putObject(bucket, bucketKey(storedName), bytes, mimeType);
    return;
  }
  await mkdir(uploadsDirectory(), { recursive: true });
  await writeFile(storedPath(storedName), bytes, { flag: "wx" });
}

/** A picture's bytes: from the server if it's there, otherwise from the bucket. Null if neither has it. */
export async function readStored(db: DatabaseAdapter | null, stationId: string, storedName: string): Promise<Buffer | null> {
  const local = await readFile(storedPath(storedName)).catch(() => null);
  if (local || !db) return local;
  const bucket = await openBucket(db, stationId);
  return bucket ? getObject(bucket, bucketKey(storedName)) : null;
}

/** Removes a picture's file from wherever it is. */
async function removeStored(db: DatabaseAdapter, stationId: string, storedName: string): Promise<void> {
  await rm(storedPath(storedName), { force: true });
  const bucket = await openBucket(db, stationId).catch(() => null);
  if (bucket) await deleteObject(bucket, bucketKey(storedName)).catch(() => undefined);
}

/** A picture's bytes for the /media route. Throws when it can't be found anywhere. */
export async function readMedia(asset: MediaAsset, db: DatabaseAdapter | null = null): Promise<Buffer> {
  const bytes = await readStored(db, asset.stationId, asset.storedName);
  if (!bytes) throw new Error("missing");
  return bytes;
}

/**
 * Moves the pictures still on the server into the bucket, then frees their space on the server.
 * Each one is only removed from the server once the bucket has it. Returns how many moved.
 */
export async function moveUploadsToBucket({ db, user, stationId }: Context): Promise<FormResult> {
  if (!can(user.role, "system.manage")) return { ok: false, message: "Only an owner can move the Media Library." };
  const bucket = await openBucket(db, stationId);
  if (!bucket?.media) return { ok: false, message: "Save S3 storage for the Media Library first." };
  let moved = 0;
  let failed = 0;
  for (let page = 1; ; page += 1) {
    const result = await db.mediaAssets.list(stationId, { page, perPage: 100 });
    for (const asset of result.items) {
      const local = await readFile(storedPath(asset.storedName)).catch(() => null);
      if (!local) continue;
      try {
        await putObject(bucket, bucketKey(asset.storedName), local, asset.mimeType);
        const back = await getObject(bucket, bucketKey(asset.storedName));
        if (!back || back.byteLength !== local.byteLength) throw new Error("not there");
        await rm(storedPath(asset.storedName), { force: true });
        moved += 1;
      } catch {
        failed += 1;
      }
    }
    if (page >= result.totalPages) break;
  }
  if (failed > 0) return { ok: false, message: `Moved ${moved}. ${failed} couldn't be moved and stay on the server: try again shortly.` };
  return { ok: true, message: moved === 0 ? "Nothing to move: every picture is already in the bucket." : `Moved ${moved} ${moved === 1 ? "picture" : "pictures"} into the bucket.` };
}

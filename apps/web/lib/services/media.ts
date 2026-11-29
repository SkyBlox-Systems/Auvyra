import { randomUUID } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import type { DatabaseAdapter, MediaAsset, User } from "@auvyra/database";
import { can } from "../auth/permissions";
import type { FormResult } from "../forms";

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

  const storedName = `${randomUUID()}.${type.extension}`;
  await mkdir(uploadsDirectory(), { recursive: true });
  await writeFile(storedPath(storedName), file.bytes, { flag: "wx" });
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
    await rm(storedPath(storedName), { force: true });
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
  await rm(storedPath(asset.storedName), { force: true });
  return { ok: true };
}

export function readMedia(asset: MediaAsset): Promise<Buffer> {
  return readFile(storedPath(asset.storedName));
}

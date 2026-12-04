import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import http from "node:http";
import https from "node:https";
import { DeleteObjectCommand, GetObjectCommand, HeadBucketCommand, ListObjectsV2Command, PutObjectCommand, S3Client, S3ServiceException } from "@aws-sdk/client-s3";
import { AzuraCastError, createGuardedLookup, parseTargetUrl } from "@auvyra/azuracast";
import { decryptSecret, encryptSecret } from "@auvyra/config";
import type { DatabaseAdapter, User } from "@auvyra/database";
import { z } from "zod";
import { can } from "../auth/permissions";
import { getEnv } from "../env";
import { fieldErrors, type FormResult } from "../forms";

/**
 * S3-compatible storage: AWS S3, Cloudflare R2, Backblaze B2, Wasabi, DigitalOcean Spaces, MinIO and
 * the rest. It can hold the Media Library's pictures, so they don't fill the server's disk, and keep a
 * copy of each nightly backup somewhere other than the server. The bucket can stay private: pictures
 * are still served from the station's own /media addresses.
 */

const SETTINGS_KEY = "storage.s3";
const secretContext = (stationId: string) => `storage:${stationId}:s3`;

const savedSchema = z.object({
  endpoint: z.string().default(""),
  region: z.string().default(""),
  bucket: z.string().default(""),
  prefix: z.string().default(""),
  accessKeyId: z.string().default(""),
  /** Encrypted with ENCRYPTION_KEY, bound to the station. Never sent to the browser. */
  secret: z.string().default(""),
  pathStyle: z.boolean().default(true),
  media: z.boolean().default(false),
  backups: z.boolean().default(false),
});

type Saved = z.infer<typeof savedSchema>;

/** What the dashboard's form sends. An empty secret keeps the one already saved. */
export const storageInputSchema = z.object({
  endpoint: z.union([z.literal(""), z.string().trim().max(300).url("Enter the full address, such as https://s3.eu-west-2.amazonaws.com")]),
  region: z.string().trim().max(60).default(""),
  bucket: z.union([z.literal(""), z.string().trim().regex(/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/, "Bucket names are 3 to 63 lower-case letters, numbers, dots and dashes")]),
  prefix: z
    .string()
    .trim()
    .max(100)
    .regex(/^[A-Za-z0-9/_.-]*$/, "Use letters, numbers, dashes, dots and slashes only")
    .refine((value) => !value.split("/").includes(".."), "That folder isn't allowed")
    .transform((value) => value.replace(/^\/+|\/+$/g, "")),
  accessKeyId: z.string().trim().max(200),
  secret: z.string().max(400).default(""),
  pathStyle: z.boolean(),
  media: z.boolean(),
  backups: z.boolean(),
});

export type { Bucket };

export type StorageInput = z.input<typeof storageInputSchema>;

/** The settings without the secret, for the dashboard. */
export interface StorageView {
  endpoint: string;
  region: string;
  bucket: string;
  prefix: string;
  accessKeyId: string;
  hasSecret: boolean;
  pathStyle: boolean;
  media: boolean;
  backups: boolean;
}

async function loadSaved(db: DatabaseAdapter, stationId: string): Promise<Saved> {
  const parsed = savedSchema.safeParse((await db.settings.get(stationId, SETTINGS_KEY))?.value ?? {});
  return parsed.success ? parsed.data : savedSchema.parse({});
}

export async function loadStorageView(db: DatabaseAdapter, stationId: string): Promise<StorageView> {
  const { secret, ...rest } = await loadSaved(db, stationId);
  return { ...rest, hasSecret: secret !== "" };
}

/** Everything needed to reach the bucket, or null when it isn't set up. */
interface Bucket {
  client: S3Client;
  bucket: string;
  prefix: string;
  media: boolean;
  backups: boolean;
}

const complete = (saved: Saved) => Boolean(saved.endpoint && saved.bucket && saved.accessKeyId && saved.secret);

function clientFor(saved: Pick<Saved, "endpoint" | "region" | "accessKeyId" | "pathStyle">, secretAccessKey: string): S3Client {
  const allowPrivateNetworks = getEnv().AZURACAST_ALLOW_PRIVATE_NETWORKS;
  // The same rules as every other address the server is given: no cloud metadata, and no private
  // network unless the server allows it, checked on the address actually connected to.
  parseTargetUrl(saved.endpoint, { allowPrivateNetworks });
  const lookup = createGuardedLookup({ allowPrivateNetworks });
  return new S3Client({
    endpoint: saved.endpoint,
    region: saved.region || "auto",
    forcePathStyle: saved.pathStyle,
    credentials: { accessKeyId: saved.accessKeyId, secretAccessKey },
    requestHandler: { httpAgent: new http.Agent({ lookup, keepAlive: true }), httpsAgent: new https.Agent({ lookup, keepAlive: true }), requestTimeout: 30_000, connectionTimeout: 10_000 },
    maxAttempts: 2,
  });
}

// One client per station, made again whenever the settings change. On globalThis, so a change saved
// from a server action reaches the routes too: each has its own copy of this module.
const shared = globalThis as typeof globalThis & { __auvyraBuckets?: Map<string, { key: string; bucket: Bucket | null }> };
const buckets = (shared.__auvyraBuckets ??= new Map());

export async function openBucket(db: DatabaseAdapter, stationId: string): Promise<Bucket | null> {
  const saved = await loadSaved(db, stationId);
  const key = JSON.stringify(saved);
  const cached = buckets.get(stationId);
  if (cached?.key === key) return cached.bucket;
  let bucket: Bucket | null = null;
  if (complete(saved)) {
    try {
      const secret = decryptSecret(saved.secret, getEnv().ENCRYPTION_KEY, secretContext(stationId));
      bucket = { client: clientFor(saved, secret), bucket: saved.bucket, prefix: saved.prefix ? `${saved.prefix}/` : "", media: saved.media, backups: saved.backups };
    } catch {
      bucket = null;
    }
  }
  buckets.set(stationId, { key, bucket });
  return bucket;
}

const missing = (error: unknown) => error instanceof S3ServiceException && (error.name === "NoSuchKey" || error.name === "NotFound" || error.$metadata?.httpStatusCode === 404);

export async function putObject(bucket: Bucket, key: string, body: Uint8Array | Buffer, contentType: string): Promise<void> {
  await bucket.client.send(new PutObjectCommand({ Bucket: bucket.bucket, Key: bucket.prefix + key, Body: body, ContentType: contentType }));
}

/** Uploads a file from the server's disk as it's read, so a large backup never has to fit in memory. */
export async function putFile(bucket: Bucket, key: string, file: string, contentType: string): Promise<void> {
  const { size } = await stat(file);
  await bucket.client.send(new PutObjectCommand({ Bucket: bucket.bucket, Key: bucket.prefix + key, Body: createReadStream(file), ContentLength: size, ContentType: contentType }));
}

/** The object's bytes, or null if it isn't there. */
export async function getObject(bucket: Bucket, key: string): Promise<Buffer | null> {
  try {
    const answer = await bucket.client.send(new GetObjectCommand({ Bucket: bucket.bucket, Key: bucket.prefix + key }));
    return answer.Body ? Buffer.from(await answer.Body.transformToByteArray()) : null;
  } catch (error) {
    if (missing(error)) return null;
    throw error;
  }
}

export async function deleteObject(bucket: Bucket, key: string): Promise<void> {
  await bucket.client.send(new DeleteObjectCommand({ Bucket: bucket.bucket, Key: bucket.prefix + key }));
}

/** The names under a folder, without the station's own prefix. At most a thousand, which is plenty here. */
export async function listObjects(bucket: Bucket, folder: string): Promise<string[]> {
  const answer = await bucket.client.send(new ListObjectsV2Command({ Bucket: bucket.bucket, Prefix: bucket.prefix + folder, MaxKeys: 1000 }));
  return (answer.Contents ?? []).flatMap((item) => (item.Key ? [item.Key.slice(bucket.prefix.length)] : []));
}

/** What went wrong, in words an owner can act on. Nothing from the provider's reply is passed on as it is. */
export function storageProblem(error: unknown): string {
  if (error instanceof AzuraCastError) return error.code === "blocked_url" ? "That address isn't allowed. Auvyra won't connect to private or internal addresses unless the server allows it." : error.message;
  if (error instanceof S3ServiceException) {
    const status = error.$metadata?.httpStatusCode;
    if (error.name === "NoSuchBucket" || status === 404) return "That bucket doesn't exist at that address. Check the bucket name and the endpoint.";
    if (status === 401 || status === 403 || /AccessDenied|InvalidAccessKeyId|SignatureDoesNotMatch/.test(error.name)) return "The storage refused the keys. Check the access key and secret, and that they may read and write this bucket.";
    if (status === 301 || error.name === "PermanentRedirect" || error.name === "AuthorizationHeaderMalformed") return "The bucket is in another region. Check the region, or the endpoint for that region.";
    return `The storage answered with an error${status ? ` (${status})` : ""}.`;
  }
  const code = (error as { code?: string; cause?: { code?: string } } | null)?.code ?? (error as { cause?: { code?: string } } | null)?.cause?.code;
  if (code === "ENOTFOUND" || code === "EAI_AGAIN") return "That address couldn't be found. Check the endpoint.";
  if (code === "ECONNREFUSED" || code === "ETIMEDOUT" || code === "ECONNRESET") return "The storage couldn't be reached. Check the endpoint, and that the server can reach it.";
  return "The storage couldn't be reached.";
}

/** Writes, reads back and deletes a small file, so a test proves the keys can do everything Auvyra needs. */
async function proveBucket(bucket: Bucket): Promise<void> {
  const key = `auvyra-check-${Date.now().toString(36)}.txt`;
  const body = Buffer.from("Auvyra checked it can use this bucket. This file is deleted straight away.");
  await bucket.client.send(new HeadBucketCommand({ Bucket: bucket.bucket }));
  await putObject(bucket, key, body, "text/plain");
  const back = await getObject(bucket, key);
  await deleteObject(bucket, key);
  if (!back || !back.equals(body)) throw new Error("read-back");
}

interface Context {
  db: DatabaseAdapter;
  user: User;
  stationId: string;
}

const DENIED: FormResult = { ok: false, message: "Only an owner can change where files are stored." };

/**
 * Whether a blank secret may stand for the saved one: only with the same endpoint and access key.
 * Otherwise the saved secret could be used to sign requests to a server of someone else's choosing.
 */
const sameAccount = (saved: { endpoint: string; accessKeyId: string }, typed: { endpoint: string; accessKeyId: string }) =>
  saved.endpoint.replace(/\/+$/, "").toLowerCase() === typed.endpoint.replace(/\/+$/, "").toLowerCase() && saved.accessKeyId === typed.accessKeyId;
const RETYPE: FormResult = { ok: false, fields: { secret: "Enter the secret again: the endpoint or access key has changed." } };

/** Saves the settings, after checking they work when anything is to be stored there. */
export async function saveStorage({ db, user, stationId }: Context, input: unknown): Promise<FormResult> {
  if (!can(user.role, "system.manage")) return DENIED;
  const parsed = storageInputSchema.safeParse(input);
  if (!parsed.success) return fieldErrors(parsed.error);
  const values = parsed.data;
  const current = await loadSaved(db, stationId);
  if (!values.secret && current.secret && !sameAccount(current, values)) return RETYPE;
  const secret = values.secret ? encryptSecret(values.secret, getEnv().ENCRYPTION_KEY, secretContext(stationId)) : current.secret;
  const next: Saved = { endpoint: values.endpoint, region: values.region, bucket: values.bucket, prefix: values.prefix, accessKeyId: values.accessKeyId, secret, pathStyle: values.pathStyle, media: values.media, backups: values.backups };
  const using = next.media || next.backups;
  if (using && !complete(next)) return { ok: false, message: "Fill in the endpoint, bucket, access key and secret before storing anything there." };
  if (using) {
    try {
      const plain = values.secret || decryptSecret(current.secret, getEnv().ENCRYPTION_KEY, secretContext(stationId));
      await proveBucket({ client: clientFor(next, plain), bucket: next.bucket, prefix: next.prefix ? `${next.prefix}/` : "", media: next.media, backups: next.backups });
    } catch (error) {
      return { ok: false, message: `Not saved: ${storageProblem(error)}` };
    }
  }
  await db.settings.set(stationId, SETTINGS_KEY, next);
  buckets.delete(stationId);
  return { ok: true, message: using ? "Saved. Auvyra checked it can write to the bucket." : "Saved." };
}

/** Tries the settings as typed, without saving them. */
export async function testStorage({ db, user, stationId }: Context, input: unknown): Promise<FormResult> {
  if (!can(user.role, "system.manage")) return DENIED;
  const parsed = storageInputSchema.safeParse(input);
  if (!parsed.success) return fieldErrors(parsed.error);
  const values = parsed.data;
  const current = await loadSaved(db, stationId);
  if (!values.endpoint || !values.bucket || !values.accessKeyId || !(values.secret || current.secret)) return { ok: false, message: "Fill in the endpoint, bucket, access key and secret first." };
  if (!values.secret && !sameAccount(current, values)) return RETYPE;
  try {
    const plain = values.secret || decryptSecret(current.secret, getEnv().ENCRYPTION_KEY, secretContext(stationId));
    await proveBucket({ client: clientFor(values, plain), bucket: values.bucket, prefix: values.prefix ? `${values.prefix}/` : "", media: false, backups: false });
    return { ok: true, message: "It works: Auvyra wrote a file to the bucket, read it back and deleted it." };
  } catch (error) {
    return { ok: false, message: storageProblem(error) };
  }
}

/** Forgets the keys, after which nothing more is stored there. Files already in the bucket stay. */
export async function forgetStorage({ db, user, stationId }: Context): Promise<FormResult> {
  if (!can(user.role, "system.manage")) return DENIED;
  await db.settings.delete(stationId, SETTINGS_KEY);
  buckets.delete(stationId);
  return { ok: true, message: "Removed. Pictures already in the bucket stay there: copy them back before deleting the bucket." };
}

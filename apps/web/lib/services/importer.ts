import { AzuraCastError, guardedGet } from "@auvyra/azuracast";
import type { DatabaseAdapter, Station, User } from "@auvyra/database";
import { can } from "../auth/permissions";
import { getEnv } from "../env";
import { applyImport, previewImport, type ImportPreview, type ImportResult } from "../import/apply";
import { fromCsv } from "../import/csv";
import { fromLibreTime } from "../import/libretime";
import { IMPORT_KINDS, type ImportBundle, type ImportKind } from "../import/types";
import { fromWordPressExport, fromWordPressSite, siteBase, type FetchJson } from "../import/wordpress";
import { readableAddress } from "../readable-address";
import { MAX_UPLOAD_BYTES, storeImage } from "./media";

/**
 * Moving to Auvyra from another dashboard. The station's owner points it at their old WordPress site
 * or LibreTime, or uploads a WordPress export or a spreadsheet; Auvyra shows what it found, then
 * imports what they choose. Reading the source again for the import keeps nothing half-done on the
 * server between the two steps.
 */

export type ImportSource = "wordpress-site" | "wordpress-file" | "libretime" | "csv";
export const MAX_IMPORT_FILE_BYTES = 10 * 1024 * 1024;

interface Context {
  db: DatabaseAdapter;
  user: User;
  station: Station;
}

export interface ImportRequest {
  source: ImportSource;
  address: string;
  file: { name: string; text: string } | null;
  /** For a spreadsheet: what it holds, or "auto" to tell from its headings. */
  csvKind: ImportKind | "auto";
}

export type Outcome<T> = { ok: true; value: T } | { ok: false; message: string };

/** JSON from the old site, through the same guard as webhooks: never a private network unless allowed. */
const fetchJson: FetchJson = async (url) => {
  const response = await guardedGet(url, { allowPrivateNetworks: getEnv().AZURACAST_ALLOW_PRIVATE_NETWORKS, maxBytes: 20 * 1024 * 1024, accept: "application/json", timeoutMs: 30_000 });
  let json: unknown = null;
  try {
    json = JSON.parse(Buffer.from(response.bytes).toString("utf8").replace(/^\uFEFF/, ""));
  } catch {
    // Not JSON: an HTML error page, usually. The status says enough.
  }
  return { status: response.status, json };
};

const problem = (error: unknown) =>
  error instanceof AzuraCastError
    ? error.code === "blocked_url"
      ? `Auvyra won't connect to that address: ${error.message}`
      : error.code === "timeout"
        ? "That site took too long to answer."
        : "That site couldn't be reached. Check the address."
    : error instanceof Error && error.name !== "TypeError"
      ? error.message
      : "That site couldn't be reached. Check the address.";

async function read(request: ImportRequest): Promise<Outcome<ImportBundle>> {
  try {
    if (request.source === "wordpress-site" || request.source === "libretime") {
      const base = siteBase(request.address);
      if (!base) return { ok: false, message: "Enter the site's address, such as radio.example.com." };
      return { ok: true, value: request.source === "libretime" ? await fromLibreTime(base, fetchJson) : await fromWordPressSite(base, fetchJson) };
    }
    if (!request.file) return { ok: false, message: "Choose a file first." };
    if (request.source === "wordpress-file") return { ok: true, value: fromWordPressExport(request.file.text, request.file.name) };
    return { ok: true, value: fromCsv(request.file.text, request.csvKind, request.file.name) };
  } catch (error) {
    return { ok: false, message: problem(error) };
  }
}

const allowed = (user: User) => can(user.role, "system.manage");

export async function previewStationImport(context: Context, request: ImportRequest): Promise<Outcome<ImportPreview>> {
  if (!allowed(context.user)) return { ok: false, message: "Only the station's owner can import." };
  const bundle = await read(request);
  if (!bundle.ok) return bundle;
  return { ok: true, value: await previewImport(context, bundle.value) };
}

export async function runStationImport(context: Context, request: ImportRequest, choices: { kinds: string[]; copyImages: boolean; subscribersConsented: boolean }): Promise<Outcome<ImportResult>> {
  if (!allowed(context.user)) return { ok: false, message: "Only the station's owner can import." };
  const kinds = choices.kinds.filter((kind): kind is ImportKind => (IMPORT_KINDS as string[]).includes(kind));
  if (kinds.length === 0) return { ok: false, message: "Choose at least one thing to import." };
  const bundle = await read(request);
  if (!bundle.ok) return bundle;

  const base = getEnv().APP_URL.replace(/\/$/, "");
  const copyImage = async (url: string) => {
    const download = await guardedGet(url, { allowPrivateNetworks: getEnv().AZURACAST_ALLOW_PRIVATE_NETWORKS, maxBytes: MAX_UPLOAD_BYTES, accept: "image/*", timeoutMs: 15_000 });
    if (download.status !== 200) return null;
    // A name with a stray % in it, such as "100%.png", can't be decoded, so it is used as it is.
    const last = new URL(download.url).pathname.split("/").pop() || "image";
    const name = (readableAddress(last) ?? last).slice(0, 200);
    const stored = await storeImage({ db: context.db, user: context.user, stationId: context.station.id }, { name, bytes: download.bytes });
    return stored.ok && stored.id ? `${base}/media/${stored.id}` : null;
  };
  return { ok: true, value: await applyImport(context, bundle.value, { kinds, copyImages: choices.copyImages, subscribersConsented: choices.subscribersConsented }, copyImage) };
}

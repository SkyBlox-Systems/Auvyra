"use server";

import { revalidatePath } from "next/cache";
import { getDashboardContext } from "@/lib/auth/guards";
import { getDb } from "@/lib/db";
import { demoLock } from "@/lib/demo/mode";
import type { ImportPreview, ImportResult } from "@/lib/import/apply";
import { IMPORT_KINDS, type ImportKind } from "@/lib/import/types";
import { MAX_IMPORT_FILE_BYTES, previewStationImport, runStationImport, type ImportRequest, type ImportSource, type Outcome } from "@/lib/services/importer";

const SOURCES: ImportSource[] = ["wordpress-site", "wordpress-file", "libretime", "csv"];

async function requestFrom(form: FormData): Promise<Outcome<ImportRequest>> {
  const source = String(form.get("source") ?? "") as ImportSource;
  if (!SOURCES.includes(source)) return { ok: false, message: "Choose where you're importing from." };
  const csvKind = String(form.get("csvKind") ?? "auto");
  const upload = form.get("file");
  let file: ImportRequest["file"] = null;
  if (upload instanceof File && upload.size > 0) {
    if (upload.size > MAX_IMPORT_FILE_BYTES) {
      return { ok: false, message: source === "wordpress-file" ? "That file is over 10 MB. In WordPress's Tools, Export, export posts and pages separately, and import each file." : "That file is over 10 MB. Split it into smaller files." };
    }
    file = { name: upload.name.slice(0, 120), text: await upload.text() };
  }
  return {
    ok: true,
    value: {
      source,
      address: String(form.get("address") ?? "").slice(0, 500),
      file,
      csvKind: csvKind === "auto" || (IMPORT_KINDS as string[]).includes(csvKind) ? (csvKind as ImportKind | "auto") : "auto",
    },
  };
}

async function context() {
  const { user, station } = await getDashboardContext();
  return { db: await getDb(), user, station };
}

/** Reads the source and says what's in it. Saves nothing. */
export async function previewImportAction(form: FormData): Promise<Outcome<ImportPreview>> {
  // Locked in the demo too: anyone can sign in there, and this makes the server download from wherever it is told.
  const locked = await demoLock();
  if (locked) return { ok: false, message: locked.message };
  const request = await requestFrom(form);
  if (!request.ok) return request;
  return previewStationImport(await context(), request.value);
}

export async function runImportAction(form: FormData): Promise<Outcome<ImportResult>> {
  const locked = await demoLock();
  if (locked) return { ok: false, message: locked.message };
  const request = await requestFrom(form);
  if (!request.ok) return request;
  const result = await runStationImport(await context(), request.value, {
    kinds: form.getAll("kinds").map(String),
    copyImages: form.get("copyImages") === "on",
    subscribersConsented: form.get("consent") === "on",
  });
  if (result.ok) revalidatePath("/dashboard", "layout");
  return result;
}

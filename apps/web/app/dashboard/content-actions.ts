"use server";

import { demoSafe } from "@/lib/demo/mode";
import { revalidatePath } from "next/cache";
import { getDashboardContext } from "@/lib/auth/guards";
import { getDb } from "@/lib/db";
import type { FormResult } from "@/lib/forms";
import { contentKindSchema, deleteContent, saveContent } from "@/lib/services/content";

async function context() {
  const { user, station } = await getDashboardContext();
  return { db: await getDb(), user, stationId: station.id };
}

export async function saveContentAction(kind: unknown, id: string | null, input: unknown): Promise<FormResult> {
  const parsedKind = contentKindSchema.safeParse(kind);
  if (!parsedKind.success) return { ok: false, message: "Unknown content type." };
  const result = await saveContent(await context(), parsedKind.data, id, await demoSafe(input));
  if (result.ok) revalidatePath("/dashboard", "layout");
  return result;
}

export async function deleteContentAction(kind: unknown, id: string): Promise<FormResult> {
  const parsedKind = contentKindSchema.safeParse(kind);
  if (!parsedKind.success) return { ok: false, message: "Unknown content type." };
  const result = await deleteContent(await context(), parsedKind.data, id);
  if (result.ok) revalidatePath("/dashboard", "layout");
  return result;
}

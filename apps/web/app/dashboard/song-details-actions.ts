"use server";

import { revalidatePath } from "next/cache";
import { getDashboardContext, requirePermission } from "@/lib/auth/guards";
import { getDb } from "@/lib/db";
import { demoLock } from "@/lib/demo/mode";
import type { FormResult } from "@/lib/forms";
import { saveLyricsOffset, startMeasuringLyricsTiming } from "@/lib/services/lyrics-timing";
import { saveSongDetails } from "@/lib/services/song-details";

export async function saveSongDetailsAction(input: unknown): Promise<FormResult> {
  const locked = await demoLock();
  if (locked) return locked;
  const user = await requirePermission("integrations.manage");
  const { station } = await getDashboardContext();
  const result = await saveSongDetails({ db: await getDb(), user, stationId: station.id }, input);
  if (result.ok) revalidatePath("/dashboard/integrations");
  return result;
}

export async function saveLyricsOffsetAction(input: unknown): Promise<FormResult> {
  const locked = await demoLock();
  if (locked) return locked;
  const user = await requirePermission("integrations.manage");
  const { station } = await getDashboardContext();
  const result = await saveLyricsOffset({ db: await getDb(), user, stationId: station.id }, input);
  if (result.ok) revalidatePath("/dashboard/integrations");
  return result;
}

export async function measureLyricsTimingAction(): Promise<FormResult> {
  const locked = await demoLock();
  if (locked) return locked;
  const user = await requirePermission("integrations.manage");
  const { station } = await getDashboardContext();
  return startMeasuringLyricsTiming({ db: await getDb(), user, stationId: station.id });
}

"use server";

import { demoSafe } from "@/lib/demo/mode";
import { recordKindSchema } from "@auvyra/database";
import { getDashboardContext } from "@/lib/auth/guards";
import { getDb } from "@/lib/db";
import type { FormResult } from "@/lib/forms";
import { deleteRecord, drawWinner, removeSubscriber, saveCompetition, saveEvent, savePoll, setRecordStatus } from "@/lib/services/community";

async function context() {
  const { user, station } = await getDashboardContext();
  return { db: await getDb(), user, stationId: station.id };
}

const UNKNOWN: FormResult = { ok: false, message: "Unknown record." };

export async function savePollAction(id: string | null, input: unknown) {
  return savePoll(await context(), id, input);
}

export async function saveCompetitionAction(id: string | null, input: unknown) {
  return saveCompetition(await context(), id, await demoSafe(input));
}

export async function saveEventAction(id: string | null, input: unknown) {
  return saveEvent(await context(), id, await demoSafe(input));
}

export async function setRecordStatusAction(kind: unknown, id: string, status: unknown) {
  const parsed = recordKindSchema.safeParse(kind);
  return parsed.success ? setRecordStatus(await context(), parsed.data, id, status) : UNKNOWN;
}

export async function deleteRecordAction(kind: unknown, id: string) {
  const parsed = recordKindSchema.safeParse(kind);
  return parsed.success ? deleteRecord(await context(), parsed.data, id) : UNKNOWN;
}

export async function drawWinnerAction(id: string) {
  return drawWinner(await context(), id);
}

export async function removeSubscriberAction(id: string) {
  return removeSubscriber(await context(), id);
}

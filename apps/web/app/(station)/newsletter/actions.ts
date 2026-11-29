"use server";

import { getDb } from "@/lib/db";
import type { FormResult } from "@/lib/forms";
import { confirmSubscription, unsubscribe } from "@/lib/services/email";

async function stationId() {
  const db = await getDb();
  const { items } = await db.stations.list({ perPage: 1 });
  return { db, id: items[0]?.id };
}

export async function confirmSubscriptionAction(id: string, token: string): Promise<FormResult> {
  const { db, id: station } = await stationId();
  return station ? confirmSubscription(db, station, String(id), String(token)) : { ok: false };
}

export async function unsubscribeAction(id: string, token: string): Promise<FormResult> {
  const { db, id: station } = await stationId();
  return station ? unsubscribe(db, station, String(id), String(token)) : { ok: false };
}

"use server";

import { demoLock, isDemo } from "@/lib/demo/mode";
import { getDashboardContext, requirePermission } from "@/lib/auth/guards";
import { getDb } from "@/lib/db";
import type { FormResult } from "@/lib/forms";
import { prepareSupportReport, sendSupportReport, talkToSupport, type ConversationResult, type SupportPreview, type SupportResult } from "@/lib/services/support";
import { endDebugAccess } from "@/lib/services/support-access";

/** Gathers the report to show. Nothing is sent. */
export async function prepareSupportReportAction(): Promise<SupportPreview> {
  await requirePermission("system.manage");
  const { station } = await getDashboardContext();
  // The report describes the server and its recent errors, which visitors to the demo don't need to see.
  if (isDemo()) return { station: { name: station.name, url: "", auvyraVersion: "" }, sections: [], errors: [] };
  return prepareSupportReport({ db: await getDb(), station });
}

/** Sends what the admin looked over and kept. */
export async function sendSupportReportAction(input: unknown): Promise<SupportResult> {
  const locked = await demoLock();
  if (locked) return locked;
  const user = await requirePermission("system.manage");
  const { station } = await getDashboardContext();
  return sendSupportReport({ db: await getDb(), user, station }, input);
}

/** Reads a conversation with the Auvyra team, after adding a reply to it if there is one. */
export async function supportConversationAction(reference: string, text: string | null): Promise<ConversationResult> {
  if (text !== null) {
    const locked = await demoLock();
    if (locked) return { ok: false, message: locked.message };
  }
  await requirePermission("system.manage");
  return talkToSupport(await getDb(), String(reference).slice(0, 40), text === null ? null : String(text).slice(0, 6000));
}

/** Stops the Auvyra team's debug access straight away. */
export async function endDebugAccessAction(): Promise<FormResult> {
  const locked = await demoLock();
  if (locked) return locked;
  const user = await requirePermission("system.manage");
  const { station } = await getDashboardContext();
  return endDebugAccess({ db: await getDb(), user, stationId: station.id });
}

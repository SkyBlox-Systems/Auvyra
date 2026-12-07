"use server";

import { getDashboardContext } from "@/lib/auth/guards";
import { getDb } from "@/lib/db";
import { demoLock } from "@/lib/demo/mode";
import { hideChatMessage, muteChatSender, postStaffChat } from "@/lib/services/chat";

async function context() {
  const { user, station } = await getDashboardContext();
  return { db: await getDb(), user, stationId: station.id };
}

export async function postStaffChatAction(message: unknown) {
  // On the demo, visitors would be posting to the public chat as the station.
  const locked = await demoLock();
  if (locked) return locked;
  return postStaffChat(await context(), message);
}

export async function hideChatAction(id: string) {
  return hideChatMessage(await context(), String(id));
}

export async function muteChatAction(id: string) {
  return muteChatSender(await context(), String(id));
}

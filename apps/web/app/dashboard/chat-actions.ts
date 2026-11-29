"use server";

import { getDashboardContext } from "@/lib/auth/guards";
import { getDb } from "@/lib/db";
import { hideChatMessage, muteChatSender, postStaffChat } from "@/lib/services/chat";

async function context() {
  const { user, station } = await getDashboardContext();
  return { db: await getDb(), user, stationId: station.id };
}

export async function postStaffChatAction(message: unknown) {
  return postStaffChat(await context(), message);
}

export async function hideChatAction(id: string) {
  return hideChatMessage(await context(), String(id));
}

export async function muteChatAction(id: string) {
  return muteChatSender(await context(), String(id));
}

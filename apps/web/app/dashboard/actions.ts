"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { STATION_COOKIE } from "@/lib/auth/constants";
import { requireUser } from "@/lib/auth/guards";
import { endSession } from "@/lib/auth/session";
import { getDb } from "@/lib/db";

export async function signOut() {
  await endSession();
  redirect("/login");
}

export async function selectStation(stationId: string) {
  await requireUser();
  const db = await getDb();
  const station = await db.stations.findById(stationId);
  if (!station) return;
  (await cookies()).set(STATION_COOKIE, station.id, { httpOnly: true, sameSite: "lax", path: "/" });
  revalidatePath("/dashboard", "layout");
}

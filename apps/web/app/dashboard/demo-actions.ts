"use server";

import { revalidatePath } from "next/cache";
import { getDashboardContext } from "@/lib/auth/guards";
import { getDb } from "@/lib/db";
import { isDemoOwner } from "@/lib/demo/mode";
import { forgetStartingPoint, writeStartingPoint } from "@/lib/demo/reset";
import { getEnv } from "@/lib/env";
import type { FormResult } from "@/lib/forms";
import { buildStationExport } from "@/lib/services/transfer";

const ONLY_THE_OWNER: FormResult = { ok: false, message: "Only the demo's own owner can change what it starts from." };

/**
 * Makes the demo, as it is now, what every reset brings back: its design, pages, content and pictures.
 * Visitors' changes still go at each reset; this only changes what they start from.
 */
export async function saveDemoStartingPointAction(): Promise<FormResult> {
  if (!(await isDemoOwner())) return ONLY_THE_OWNER;
  const { station } = await getDashboardContext();
  await writeStartingPoint(await buildStationExport(await getDb(), station, "website", getEnv().APP_URL));
  revalidatePath("/dashboard/system");
  return { ok: true, message: "Saved. From the next reset, on the hour, the demo starts from this." };
}

/** Back to the sample station Auvyra comes with, from the next reset. */
export async function forgetDemoStartingPointAction(): Promise<FormResult> {
  if (!(await isDemoOwner())) return ONLY_THE_OWNER;
  await forgetStartingPoint();
  revalidatePath("/dashboard/system");
  return { ok: true, message: "From the next reset, the demo starts from the sample station again." };
}

import type { DatabaseAdapter, User } from "@auvyra/database";
import { can } from "../auth/permissions";
import type { FormResult } from "../forms";

/**
 * A link at the foot of the dashboard's menu to SkyBlox Systems' Ko-fi page, for anyone who'd like to
 * support Auvyra. It's a plain link, not Ko-fi's script, so nothing from Ko-fi loads in the dashboard
 * and nobody's visit is reported to it. Owners can switch it off for their whole installation.
 */
export const KOFI_PAGE = "https://ko-fi.com/skybloxsystemsltd";

const SCOPE = "system";
const KEY = "kofi.hidden";

export async function kofiShown(db: DatabaseAdapter): Promise<boolean> {
  try {
    return (await db.settings.get(SCOPE, KEY))?.value !== true;
  } catch {
    return true;
  }
}

export async function setKofiShown({ db, user, stationId }: { db: DatabaseAdapter; user: User; stationId: string }, shown: boolean): Promise<FormResult> {
  if (!can(user.role, "system.manage")) return { ok: false, message: "Only the owner can change this." };
  await db.settings.set(SCOPE, KEY, !shown);
  await db.activityLogs.record({ stationId, actorId: user.id, action: "system.kofi", summary: `${user.name} ${shown ? "showed" : "hid"} the Support Auvyra link` });
  return { ok: true, message: shown ? "The Support Auvyra link is back in the menu." : "The Support Auvyra link is hidden." };
}

import type { DatabaseAdapter, Station, User } from "@auvyra/database";
import { can } from "../auth/permissions";
import { fieldErrors, type FormResult } from "../forms";
import { saveSystemConfig, systemConfigSchema } from "../system-config";

interface Context {
  db: DatabaseAdapter;
  user: User;
  station: Station;
}

export async function saveSystemSettings({ db, user, station }: Context, input: unknown): Promise<FormResult> {
  if (!can(user.role, "system.manage")) return { ok: false, message: "You do not have permission to change system settings." };
  const parsed = systemConfigSchema.safeParse(input);
  if (!parsed.success) return fieldErrors(parsed.error);
  await saveSystemConfig(db, station.id, parsed.data);
  await db.activityLogs.record({
    stationId: station.id,
    actorId: user.id,
    action: "system.settings_updated",
    summary: `${user.name} updated the system settings`,
  });
  return { ok: true, message: "System settings saved." };
}

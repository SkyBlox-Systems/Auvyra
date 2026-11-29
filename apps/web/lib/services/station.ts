import {
  hexColorSchema,
  isConflictError,
  slugSchema,
  socialLinkSchema,
  timezoneSchema,
  webUrlSchema,
  type DatabaseAdapter,
  type Station,
  type User,
} from "@auvyra/database";
import { z } from "zod";
import { can } from "../auth/permissions";
import { fieldErrors, type FormResult } from "../forms";

export const stationInputSchema = z.object({
  name: z.string().trim().min(1, "Enter a station name").max(120),
  slug: slugSchema,
  description: z.string().trim().max(500).transform((value) => value || null),
  timezone: timezoneSchema,
  socialLinks: z.array(socialLinkSchema).max(12),
});

export type StationInput = z.input<typeof stationInputSchema>;

export const brandingInputSchema = z.object({
  logoUrl: z.union([z.literal(""), webUrlSchema]).transform((value) => value || null),
  primaryColor: hexColorSchema,
  accentColor: hexColorSchema,
});

export type BrandingInput = z.input<typeof brandingInputSchema>;

interface Context {
  db: DatabaseAdapter;
  user: User;
  station: Station;
}

export async function saveStation({ db, user, station }: Context, input: unknown): Promise<FormResult> {
  if (!can(user.role, "station.manage")) return { ok: false, message: "You do not have permission to change station settings." };
  const parsed = stationInputSchema.safeParse(input);
  if (!parsed.success) return fieldErrors(parsed.error);
  try {
    await db.stations.update(station.id, parsed.data);
  } catch (error) {
    if (isConflictError(error)) {
      return { ok: false, fields: { slug: "Another station already uses this address." }, message: "Check the highlighted fields." };
    }
    throw error;
  }
  await db.activityLogs.record({
    stationId: station.id,
    actorId: user.id,
    action: "station.updated",
    entityType: "station",
    entityId: station.id,
    summary: `${user.name} updated station settings`,
  });
  return { ok: true, message: "Station settings saved." };
}

export async function saveBranding({ db, user, station }: Context, input: unknown): Promise<FormResult> {
  if (!can(user.role, "station.manage")) return { ok: false, message: "You do not have permission to change branding." };
  const parsed = brandingInputSchema.safeParse(input);
  if (!parsed.success) return fieldErrors(parsed.error);
  await db.stations.update(station.id, { branding: { ...station.branding, ...parsed.data } });
  return { ok: true };
}

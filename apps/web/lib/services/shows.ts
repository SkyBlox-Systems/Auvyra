import {
  idSchema,
  recurrenceSchema,
  showExceptionSchema,
  showStatusSchema,
  timezoneSchema,
  webUrlSchema,
  type DatabaseAdapter,
  type User,
} from "@auvyra/database";
import { z } from "zod";
import { can } from "../auth/permissions";
import { fieldErrors, uniqueSlug, type FormResult } from "../forms";
import { toSlug } from "../slug";

export const showInputSchema = z
  .object({
    name: z.string().trim().min(1, "Enter a show name").max(160),
    description: z.string().trim().max(2000),
    artworkUrl: z.union([z.literal(""), webUrlSchema]).transform((value) => value || null),
    presenterIds: z.array(idSchema).max(20),
    timezone: timezoneSchema,
    startDate: z.iso.date("Choose a date"),
    startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Choose a time"),
    durationMinutes: z.coerce.number().int().min(1, "Enter a duration").max(1440, "A show can last 24 hours at most"),
    recurrence: recurrenceSchema,
    exceptions: z.array(showExceptionSchema).max(200),
    isSpecialEvent: z.boolean(),
    status: showStatusSchema,
  })
  .superRefine((show, context) => {
    const { frequency, daysOfWeek, until } = show.recurrence;
    if (frequency === "weekly" && daysOfWeek.length === 0) {
      context.addIssue({ code: "custom", path: ["recurrence", "daysOfWeek"], message: "Choose at least one day" });
    }
    if (frequency === "weekly" && until && until < show.startDate) {
      context.addIssue({ code: "custom", path: ["recurrence", "until"], message: "The end date is before the start date" });
    }
    const dates = show.exceptions.map((exception) => exception.date);
    if (new Set(dates).size !== dates.length) {
      context.addIssue({ code: "custom", path: ["exceptions"], message: "Each date can only have one exception" });
    }
  });

export type ShowInput = z.input<typeof showInputSchema>;

interface Context {
  db: DatabaseAdapter;
  user: User;
  stationId: string;
}

export async function saveShow({ db, user, stationId }: Context, id: string | null, input: unknown): Promise<FormResult> {
  if (!can(user.role, "schedule.manage")) return { ok: false, message: "You do not have permission to manage the schedule." };
  const parsed = showInputSchema.safeParse(input);
  if (!parsed.success) return fieldErrors(parsed.error);
  const fields = parsed.data;

  // Presenter IDs come from the browser, so confirm each belongs to this station.
  const presenters = await db.presenters.findByIds(fields.presenterIds);
  if (presenters.length !== fields.presenterIds.length || presenters.some((item) => item.stationId !== stationId)) {
    return { ok: false, message: "One of those presenters no longer exists." };
  }

  if (id) {
    const existing = await db.shows.findById(id);
    if (!existing || existing.stationId !== stationId) return { ok: false, message: "That show no longer exists." };
    await db.shows.update(id, fields);
  } else {
    const slug = await uniqueSlug(toSlug(fields.name, "show"), async (candidate) =>
      Boolean(await db.shows.findBySlug(stationId, candidate)),
    );
    id = (await db.shows.create({ ...fields, stationId, slug })).id;
  }

  await db.activityLogs.record({
    stationId,
    actorId: user.id,
    action: "show.saved",
    entityType: "show",
    entityId: id,
    summary: `${user.name} saved show ${fields.name}`,
  });
  return { ok: true, id };
}

export async function deleteShow({ db, user, stationId }: Context, id: string): Promise<FormResult> {
  if (!can(user.role, "schedule.manage")) return { ok: false, message: "You do not have permission to manage the schedule." };
  const existing = await db.shows.findById(id);
  if (!existing || existing.stationId !== stationId) return { ok: false, message: "That show no longer exists." };
  await db.shows.delete(id);
  await db.activityLogs.record({
    stationId,
    actorId: user.id,
    action: "show.deleted",
    entityType: "show",
    entityId: id,
    summary: `${user.name} deleted show ${existing.name}`,
  });
  return { ok: true };
}

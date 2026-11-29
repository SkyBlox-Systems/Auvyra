import { z } from "zod";
import { emailSchema, entityFields, idSchema, slugSchema, socialLinkSchema, timezoneSchema, webUrlSchema } from "./common";

const omitManaged = { id: true, createdAt: true, updatedAt: true } as const;

export const presenterStatusSchema = z.enum(["active", "hiatus", "inactive"]);

export const presenterSchema = z.object({
  ...entityFields,
  stationId: idSchema,
  userId: idSchema.nullable(),
  name: z.string().trim().min(1).max(120),
  slug: slugSchema,
  photoUrl: webUrlSchema.nullable(),
  bio: z.string().max(10_000),
  socialLinks: z.array(socialLinkSchema),
  status: presenterStatusSchema,
});
export const createPresenterSchema = presenterSchema.omit(omitManaged).extend({
  userId: idSchema.nullable().default(null),
  photoUrl: webUrlSchema.nullable().default(null),
  bio: z.string().max(10_000).default(""),
  socialLinks: z.array(socialLinkSchema).default([]),
  status: presenterStatusSchema.default("active"),
});
export const updatePresenterSchema = presenterSchema.omit({ ...omitManaged, stationId: true }).partial();

const localDateSchema = z.iso.date();
const localTimeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use 24-hour HH:mm");

export const recurrenceSchema = z.object({
  frequency: z.enum(["none", "weekly"]),
  /** ISO weekdays, 1 = Monday to 7 = Sunday. */
  daysOfWeek: z.array(z.number().int().min(1).max(7)).max(7),
  until: localDateSchema.nullable(),
});

export const showExceptionSchema = z.object({
  /** The local date of the occurrence this exception changes. */
  date: localDateSchema,
  type: z.enum(["cancelled", "rescheduled"]),
  startTime: localTimeSchema.nullable().default(null),
  durationMinutes: z.number().int().min(1).max(1440).nullable().default(null),
  note: z.string().max(280).nullable().default(null),
});

export const showStatusSchema = z.enum(["draft", "active", "archived"]);

/** Editorial programming. This is intentionally independent of AzuraCast playlist scheduling. */
export const showSchema = z.object({
  ...entityFields,
  stationId: idSchema,
  name: z.string().trim().min(1).max(160),
  slug: slugSchema,
  description: z.string().max(2000),
  artworkUrl: webUrlSchema.nullable(),
  presenterIds: z.array(idSchema),
  timezone: timezoneSchema,
  startDate: localDateSchema,
  startTime: localTimeSchema,
  durationMinutes: z.number().int().min(1).max(1440),
  recurrence: recurrenceSchema,
  exceptions: z.array(showExceptionSchema),
  isSpecialEvent: z.boolean(),
  status: showStatusSchema,
});
export const createShowSchema = showSchema.omit(omitManaged).extend({
  description: z.string().max(2000).default(""),
  artworkUrl: webUrlSchema.nullable().default(null),
  presenterIds: z.array(idSchema).default([]),
  recurrence: recurrenceSchema.default({ frequency: "none", daysOfWeek: [], until: null }),
  exceptions: z.array(showExceptionSchema).default([]),
  isSpecialEvent: z.boolean().default(false),
  status: showStatusSchema.default("draft"),
});
export const updateShowSchema = showSchema.omit({ ...omitManaged, stationId: true }).partial();

export const showFilterSchema = z.object({
  stationId: idSchema,
  status: showStatusSchema.optional(),
  presenterId: idSchema.optional(),
});
export const presenterFilterSchema = z.object({
  stationId: idSchema,
  status: presenterStatusSchema.optional(),
});

export const applicationPositionSchema = z.enum([
  "dj",
  "presenter",
  "news_writer",
  "moderator",
  "developer",
  "community_staff",
]);
export const applicationStatusSchema = z.enum(["new", "reviewing", "accepted", "rejected"]);

export const applicationNoteSchema = z.object({
  authorId: idSchema,
  body: z.string().min(1).max(5000),
  createdAt: z.date(),
});

export const applicationSchema = z.object({
  ...entityFields,
  stationId: idSchema,
  position: applicationPositionSchema,
  applicantName: z.string().trim().min(1).max(120),
  applicantEmail: emailSchema,
  answers: z.record(z.string().max(120), z.string().max(10_000)),
  status: applicationStatusSchema,
  notes: z.array(applicationNoteSchema),
});
export const createApplicationSchema = applicationSchema.omit({ ...omitManaged, notes: true }).extend({
  answers: z.record(z.string().max(120), z.string().max(10_000)).default({}),
  status: applicationStatusSchema.default("new"),
});
export const updateApplicationSchema = applicationSchema.pick({ status: true }).partial();
export const applicationFilterSchema = z.object({
  stationId: idSchema,
  status: applicationStatusSchema.optional(),
  position: applicationPositionSchema.optional(),
});

export type Presenter = z.infer<typeof presenterSchema>;
export type CreatePresenter = z.input<typeof createPresenterSchema>;
export type UpdatePresenter = z.input<typeof updatePresenterSchema>;
export type PresenterFilter = z.input<typeof presenterFilterSchema>;
export type Show = z.infer<typeof showSchema>;
export type ShowException = z.infer<typeof showExceptionSchema>;
export type CreateShow = z.input<typeof createShowSchema>;
export type UpdateShow = z.input<typeof updateShowSchema>;
export type ShowFilter = z.input<typeof showFilterSchema>;
export type Application = z.infer<typeof applicationSchema>;
export type ApplicationNote = z.infer<typeof applicationNoteSchema>;
export type CreateApplication = z.input<typeof createApplicationSchema>;
export type UpdateApplication = z.input<typeof updateApplicationSchema>;
export type ApplicationFilter = z.input<typeof applicationFilterSchema>;

import { z } from "zod";
import { emailSchema, entityFields, idSchema } from "./common";

const omitManaged = { id: true, createdAt: true, updatedAt: true } as const;

export const settingSchema = z.object({
  ...entityFields,
  /** `global`, or a station ID for per-station settings. */
  scope: z.string().min(1).max(64),
  key: z.string().min(1).max(120),
  value: z.json(),
});

export const activityLogSchema = z.object({
  id: idSchema,
  stationId: idSchema.nullable(),
  actorId: idSchema.nullable(),
  action: z.string().min(1).max(80),
  entityType: z.string().max(40).nullable(),
  entityId: z.string().max(64).nullable(),
  summary: z.string().min(1).max(280),
  createdAt: z.date(),
});
export const createActivityLogSchema = activityLogSchema.omit({ id: true, createdAt: true }).extend({
  stationId: idSchema.nullable().default(null),
  actorId: idSchema.nullable().default(null),
  entityType: z.string().max(40).nullable().default(null),
  entityId: z.string().max(64).nullable().default(null),
});
export const activityLogFilterSchema = z.object({
  stationId: idSchema.optional(),
  actorId: idSchema.optional(),
});

export const contactStatusSchema = z.enum(["new", "read", "archived"]);

export const contactSubmissionSchema = z.object({
  ...entityFields,
  stationId: idSchema,
  name: z.string().trim().min(1).max(120),
  email: emailSchema,
  subject: z.string().trim().max(160).nullable(),
  message: z.string().trim().min(1).max(5000),
  status: contactStatusSchema,
});
export const createContactSubmissionSchema = contactSubmissionSchema.omit(omitManaged).extend({
  subject: z.string().trim().max(160).nullable().default(null),
  status: contactStatusSchema.default("new"),
});
export const updateContactSubmissionSchema = contactSubmissionSchema.pick({ status: true }).partial();
export const contactFilterSchema = z.object({
  stationId: idSchema,
  status: contactStatusSchema.optional(),
});

export const integrationTypeSchema = z.enum(["azuracast", "smtp", "webhooks"]);
export const integrationStatusSchema = z.enum(["unverified", "connected", "error"]);

export const integrationSchema = z.object({
  ...entityFields,
  stationId: idSchema,
  type: integrationTypeSchema,
  /** Non-secret configuration. Credentials belong in `secret`. */
  config: z.record(z.string(), z.json()),
  /** Ciphertext produced by `encryptSecret`. Never plaintext, never sent to the browser. */
  secret: z.string().nullable(),
  status: integrationStatusSchema,
  lastCheckedAt: z.date().nullable(),
});
export const upsertIntegrationSchema = integrationSchema.omit(omitManaged).extend({
  config: z.record(z.string(), z.json()).default({}),
  secret: z.string().nullable().default(null),
  status: integrationStatusSchema.default("unverified"),
  lastCheckedAt: z.date().nullable().default(null),
});

export type ContactSubmission = z.infer<typeof contactSubmissionSchema>;
export type CreateContactSubmission = z.input<typeof createContactSubmissionSchema>;
export type UpdateContactSubmission = z.input<typeof updateContactSubmissionSchema>;
export type ContactFilter = z.input<typeof contactFilterSchema>;
export type Setting = z.infer<typeof settingSchema>;
export type ActivityLog = z.infer<typeof activityLogSchema>;
export type CreateActivityLog = z.input<typeof createActivityLogSchema>;
export type ActivityLogFilter = z.input<typeof activityLogFilterSchema>;
export type IntegrationType = z.infer<typeof integrationTypeSchema>;
export type Integration = z.infer<typeof integrationSchema>;
export type UpsertIntegration = z.input<typeof upsertIntegrationSchema>;

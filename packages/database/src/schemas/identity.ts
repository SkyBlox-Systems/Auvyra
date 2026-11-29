import { z } from "zod";
import { emailSchema, entityFields, hexColorSchema, idSchema, slugSchema, socialLinkSchema, timezoneSchema, webUrlSchema } from "./common";

export const userRoleSchema = z.enum(["owner", "administrator", "editor", "writer", "presenter", "viewer"]);
export const userStatusSchema = z.enum(["active", "disabled"]);

export const userSchema = z.object({
  ...entityFields,
  email: emailSchema,
  name: z.string().trim().min(1).max(120),
  passwordHash: z.string().min(1),
  role: userRoleSchema,
  status: userStatusSchema,
  lastLoginAt: z.date().nullable(),
});

export const createUserSchema = userSchema.omit({ id: true, createdAt: true, updatedAt: true, lastLoginAt: true }).extend({
  role: userRoleSchema.default("viewer"),
  status: userStatusSchema.default("active"),
});
export const updateUserSchema = userSchema.omit({ id: true, createdAt: true, updatedAt: true }).partial();

export const sessionSchema = z.object({
  id: idSchema,
  tokenHash: z.string().regex(/^[0-9a-f]{64}$/, "Expected a SHA-256 hex digest"),
  userId: idSchema,
  userAgent: z.string().max(512).nullable(),
  createdAt: z.date(),
  lastSeenAt: z.date(),
  expiresAt: z.date(),
});
export const createSessionSchema = sessionSchema.omit({ id: true, createdAt: true, lastSeenAt: true }).extend({
  userAgent: z.string().max(512).nullable().default(null),
});

export const stationBrandingSchema = z.object({
  logoUrl: webUrlSchema.nullable().default(null),
  faviconUrl: webUrlSchema.nullable().default(null),
  primaryColor: hexColorSchema.default("#8B5CF6"),
  accentColor: hexColorSchema.default("#A78BFA"),
  fontFamily: z.string().max(80).nullable().default(null),
});

export const stationSchema = z.object({
  ...entityFields,
  name: z.string().trim().min(1).max(120),
  slug: slugSchema,
  description: z.string().max(500).nullable(),
  timezone: timezoneSchema,
  branding: stationBrandingSchema,
  socialLinks: z.array(socialLinkSchema),
});
export const createStationSchema = stationSchema.omit({ id: true, createdAt: true, updatedAt: true }).extend({
  description: z.string().max(500).nullable().default(null),
  timezone: timezoneSchema.default("UTC"),
  branding: stationBrandingSchema.prefault({}),
  socialLinks: z.array(socialLinkSchema).default([]),
});
export const updateStationSchema = stationSchema.omit({ id: true, createdAt: true, updatedAt: true }).partial();

export type UserRole = z.infer<typeof userRoleSchema>;
export type User = z.infer<typeof userSchema>;
export type CreateUser = z.input<typeof createUserSchema>;
export type UpdateUser = z.input<typeof updateUserSchema>;
export type Session = z.infer<typeof sessionSchema>;
export type CreateSession = z.input<typeof createSessionSchema>;
export type Station = z.infer<typeof stationSchema>;
export type CreateStation = z.input<typeof createStationSchema>;
export type UpdateStation = z.input<typeof updateStationSchema>;

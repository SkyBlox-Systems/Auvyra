import { z } from "zod";

export const idSchema = z.uuid();
export const slugSchema = z
  .string()
  .max(120)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Use lowercase letters, numbers and hyphens");
export const emailSchema = z.email().max(254).transform((value) => value.toLowerCase());
export const webUrlSchema = z.url({ protocol: /^https?$/ }).max(2048);
export const hexColorSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Use a six-digit hex color");

export const timezoneSchema = z.string().refine((value) => {
  try {
    new Intl.DateTimeFormat("en", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}, "Unknown time zone");

export const entityFields = {
  id: idSchema,
  createdAt: z.date(),
  updatedAt: z.date(),
};

export const socialLinkSchema = z.object({
  platform: z.string().min(1).max(40),
  url: webUrlSchema,
});

export const seoSchema = z.object({
  title: z.string().max(70).nullable().default(null),
  description: z.string().max(170).nullable().default(null),
});

export const publishStatusSchema = z.enum(["draft", "published"]);

export const pageQuerySchema = z.object({
  page: z.number().int().min(1).default(1),
  perPage: z.number().int().min(1).max(100).default(20),
});

export type SocialLink = z.infer<typeof socialLinkSchema>;
export type Seo = z.infer<typeof seoSchema>;
export type PublishStatus = z.infer<typeof publishStatusSchema>;
export type PageQuery = z.input<typeof pageQuerySchema>;

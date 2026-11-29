import { z } from "zod";
import { entityFields, idSchema, publishStatusSchema, seoSchema, slugSchema, webUrlSchema } from "./common";

const contentFields = {
  ...entityFields,
  stationId: idSchema,
  title: z.string().trim().min(1).max(200),
  slug: slugSchema,
  body: z.string().max(500_000),
  status: publishStatusSchema,
  publishedAt: z.date().nullable(),
  seo: seoSchema,
};

const omitManaged = { id: true, createdAt: true, updatedAt: true } as const;
const contentDefaults = {
  body: z.string().max(500_000).default(""),
  status: publishStatusSchema.default("draft"),
  publishedAt: z.date().nullable().default(null),
  seo: seoSchema.prefault({}),
};

export const newsSchema = z.object({
  ...contentFields,
  authorId: idSchema.nullable(),
  category: z.string().max(80).nullable(),
  featuredImageUrl: webUrlSchema.nullable(),
});
export const createNewsSchema = newsSchema.omit(omitManaged).extend({
  ...contentDefaults,
  authorId: idSchema.nullable().default(null),
  category: z.string().max(80).nullable().default(null),
  featuredImageUrl: webUrlSchema.nullable().default(null),
});
export const updateNewsSchema = newsSchema.omit({ ...omitManaged, stationId: true }).partial();

export const articleSchema = newsSchema.extend({
  excerpt: z.string().max(500).nullable(),
  tags: z.array(z.string().max(40)).max(30),
});
export const createArticleSchema = createNewsSchema.extend({
  excerpt: z.string().max(500).nullable().default(null),
  tags: z.array(z.string().max(40)).max(30).default([]),
});
export const updateArticleSchema = articleSchema.omit({ ...omitManaged, stationId: true }).partial();

export const pageSchema = z.object({ ...contentFields, showInNavigation: z.boolean() });
export const createPageSchema = pageSchema.omit(omitManaged).extend({
  ...contentDefaults,
  showInNavigation: z.boolean().default(false),
});
export const updatePageSchema = pageSchema.omit({ ...omitManaged, stationId: true }).partial();

export const contentFilterSchema = z.object({
  stationId: idSchema,
  status: publishStatusSchema.optional(),
  category: z.string().max(80).optional(),
  tag: z.string().max(40).optional(),
  /** Case-insensitive match anywhere in the title. Treated as plain text. */
  search: z.string().trim().max(120).optional(),
  /** Hides future-dated posts on public pages. */
  publishedBefore: z.date().optional(),
  /** News and articles only, since pages have no author. */
  authorId: idSchema.optional(),
});

export type News = z.infer<typeof newsSchema>;
export type CreateNews = z.input<typeof createNewsSchema>;
export type UpdateNews = z.input<typeof updateNewsSchema>;
export type Article = z.infer<typeof articleSchema>;
export type CreateArticle = z.input<typeof createArticleSchema>;
export type UpdateArticle = z.input<typeof updateArticleSchema>;
export type Page = z.infer<typeof pageSchema>;
export type CreatePage = z.input<typeof createPageSchema>;
export type UpdatePage = z.input<typeof updatePageSchema>;
export type ContentFilter = z.input<typeof contentFilterSchema>;

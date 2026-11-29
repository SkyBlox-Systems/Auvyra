import {
  isConflictError,
  publishStatusSchema,
  slugSchema,
  webUrlSchema,
  type Article,
  type ContentRepository,
  type CreateArticle,
  type DatabaseAdapter,
  type UpdateArticle,
  type User,
} from "@auvyra/database";
import { z } from "zod";
import { can } from "../auth/permissions";
import { fieldErrors, type FormResult } from "../forms";
import { sanitizeRichText } from "../sanitize";
import { RESERVED_PAGE_SLUGS } from "../reserved-slugs";
import type { ContentKind } from "./content-labels";

export type { ContentKind };

export const contentKindSchema = z.enum(["news", "articles", "pages"]);


const optionalText = (max: number) =>
  z.string().trim().max(max).transform((value) => value || null);

export const contentInputSchema = z.object({
  title: z.string().trim().min(1, "Enter a title").max(200),
  slug: slugSchema,
  body: z.string().max(500_000),
  excerpt: optionalText(500),
  category: optionalText(80),
  tags: z.array(z.string().trim().min(1).max(40)).max(30),
  featuredImageUrl: z.union([z.literal(""), webUrlSchema]).transform((value) => value || null),
  seoTitle: optionalText(70),
  seoDescription: optionalText(170),
  status: publishStatusSchema,
  /** ISO timestamp. A future date schedules the item. Blank means "when published". */
  publishedAt: z.iso.datetime({ offset: true }).nullable(),
  /** Custom pages only. */
  showInNavigation: z.boolean(),
});

export type ContentInput = z.input<typeof contentInputSchema>;

interface Context {
  db: DatabaseAdapter;
  user: User;
  stationId: string;
}

/** News and articles share one code path: news simply ignores the article-only fields. */
function repository(db: DatabaseAdapter, kind: ContentKind) {
  return db[kind] as unknown as ContentRepository<Article, CreateArticle, UpdateArticle>;
}

type Access = { ok: true; item: Article } | { ok: false; message: string };

const PAGES_DENIED = "Only editors can change pages.";

/** Pages carry no author and shape the whole site, so drafting them takes more than `content.write`. */
export function canManageKind(role: User["role"], kind: ContentKind): boolean {
  return can(role, kind === "pages" ? "content.edit_any" : "content.write");
}

type Readable = Pick<Article, "status" | "publishedAt" | "authorId">;

export function canEditContent(user: Pick<User, "id" | "role">, kind: ContentKind, item: Readable): boolean {
  return can(user.role, "content.edit_any") || (canManageKind(user.role, kind) && item.authorId === user.id);
}

/** Anything not live yet belongs to its author and the editors. Writers stay within news and articles. */
export function canReadContent(user: Pick<User, "id" | "role">, kind: ContentKind, item: Readable): boolean {
  const live = item.status === "published" && (!item.publishedAt || item.publishedAt <= new Date());
  return canEditContent(user, kind, item) || (live && (kind !== "pages" || can(user.role, "station.view")));
}

/** The single place deciding whether this person may touch this item. */
async function loadForChange({ db, user, stationId }: Context, kind: ContentKind, id: string): Promise<Access> {
  const item = await repository(db, kind).findById(id);
  // A record from another station looks the same as one that does not exist.
  if (!item || item.stationId !== stationId) return { ok: false, message: "That item no longer exists." };
  if (!canManageKind(user.role, kind)) return { ok: false, message: PAGES_DENIED };
  if (!can(user.role, "content.edit_any") && item.authorId !== user.id) {
    return { ok: false, message: "You can only change your own content." };
  }
  if (item.status === "published" && !can(user.role, "content.publish")) {
    return { ok: false, message: "Only editors can change published content." };
  }
  return { ok: true, item };
}

export async function saveContent(context: Context, kind: ContentKind, id: string | null, input: unknown): Promise<FormResult> {
  const { db, user, stationId } = context;
  if (!can(user.role, "content.write")) return { ok: false, message: "You do not have permission to write content." };
  if (!canManageKind(user.role, kind)) return { ok: false, message: PAGES_DENIED };

  const parsed = contentInputSchema.safeParse(input);
  if (!parsed.success) return fieldErrors(parsed.error);
  if (kind === "pages" && RESERVED_PAGE_SLUGS.has(parsed.data.slug)) {
    return { ok: false, fields: { slug: "This address is used by a built-in page." }, message: "Check the highlighted fields." };
  }
  const { seoTitle, seoDescription, publishedAt, body, ...fields } = parsed.data;

  if (fields.status === "published" && !can(user.role, "content.publish")) {
    return { ok: false, message: "You can save drafts, but an editor needs to publish this." };
  }

  const values = {
    ...fields,
    body: sanitizeRichText(body),
    seo: { title: seoTitle, description: seoDescription },
    ...(publishedAt ? { publishedAt: new Date(publishedAt) } : {}),
  };

  try {
    if (id) {
      const access = await loadForChange(context, kind, id);
      if (!access.ok) return access;
      await repository(db, kind).update(id, values);
    } else {
      id = (await repository(db, kind).create({ ...values, stationId, authorId: user.id })).id;
    }
  } catch (error) {
    if (isConflictError(error)) {
      return { ok: false, fields: { slug: "Another item already uses this address." }, message: "Check the highlighted fields." };
    }
    throw error;
  }

  await db.activityLogs.record({
    stationId,
    actorId: user.id,
    action: `content.${kind}.${fields.status === "published" ? "published" : "saved"}`,
    entityType: kind,
    entityId: id,
    summary: `${user.name} ${fields.status === "published" ? "published" : "saved"} “${fields.title}”`,
  });
  return { ok: true, id };
}

export async function deleteContent(context: Context, kind: ContentKind, id: string): Promise<FormResult> {
  const { db, user, stationId } = context;
  if (!can(user.role, "content.write")) return { ok: false, message: "You do not have permission to delete content." };
  const access = await loadForChange(context, kind, id);
  if (!access.ok) return access;
  await db.records.deleteByParent(stationId, id);
  await repository(db, kind).delete(id);
  await db.activityLogs.record({
    stationId,
    actorId: user.id,
    action: `content.${kind}.deleted`,
    entityType: kind,
    entityId: id,
    summary: `${user.name} deleted “${access.item.title}”`,
  });
  return { ok: true };
}

/** Used by list and edit pages, so a record from another station is never rendered. */
export async function findStationContent(db: DatabaseAdapter, kind: ContentKind, id: string, stationId: string) {
  const item = await repository(db, kind).findById(id);
  return item?.stationId === stationId ? item : null;
}

export function listStationContent(
  db: DatabaseAdapter,
  kind: ContentKind,
  stationId: string,
  filter: { status?: "draft" | "published"; search?: string; publishedBefore?: Date; authorId?: string },
  page: number,
) {
  return repository(db, kind).list({ stationId, ...filter }, { page, perPage: 20 });
}

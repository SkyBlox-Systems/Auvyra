import { randomUUID } from "node:crypto";
import { hexColorSchema, webUrlSchema, type DatabaseAdapter, type Setting, type Station, type User } from "@auvyra/database";
import { z } from "zod";
import { can } from "../auth/permissions";
import { FONT_PRESETS, type FontPreset } from "../branding";
import { fieldErrors, type FormResult } from "../forms";
import { toSlug } from "../slug";
import { loadSiteConfig, normalizeSections, saveSiteConfig, SITE_DRAFT_KEY, SITE_HISTORY_KEY, siteConfigSchema, type BuilderValues, type SiteConfig } from "../site-config";
import { saveContent } from "./content";

const optionalUrl = z.union([z.literal(""), webUrlSchema]).transform((value) => value || null);

export const appearanceInputSchema = z.object({
  logoUrl: optionalUrl,
  faviconUrl: optionalUrl,
  primaryColor: hexColorSchema,
  accentColor: hexColorSchema,
  font: z.enum(Object.keys(FONT_PRESETS) as [FontPreset, ...FontPreset[]]),
  tagline: siteConfigSchema.shape.tagline,
  footerText: siteConfigSchema.shape.footerText,
  showPoweredBy: z.boolean(),
  showListenButton: z.boolean(),
  showListenerCount: z.boolean(),
  homepage: siteConfigSchema.shape.homepage,
  theme: siteConfigSchema.shape.theme,
  customTheme: siteConfigSchema.shape.customTheme,
  corners: siteConfigSchema.shape.corners,
  design: siteConfigSchema.shape.design,
  navigation: siteConfigSchema.shape.navigation,
  headerStyle: siteConfigSchema.shape.headerStyle,
  stickyHeader: siteConfigSchema.shape.stickyHeader,
  showRequestButton: siteConfigSchema.shape.showRequestButton,
  deck: siteConfigSchema.shape.deck,
  announcement: siteConfigSchema.shape.announcement,
  popup: siteConfigSchema.shape.popup,
  cookieNotice: siteConfigSchema.shape.cookieNotice,
  contactInfo: siteConfigSchema.shape.contactInfo,
  footerCopyright: siteConfigSchema.shape.footerCopyright,
  footerShowMenu: siteConfigSchema.shape.footerShowMenu,
  footerLinks: siteConfigSchema.shape.footerLinks,
  language: siteConfigSchema.shape.language,
  pages: siteConfigSchema.shape.pages,
  features: siteConfigSchema.shape.features,
  savedSections: siteConfigSchema.shape.savedSections,
  customCss: siteConfigSchema.shape.customCss,
});

export type AppearanceInput = z.input<typeof appearanceInputSchema>;

interface Context {
  db: DatabaseAdapter;
  user: User;
  station: Station;
}

const DENIED: FormResult = { ok: false, message: "You do not have permission to change the website." };

const VERSIONS_KEPT = 20;
/** Settings live in one row, so a few enormous designs must not grow it without limit. */
const MOST_HISTORY_BYTES = 4 * 1024 * 1024;

const versionSchema = z.object({ id: z.string(), savedAt: z.string(), savedBy: z.string(), values: z.record(z.string(), z.json()) });

export type SiteVersion = z.infer<typeof versionSchema>;

/** The form the Site Builder works in, built from what is live. */
export function toBuilderValues(site: SiteConfig, branding: Station["branding"]): BuilderValues {
  return {
    ...site,
    logoUrl: branding.logoUrl ?? "",
    faviconUrl: branding.faviconUrl ?? "",
    primaryColor: branding.primaryColor,
    accentColor: branding.accentColor,
    font: branding.fontFamily && branding.fontFamily in FONT_PRESETS ? (branding.fontFamily as FontPreset) : "auvyra",
  };
}

/** Newest first. A malformed history is treated as none, like a malformed draft. */
export async function loadVersions(db: DatabaseAdapter, stationId: string): Promise<SiteVersion[]> {
  const saved = await db.settings.get(stationId, SITE_HISTORY_KEY);
  const parsed = z.array(versionSchema).safeParse(saved?.value ?? []);
  return parsed.success ? parsed.data : [];
}

function newVersion(values: unknown, savedBy: string): SiteVersion {
  return { id: randomUUID(), savedAt: new Date().toISOString(), savedBy, values: values as SiteVersion["values"] };
}

/** The first publish also keeps what it replaced, because there is no earlier version to go back to. */
async function rememberVersion(db: DatabaseAdapter, stationId: string, user: User, published: unknown, replaced: BuilderValues) {
  const earlier = await loadVersions(db, stationId);
  const history = [newVersion(published, user.name), ...(earlier.length > 0 ? earlier : [newVersion(replaced, "Before version history")])].slice(0, VERSIONS_KEPT);
  while (history.length > 1 && JSON.stringify(history).length > MOST_HISTORY_BYTES) history.pop();
  await db.settings.set(stationId, SITE_HISTORY_KEY, history as unknown as Setting["value"]);
}

function toParts({ logoUrl, faviconUrl, primaryColor, accentColor, font, homepage, ...site }: z.output<typeof appearanceInputSchema>) {
  return { branding: { logoUrl, faviconUrl, primaryColor, accentColor, fontFamily: font }, homepage, site };
}

/** Unpublished work from the Site Builder. A malformed draft is treated as no draft. */
export async function loadDraft(db: DatabaseAdapter, stationId: string) {
  const saved = await db.settings.get(stationId, SITE_DRAFT_KEY);
  const parsed = saved ? appearanceInputSchema.safeParse(saved.value) : null;
  return parsed?.success ? { input: saved?.value as AppearanceInput, ...toParts(parsed.data) } : null;
}

export async function saveDraft({ db, user, station }: Context, input: unknown): Promise<FormResult> {
  if (!can(user.role, "appearance.manage")) return DENIED;
  const parsed = appearanceInputSchema.safeParse(input);
  if (!parsed.success) return fieldErrors(parsed.error);
  await db.settings.set(station.id, SITE_DRAFT_KEY, input as Setting["value"]);
  return { ok: true };
}

export async function discardDraft({ db, user, station }: Context): Promise<FormResult> {
  if (!can(user.role, "appearance.manage")) return DENIED;
  await db.settings.delete(station.id, SITE_DRAFT_KEY);
  return { ok: true };
}

export async function saveAppearance({ db, user, station }: Context, input: unknown): Promise<FormResult> {
  if (!can(user.role, "appearance.manage")) return DENIED;
  const parsed = appearanceInputSchema.safeParse(input);
  if (!parsed.success) return fieldErrors(parsed.error);
  const { branding, homepage, site } = toParts(parsed.data);

  const config = await loadSiteConfig(db, station.id);
  const replaced = toBuilderValues(config, station.branding);
  await db.stations.update(station.id, { branding: { ...station.branding, ...branding } });
  await saveSiteConfig(db, station.id, { ...config, ...site, homepage: normalizeSections(homepage) });
  await db.settings.delete(station.id, SITE_DRAFT_KEY);
  await rememberVersion(db, station.id, user, input, replaced);

  await db.activityLogs.record({
    stationId: station.id,
    actorId: user.id,
    action: "site.appearance_updated",
    summary: `${user.name} updated the website appearance`,
  });
  return { ok: true, message: "Published." };
}

export async function listVersions({ db, user, station }: Context) {
  if (!can(user.role, "appearance.manage")) return [];
  return (await loadVersions(db, station.id)).map(({ id, savedAt, savedBy }) => ({ id, savedAt, savedBy }));
}

/** Goes back into the editor as ordinary unsaved work, so going back can itself be undone. */
export async function loadVersion({ db, user, station }: Context, id: string): Promise<FormResult & { values?: unknown }> {
  if (!can(user.role, "appearance.manage")) return DENIED;
  const version = (await loadVersions(db, station.id)).find((item) => item.id === id);
  if (!version) return { ok: false, message: "That version is no longer available." };
  return appearanceInputSchema.safeParse(version.values).success ? { ok: true, values: version.values } : { ok: false, message: "That version can no longer be opened." };
}

/** A new page starts as a draft, so a half-made page is never public. */
export async function createSitePage({ db, user, station }: Context, title: unknown): Promise<FormResult & { slug?: string }> {
  if (!can(user.role, "appearance.manage")) return DENIED;
  const name = z.string().trim().min(1).max(200).safeParse(title);
  if (!name.success) return { ok: false, fields: { title: "Enter a page name" } };
  const slug = toSlug(name.data, "page");
  const result = await saveContent({ db, user, stationId: station.id }, "pages", null, {
    title: name.data,
    slug,
    body: "",
    excerpt: "",
    category: "",
    tags: [],
    featuredImageUrl: "",
    seoTitle: "",
    seoDescription: "",
    status: "draft",
    publishedAt: null,
    showInNavigation: false,
  });
  return result.ok ? { ...result, slug } : { ok: false, fields: { title: result.fields?.slug ?? result.fields?.title ?? "That name cannot be used." } };
}

/** Pages keep their own state, so a page can go live without publishing a half-finished design. */
export async function setSitePageLive({ db, user, station }: Context, id: string, live: boolean): Promise<FormResult> {
  if (!can(user.role, "appearance.manage") || !can(user.role, "content.publish")) return DENIED;
  const page = await db.pages.findById(id);
  if (!page || page.stationId !== station.id) return { ok: false, message: "That page no longer exists." };
  await db.pages.update(id, { status: live ? "published" : "draft" });
  await db.activityLogs.record({
    stationId: station.id,
    actorId: user.id,
    action: `content.pages.${live ? "published" : "saved"}`,
    entityType: "pages",
    entityId: id,
    summary: `${user.name} ${live ? "published" : "unpublished"} “${page.title}”`,
  });
  return { ok: true };
}

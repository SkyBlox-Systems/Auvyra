import "server-only";
import type { Metadata } from "next";
import { expandShows, type Presenter, type Show, type ShowOccurrence } from "@auvyra/database";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import { can } from "./auth/permissions";
import { getCurrentUser } from "./auth/session";
import { getDb } from "./db";
import { PREVIEW_HEADER } from "./preview";
import { loadDraft } from "./services/site";
import { loadSiteConfig, normalizeSections, pageSettings, SITE_PAGES, type PageSettings, type SiteConfig, type SitePageKey } from "./site-config";
import { loadSystemConfig } from "./system-config";
import { translator } from "./i18n/languages";
import { MESSAGES } from "./i18n/messages";

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

/** The public website always shows the original station. */
export const getPublicSite = cache(async () => {
  const db = await getDb();
  const { items } = await db.stations.list({ perPage: 1 });
  const station = items[0];
  // A brand new installation has nothing to show yet.
  if (!station) redirect("/setup");

  const [published, pages] = await Promise.all([
    loadSiteConfig(db, station.id),
    db.pages.list({ stationId: station.id, status: "published" }, { perPage: 50 }),
  ]);
  // The header alone proves nothing, so a draft is only ever shown to someone who may edit it.
  const previewing = (await headers()).get(PREVIEW_HEADER) === "1";
  const user = previewing ? await getCurrentUser() : null;
  const preview = user !== null && can(user.role, "appearance.manage");
  const draft = preview ? await loadDraft(db, station.id) : null;
  const config: SiteConfig = draft
    ? { ...published, ...draft.site, homepage: normalizeSections(draft.homepage) }
    : published;
  if (draft) station.branding = { ...station.branding, ...draft.branding };

  const now = new Date();
  const pageLinks = pages.items
    .filter((page) => page.showInNavigation && page.publishedAt && page.publishedAt <= now)
    .map((page) => ({ label: page.title, href: `/${page.slug}`, children: [] }));

  // Features with content join the menu by themselves, unless the menu already has them.
  const stationId = station.id;
  const [events, competitions, polls] = await Promise.all([
    config.features.events ? db.records.count({ stationId, kind: "event", status: "published" }) : 0,
    config.features.competitions ? db.records.count({ stationId, kind: "competition", status: "open" }) : 0,
    config.features.polls ? db.records.count({ stationId, kind: "poll", status: "open" }) : 0,
  ]);
  const inMenu = (href: string) => config.navigation.some((item) => item.href === href || item.children.some((child) => child.href === href));
  const featureLinks = [
    ...(config.features.requests ? [{ label: "Requests", href: "/requests", children: [] }] : []),
    ...(config.features.likes ? [{ label: "Top Tracks", href: "/charts", children: [] }] : []),
    ...(events > 0 ? [{ label: "Events", href: "/events", children: [] }] : []),
    ...(competitions > 0 ? [{ label: "Competitions", href: "/competitions", children: [] }] : []),
    ...(polls > 0 ? [{ label: "Polls", href: "/polls", children: [] }] : []),
  ].filter((link) => !inMenu(link.href));
  const hiddenPaths = hiddenPagePaths(config);
  const navigation = [...config.navigation, ...featureLinks, ...pageLinks].filter((link) => !hiddenPaths.has(link.href));

  return { db, station, config, system: await loadSystemConfig(db, station.id), navigation, preview };
});

export type SearchParams = Record<string, string | string[] | undefined>;

/** A repeated parameter arrives as an array, which would crash a page expecting text. */
export function queryText(value: string | string[] | undefined, max: number): string {
  return (typeof value === "string" ? value : "").trim().slice(0, max);
}

/** A page's title and description, including anything set in the Site Builder. */
export function pageMetadata(key: SitePageKey, title: string, description?: string) {
  return async (): Promise<Metadata> => {
    const { config } = await getPublicSite();
    const settings = pageSettings(config, key);
    const t = translator(MESSAGES[config.language]);
    return { title: settings.seoTitle || settings.title || t(title), description: settings.seoDescription || settings.description || (description && t(description)) };
  };
}

export function hiddenPagePaths(config: SiteConfig): Set<string> {
  const hidden = (Object.keys(SITE_PAGES) as SitePageKey[]).filter((key) => pageSettings(config, key).hidden);
  return new Set(hidden.map((key) => `/${key}`));
}

/** A hidden page answers 404, as if it never existed. */
export function sitePage(config: SiteConfig, key: SitePageKey): PageSettings {
  const settings = pageSettings(config, key);
  if (settings.hidden) notFound();
  return settings;
}

/** Drafts and future-dated items do not exist as far as visitors can tell. */
export function isPubliclyVisible(item: { status: string; publishedAt: Date | null }, now = new Date()): boolean {
  return item.status === "published" && item.publishedAt !== null && item.publishedAt <= now;
}

export interface PostSummary {
  id: string;
  href: string;
  title: string;
  summary?: string | null;
  imageUrl?: string | null;
  category?: string | null;
  publishedAt: Date | null;
}

export function toPost(
  basePath: "/news" | "/articles",
  item: { id: string; slug: string; title: string; excerpt?: string | null; featuredImageUrl: string | null; category: string | null; publishedAt: Date | null },
): PostSummary {
  return {
    id: item.id,
    href: `${basePath}/${item.slug}`,
    title: item.title,
    summary: item.excerpt,
    imageUrl: item.featuredImageUrl,
    category: item.category,
    publishedAt: item.publishedAt,
  };
}

export interface ScheduledShow extends ShowOccurrence {
  /** Blank only if the show has since been deleted. */
  slug: string;
  presenterIds: string[];
  presenterNames: string;
  presenterPhotoUrl: string | null;
  artworkUrl: string | null;
  description: string;
}

export function withShowDetails(occurrences: ShowOccurrence[], shows: Show[], presenters: Presenter[]): ScheduledShow[] {
  const byId = new Map(presenters.map((presenter) => [presenter.id, presenter]));
  return occurrences.map((occurrence) => {
    const show = shows.find((candidate) => candidate.id === occurrence.showId);
    const hosts = (show?.presenterIds ?? []).flatMap((id) => byId.get(id) ?? []);
    return {
      ...occurrence,
      slug: show?.slug ?? "",
      presenterIds: show?.presenterIds ?? [],
      presenterNames: hosts.map((host) => host.name).join(", "),
      presenterPhotoUrl: hosts.find((host) => host.photoUrl)?.photoUrl ?? null,
      artworkUrl: show?.artworkUrl ?? null,
      description: show?.description ?? "",
    };
  });
}

/** Whatever is on now, the next two broadcasts, and the week ahead for longer lists. */
export async function getOnAir(stationId: string, now = new Date()) {
  const db = await getDb();
  const shows = await db.shows.listActive(stationId);
  const occurrences = expandShows(shows, now, new Date(now.getTime() + WEEK_MS));
  const presenters = await db.presenters.findByIds([...new Set(shows.flatMap((show) => show.presenterIds))]);
  const details = withShowDetails(occurrences, shows, presenters);
  const current = details.find((show) => show.startsAt <= now && show.endsAt > now) ?? null;
  const ahead = details.filter((show) => show.startsAt > now);
  return { current, upcoming: ahead.slice(0, 2), weekAhead: ahead };
}

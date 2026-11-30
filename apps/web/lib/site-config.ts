import type { DatabaseAdapter } from "@auvyra/database";
import { LANGUAGE_CODES } from "./i18n/languages";
import { z } from "zod";
import { CORNERS, FONT_FAMILIES, THEMES, type CornerKey, type FontFamilyKey, type FontPreset, type ThemeKey } from "./branding";

export const SITE_CONFIG_KEY = "site.config";
export const SITE_DRAFT_KEY = "site.draft";
export const SITE_HISTORY_KEY = "site.history";

export const HOMEPAGE_SECTIONS = {
  hero: "Hero and live player",
  "next-show": "Countdown to the next show",
  "on-air": "On air, next and later",
  featured: "Featured stories",
  news: "Latest news",
  articles: "Latest articles",
  events: "Upcoming events",
  competitions: "Competitions",
  presenters: "Presenters",
  "recently-played": "Recently played",
  "coming-up": "Coming up",
  requests: "Song requests",
  "top-tracks": "Top tracks",
  poll: "Listener poll",
  shoutouts: "Send a shoutout",
  "shoutout-wall": "Shoutout wall",
  newsletter: "Newsletter sign-up",
} as const;

export type HomepageSectionId = keyof typeof HOMEPAGE_SECTIONS;

const sectionIds = Object.keys(HOMEPAGE_SECTIONS) as [HomepageSectionId, ...HomepageSectionId[]];

const SIDEBAR_SECTIONS: string[] = ["recently-played", "coming-up", "requests", "top-tracks", "poll", "shoutouts", "shoutout-wall", "newsletter"];

/** The pages a station can retitle, hide and add blocks to. */
export const SITE_PAGES = {
  listen: "Listen live",
  schedule: "Schedule",
  presenters: "Presenters",
  news: "News",
  articles: "Articles",
  events: "Events",
  competitions: "Competitions",
  polls: "Polls",
  podcasts: "Podcasts",
  "listen-again": "Listen again",
  requests: "Song requests",
  charts: "Top tracks",
  "recently-played": "Recently played",
  shoutouts: "Shoutouts",
  contact: "Contact",
  apply: "Join the team",
  search: "Search",
} as const;

export type SitePageKey = keyof typeof SITE_PAGES;

/** A site-relative path or a web address. Rejects `javascript:` and `//evil.example`. */
const siteHref = z
  .string()
  .trim()
  .max(2048)
  .refine(
    (value) => /^\/(?![/\\])/.test(value) || (/^https?:\/\//i.test(value) && URL.canParse(value)),
    "Use a path such as /about, or a full address starting with https://",
  );

export const optionalHref = z.union([z.literal(""), siteHref]);

const linkFields = {
  label: z.string().trim().min(1, "Enter a label").max(40),
  href: siteHref,
};

export const navigationItemSchema = z.object({
  ...linkFields,
  /** A dropdown under this link. One level, because deeper menus do not work on phones. */
  children: z.array(z.object(linkFields)).max(12).default([]),
});

export type NavigationItem = z.infer<typeof navigationItemSchema>;

export const DEFAULT_NAVIGATION: NavigationItem[] = [
  { label: "Listen", href: "/listen", children: [] },
  { label: "Schedule", href: "/schedule", children: [] },
  { label: "Presenters", href: "/presenters", children: [] },
  { label: "News", href: "/news", children: [] },
  { label: "Articles", href: "/articles", children: [] },
  { label: "Recently Played", href: "/recently-played", children: [] },
  { label: "Join the team", href: "/apply", children: [] },
  { label: "Contact", href: "/contact", children: [] },
];

const YOUTUBE_ID = /(?:youtube(?:-nocookie)?\.com\/(?:watch\?(?:.*&)?v=|embed\/|live\/|shorts\/)|youtu\.be\/)([\w-]{11})/;

export function youtubeId(url: string): string | null {
  return YOUTUBE_ID.exec(url)?.[1] ?? null;
}

const hexColor = z.union([z.literal(""), z.string().regex(/^#[0-9a-fA-F]{6}$/, "Use a six-digit color such as #8B5CF6")]);
const dayOnly = z.union([z.literal(""), z.iso.date()]);

const blockText = z.string().trim().max(120);
const blockBody = z.string().trim().max(4000);
const blockLabel = z.string().trim().max(40);

/** How any block sits on the page. */
const blockStyleSchema = z.object({
  background: z.enum(["none", "surface", "primary", "accent", "custom"]).default("none"),
  backgroundColor: hexColor.default(""),
  textColor: hexColor.default(""),
  imageUrl: optionalHref.default(""),
  overlay: z.number().int().min(0).max(90).default(40),
  align: z.enum(["left", "center"]).default("left"),
  padding: z.enum(["none", "normal", "large"]).default("none"),
  width: z.enum(["normal", "narrow"]).default("normal"),
  animation: z.enum(["none", "rise", "fade"]).default("none"),
  /** Lets a menu link jump to this block, as `/page#anchor`. */
  anchor: z.union([z.literal(""), z.string().regex(/^[a-z0-9-]{1,60}$/, "Use lowercase letters, numbers and hyphens")]).default(""),
  hideOn: z.enum(["none", "phone", "desktop"]).default("none"),
  showFrom: dayOnly.default(""),
  showUntil: dayOnly.default(""),
  /** On pages other than the homepage: before or after the page's own content. */
  placement: z.enum(["below", "above"]).default("below"),
});

export type BlockStyle = z.infer<typeof blockStyleSchema>;

export const DEFAULT_BLOCK_STYLE: BlockStyle = blockStyleSchema.parse({});

const style = blockStyleSchema.prefault({});

export const WIDGET_KINDS = {
  listen: "Listen button",
  "now-playing": "Now playing card",
  "next-show": "Countdown to the next show",
  "schedule-today": "Today's schedule",
  requests: "Song request search",
  "recent-tracks": "Recently played",
  "top-tracks": "Top tracks",
  "latest-news": "Latest news",
  "latest-articles": "Latest articles",
  presenters: "Presenters",
  events: "Upcoming events",
  competitions: "Competitions",
  polls: "Listener poll",
  podcasts: "Podcasts",
  shoutout: "Shoutout form",
  "shoutout-wall": "Shoutout wall",
  contact: "Contact form",
  newsletter: "Newsletter sign-up",
  chat: "Live chat",
  "most-read": "Most read this week",
} as const;

export type WidgetKind = keyof typeof WIDGET_KINDS;

/**
 * Content a station adds itself. Text renders as text, and links pass the same
 * checks as the menu. Fields may be empty, because a draft is saved on every
 * change, and an unfinished block simply shows nothing to visitors.
 */
export const blockSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("hero"), style, heading: blockText, body: blockBody, label: blockLabel, href: optionalHref, imageUrl: optionalHref }),
  z.object({ type: z.literal("split"), style, heading: blockText, body: blockBody, label: blockLabel, href: optionalHref, imageUrl: optionalHref, flip: z.boolean() }),
  z.object({ type: z.literal("text"), style, heading: blockText, body: blockBody }),
  /** Sanitized when it is shown, like every other piece of rich text. */
  z.object({ type: z.literal("richtext"), style, html: z.string().max(100_000) }),
  z.object({ type: z.literal("image"), style, url: optionalHref, alt: blockText, href: optionalHref }),
  z.object({ type: z.literal("banner"), style, heading: blockText, body: blockBody, label: blockLabel, href: optionalHref }),
  z.object({ type: z.literal("video"), style, heading: blockText, url: z.string().trim().refine((value) => value === "" || youtubeId(value) !== null, "Use a YouTube link") }),
  z.object({
    type: z.literal("cards"),
    style,
    heading: blockText,
    items: z.array(z.object({ title: blockText, body: blockBody, imageUrl: optionalHref, href: optionalHref })).max(12),
  }),
  z.object({ type: z.literal("gallery"), style, heading: blockText, images: z.array(z.object({ url: optionalHref, alt: blockText })).max(24) }),
  z.object({ type: z.literal("sponsors"), style, heading: blockText, items: z.array(z.object({ name: blockText, imageUrl: optionalHref, href: optionalHref })).max(12) }),
  z.object({ type: z.literal("quote"), style, text: blockBody, author: blockText }),
  z.object({ type: z.literal("faq"), style, heading: blockText, items: z.array(z.object({ question: blockText, answer: blockBody })).max(20) }),
  z.object({ type: z.literal("stats"), style, heading: blockText, items: z.array(z.object({ value: blockLabel, label: blockText })).max(8) }),
  z.object({
    type: z.literal("pricing"),
    style,
    heading: blockText,
    plans: z.array(z.object({ name: blockText, price: blockLabel, features: blockBody, label: blockLabel, href: optionalHref, highlight: z.boolean() })).max(6),
  }),
  z.object({ type: z.literal("links"), style, heading: blockText, items: z.array(z.object({ label: blockLabel, href: optionalHref })).max(12) }),
  /** Donations go through the station's own links. Auvyra handles no money and keeps no totals: the goal is typed in. */
  z.object({
    type: z.literal("support"),
    style,
    heading: blockText,
    body: blockBody,
    links: z.array(z.object({ label: blockLabel, href: optionalHref })).max(4),
    goal: z.object({ show: z.boolean(), raised: z.number().min(0).max(1_000_000_000), target: z.number().min(0).max(1_000_000_000), currency: z.string().trim().max(4), note: blockText }),
  }),
  z.object({ type: z.literal("countdown"), style, heading: blockText, target: z.string().max(40), doneText: blockText }),
  z.object({ type: z.literal("map"), style, heading: blockText, query: z.string().trim().max(200) }),
  /** Runs in a sandboxed frame, so third-party code cannot reach the page around it. */
  z.object({ type: z.literal("embed"), style, heading: blockText, html: z.string().max(20_000), height: z.number().int().min(60).max(1200) }),
  z.object({ type: z.literal("divider"), style, line: z.boolean() }),
  z.object({ type: z.literal("spacer"), style, size: z.enum(["small", "medium", "large"]) }),
  z.object({ type: z.literal("widget"), style, kind: z.enum(Object.keys(WIDGET_KINDS) as [WidgetKind, ...WidgetKind[]]) }),
]);

export type Block = z.infer<typeof blockSchema>;
export type BlockType = Block["type"];

export const BLOCK_LABELS: Record<BlockType, string> = {
  hero: "Hero",
  split: "Image and text",
  text: "Text",
  richtext: "Formatted text",
  image: "Image",
  banner: "Button banner",
  video: "YouTube video",
  cards: "Cards",
  gallery: "Gallery",
  sponsors: "Sponsors",
  quote: "Quote",
  faq: "Questions",
  stats: "Stats",
  pricing: "Pricing",
  links: "Buttons",
  support: "Support us",
  countdown: "Countdown",
  map: "Map",
  embed: "Embed code",
  divider: "Divider",
  spacer: "Spacer",
  widget: "Radio feature",
};

export const blockName = (block: Block) => (block.type === "widget" ? WIDGET_KINDS[block.kind] : BLOCK_LABELS[block.type]);

export const SECTION_COLUMNS = { top: "Full width, above the columns", main: "Main column", sidebar: "Sidebar", bottom: "Full width, below the columns" } as const;

export type SectionColumn = keyof typeof SECTION_COLUMNS;

export const homepageSectionSchema = z
  .object({
    id: z.string().min(1).max(40),
    enabled: z.boolean(),
    column: z.enum(["top", "main", "sidebar", "bottom"]).optional(),
    /** Replaces the section's usual heading. */
    title: z.string().trim().max(60).default(""),
    hideOn: z.enum(["none", "phone", "desktop"]).default("none"),
    showFrom: dayOnly.default(""),
    showUntil: dayOnly.default(""),
    block: blockSchema.optional(),
  })
  .refine((section) => section.block !== undefined || section.id in HOMEPAGE_SECTIONS, "Unknown section");

export type HomepageSection = z.infer<typeof homepageSectionSchema>;

/** Dates are whole days, so a section can run for a season without anyone remembering to remove it. */
export function isWithinDates(from: string, until: string, now = new Date()): boolean {
  const today = now.toISOString().slice(0, 10);
  return (!from || today >= from) && (!until || today <= until);
}

const pageSettingsSchema = z.object({
  title: z.string().trim().max(80).default(""),
  description: z.string().trim().max(240).default(""),
  seoTitle: z.string().trim().max(70).default(""),
  seoDescription: z.string().trim().max(170).default(""),
  hidden: z.boolean().default(false),
  blocks: z.array(blockSchema).max(30).default([]),
});

export type PageSettings = z.infer<typeof pageSettingsSchema>;

export const FEATURES = {
  requests: "Song requests",
  likes: "Likes and top tracks",
  polls: "Listener polls",
  shoutouts: "Shoutouts",
  shoutoutWall: "Public shoutout wall",
  competitions: "Competitions",
  events: "Events",
  podcasts: "Podcasts",
  listenAgain: "Listen again: recordings of live shows",
  comments: "Comments on news and articles",
  newsletter: "Newsletter sign-up",
  accounts: "Listener accounts",
  chat: "Live chat",
  search: "Site search",
  lyrics: "Show lyrics when available",
  trackLinks: "Find this song on Spotify, Apple Music and YouTube",
  shareTrack: "Share the current track",
  sleepTimer: "Sleep timer",
  qualityPicker: "Stream quality picker",
  embed: "Embeddable player",
  app: "Listening in the Auvyra mobile app",
} as const;

export type FeatureKey = keyof typeof FEATURES;

const on = z.boolean().default(true);
const off = z.boolean().default(false);
const FEATURES_ON = { ...(Object.fromEntries(Object.keys(FEATURES).map((key) => [key, true])) as Record<FeatureKey, boolean>), newsletter: false, comments: false, accounts: false, chat: false, listenAgain: false };

const fontKey = z.union([z.literal(""), z.enum(Object.keys(FONT_FAMILIES) as [FontFamilyKey, ...FontFamilyKey[]])]);

const designSchema = z.object({
  buttons: z.enum(["rounded", "pill", "square"]).default("rounded"),
  cards: z.enum(["outlined", "elevated", "flat", "glass"]).default("outlined"),
  headings: z.enum(["rule", "plain", "underline", "filled"]).default("rule"),
  headingCase: z.enum(["upper", "normal"]).default("upper"),
  width: z.enum(["narrow", "standard", "wide"]).default("standard"),
  density: z.enum(["compact", "normal", "airy"]).default("normal"),
  logoSize: z.enum(["small", "medium", "large"]).default("medium"),
  headingFont: fontKey.default(""),
  bodyFont: fontKey.default(""),
  barStyle: z.enum(["bars", "mirror", "thin"]).default("bars"),
  barColor: z.enum(["primary", "accent", "gradient"]).default("primary"),
  motion: on,
  backgroundImage: optionalHref.default(""),
  backgroundDim: z.number().int().min(0).max(95).default(70),
  backgroundFixed: on,
  pattern: z.enum(["none", "dots", "grid", "diagonal"]).default("none"),
  ticker: off,
  headerSearch: on,
  headerSocials: off,
  playerBar: z.enum(["full", "compact"]).default("full"),
});

export type DesignSettings = z.infer<typeof designSchema>;

const customThemeSchema = z.object({
  background: z.string().regex(/^#[0-9a-fA-F]{6}$/).default("#101018"),
  surface: z.string().regex(/^#[0-9a-fA-F]{6}$/).default("#1a1a26"),
  elevated: z.string().regex(/^#[0-9a-fA-F]{6}$/).default("#252535"),
  foreground: z.string().regex(/^#[0-9a-fA-F]{6}$/).default("#f8fafc"),
  muted: z.string().regex(/^#[0-9a-fA-F]{6}$/).default("#a8b0c0"),
});

export type CustomTheme = z.infer<typeof customThemeSchema>;

export const siteConfigSchema = z.object({
  tagline: z.string().trim().max(160).default(""),
  footerText: z.string().trim().max(280).default(""),
  showPoweredBy: on,
  showListenButton: on,
  showListenerCount: off,
  navigation: z.array(navigationItemSchema).max(12).default(DEFAULT_NAVIGATION),
  homepage: z.array(homepageSectionSchema).max(60).default([]),

  theme: z.enum([...Object.keys(THEMES), "custom"] as string[] as [ThemeKey | "custom", ...(ThemeKey | "custom")[]]).default("midnight"),
  customTheme: customThemeSchema.prefault({}),
  corners: z.enum(Object.keys(CORNERS) as [CornerKey, ...CornerKey[]]).default("soft"),
  design: designSchema.prefault({}),
  headerStyle: z.enum(["standard", "centered"]).default("standard"),
  stickyHeader: on,
  showRequestButton: on,
  deck: z.object({ bars: on, artwork: on, host: on }).default({ bars: true, artwork: true, host: true }),
  announcement: z
    .object({ enabled: off, text: z.string().trim().max(200).default(""), href: optionalHref.default("") })
    .default({ enabled: false, text: "", href: "" }),
  popup: z
    .object({ enabled: off, heading: blockText.default(""), body: z.string().trim().max(500).default(""), label: blockLabel.default(""), href: optionalHref.default(""), delaySeconds: z.number().int().min(0).max(120).default(5) })
    .prefault({}),
  cookieNotice: z.object({ enabled: off, text: z.string().trim().max(300).default("This site uses cookies to keep things working."), href: optionalHref.default("") }).prefault({}),
  contactInfo: z
    .object({
      email: z.union([z.literal(""), z.email()]).default(""),
      phone: z.string().trim().max(40).default(""),
      whatsapp: z.string().trim().max(40).default(""),
      address: z.string().trim().max(300).default(""),
      hours: z.string().trim().max(200).default(""),
    })
    .prefault({}),
  footerCopyright: z.string().trim().max(120).default(""),
  /** The language visitors see the website in. Only the website: the dashboard stays in English. */
  language: z.enum(LANGUAGE_CODES).default("en"),
  footerShowMenu: on,
  footerLinks: z.array(z.object(linkFields)).max(8).default([]),
  pages: z.record(z.string(), pageSettingsSchema).default({}),
  features: z
    .object({
      requests: on,
      likes: on,
      polls: on,
      shoutouts: on,
      shoutoutWall: on,
      competitions: on,
      events: on,
      podcasts: on,
      listenAgain: off,
      comments: off,
      newsletter: off,
      accounts: off,
      chat: off,
      search: on,
      lyrics: on,
      trackLinks: on,
      shareTrack: on,
      sleepTimer: on,
      qualityPicker: on,
      embed: on,
      app: on,
    })
    .prefault(FEATURES_ON),
  /** Sections kept for reuse on any page. */
  savedSections: z.array(z.object({ id: z.string().max(40), label: z.string().trim().min(1).max(60), block: blockSchema })).max(30).default([]),
  /** A style tag ends at the first `<`, so CSS without one cannot break out of it. */
  customCss: z.string().max(20_000).refine((css) => !css.includes("<"), "Custom CSS cannot contain <").default(""),
});

export type SiteConfig = z.infer<typeof siteConfigSchema>;

/** What the Site Builder edits: the site config, plus the branding kept on the station. */
export interface BuilderValues extends SiteConfig {
  logoUrl: string;
  faviconUrl: string;
  primaryColor: string;
  accentColor: string;
  font: FontPreset;
}

const NO_SETTINGS: PageSettings = { title: "", description: "", seoTitle: "", seoDescription: "", hidden: false, blocks: [] };

/** `key` is a built-in page, or the slug of a page the station wrote. */
export const pageSettings = (config: Pick<SiteConfig, "pages">, key: string): PageSettings => config.pages[key] ?? NO_SETTINGS;

/** Which part of the homepage a section is in, unless the station has moved it. */
export function sectionColumn(section: Pick<HomepageSection, "id" | "column">): SectionColumn {
  return section.column ?? (SIDEBAR_SECTIONS.includes(section.id) ? "sidebar" : "main");
}

/** Keeps the saved order. A section introduced since then lands after the one it follows by default. */
export function normalizeSections(saved: HomepageSection[]): HomepageSection[] {
  const seen = new Set<string>();
  const ordered = saved.filter(({ id }) => !seen.has(id) && seen.add(id));
  sectionIds.forEach((id, index) => {
    if (seen.has(id)) return;
    const previous = ordered.findIndex((section) => section.id === sectionIds[index - 1]);
    ordered.splice(previous + 1, 0, { id, enabled: true, title: "", hideOn: "none", showFrom: "", showUntil: "" });
  });
  return ordered;
}

/** A malformed saved value must never take the public website down. */
export async function loadSiteConfig(db: DatabaseAdapter, stationId: string): Promise<SiteConfig> {
  const saved = await db.settings.get(stationId, SITE_CONFIG_KEY);
  const parsed = siteConfigSchema.safeParse(saved?.value ?? {});
  const config = parsed.success ? parsed.data : siteConfigSchema.parse({});
  return { ...config, homepage: normalizeSections(config.homepage) };
}

export async function saveSiteConfig(db: DatabaseAdapter, stationId: string, config: SiteConfig): Promise<void> {
  await db.settings.set(stationId, SITE_CONFIG_KEY, config);
}

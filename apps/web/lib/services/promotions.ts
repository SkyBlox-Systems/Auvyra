import "server-only";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { decryptSecret, encryptSecret } from "@auvyra/config";
import type { DatabaseAdapter, User } from "@auvyra/database";
import { z } from "zod";
import { can } from "../auth/permissions";
import { getEnv } from "../env";
import { fieldErrors, type FormResult } from "../forms";
import { MOST_GALLERY, MOST_GENRES, MOST_POST_PICTURES, MOST_POSTS, MOST_SOCIALS, SOCIAL_NETWORKS, type SocialNetwork } from "./promotions-options";

/**
 * Promotions on auvyra.org: a listing for the station, with its own page there, and up to ten posts
 * for events, offers and news, each shown for up to 30 days. They're kept here and sent to auvyra.org
 * whenever they're saved, where they go live straight away.
 *
 * auvyra.org needs to know a promotion really comes from this station. So the station makes a
 * random secret once, keeps it encrypted, and sends it with each update; it also shows the secret's
 * SHA-256, and only that, at /api/app/v1/promotions/proof. auvyra.org calls that address on the
 * station's own website and checks the two match: only whoever runs the website can send it.
 *
 * Pictures and links have to be on the station's own website; the only exception is links to the
 * station's pages on well-known social networks.
 */
const SCOPE_KEY = "promotions";
const MOST_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;
const NETWORKS = Object.keys(SOCIAL_NETWORKS) as [SocialNetwork, ...SocialNetwork[]];

const text = (max: number) => z.string().trim().max(max).transform((value) => value.replace(/[ \t]+\n/g, "\n"));
const address = z.string().trim().max(500).default("");
const optionalTime = z.union([z.literal(""), z.iso.datetime({ offset: true, error: "Choose a time" })]).default("");

export const listingSchema = z.preprocess(
  // Before 1.3.0 a listing had one genre.
  (value) => (value && typeof value === "object" && "genre" in value && !("genres" in value) ? { ...value, genres: [(value as { genre: unknown }).genre].filter(Boolean) } : value),
  z.object({
    enabled: z.boolean().default(false),
    /** One or two lines for the station's card. */
    summary: text(160).default(""),
    /** The station's page on auvyra.org. Plain text; blank lines start a new paragraph. */
    description: text(3000).default(""),
    genres: z.array(text(30)).max(MOST_GENRES, `Up to ${MOST_GENRES} genres`).default([]),
    location: text(80).default(""),
    language: text(40).default(""),
    bannerUrl: address,
    gallery: z.array(z.string().trim().max(500)).max(MOST_GALLERY, `Up to ${MOST_GALLERY} pictures`).default([]),
    /** Where the Listen button goes. Empty: the home page. */
    listenUrl: address,
    socials: z.array(z.object({ network: z.enum(NETWORKS), url: z.string().trim().max(300) })).max(MOST_SOCIALS).default([]),
  }),
);

export const postSchema = z
  .object({
    id: z.string().max(40).default(""),
    kind: z.enum(["event", "offer", "news"]).default("event"),
    title: z.string().trim().min(1, "Give it a title").max(80),
    text: text(2000).default(""),
    /** Pictures on this station's own website, such as ones from the Media Library. */
    imageUrl: address,
    gallery: z.array(z.string().trim().max(500)).max(MOST_POST_PICTURES, `Up to ${MOST_POST_PICTURES} more pictures`).default([]),
    /** Where it leads, on this station's own website. Empty: the home page. */
    link: address,
    buttonLabel: text(30).default(""),
    /** For an event: when it happens, and where. */
    happensAt: optionalTime,
    location: text(80).default(""),
    /** For an offer: a code to use. */
    code: text(40).default(""),
    /** When it's shown on auvyra.org. */
    startsAt: z.iso.datetime({ offset: true, error: "Choose when it starts" }),
    endsAt: z.iso.datetime({ offset: true, error: "Choose when it ends" }),
  })
  .refine((post) => Date.parse(post.endsAt) > Date.parse(post.startsAt), { path: ["endsAt"], message: "It has to end after it starts" })
  .refine((post) => Date.parse(post.endsAt) - Date.parse(post.startsAt) <= MOST_DAYS * DAY_MS, { path: ["endsAt"], message: `A promotion can run for ${MOST_DAYS} days at most` });

export const promotionsInputSchema = z.object({
  listing: listingSchema,
  posts: z.array(postSchema).max(MOST_POSTS, `Up to ${MOST_POSTS} at a time`),
});

export type PromotionPost = z.infer<typeof postSchema>;
export type PromotionListing = z.infer<typeof listingSchema>;

const savedSchema = z.object({
  listing: z.any().default({}),
  posts: z.array(z.any()).default([]),
  secret: z.string().default(""),
  sentAt: z.string().default(""),
  problem: z.string().default(""),
});
type Saved = z.infer<typeof savedSchema>;

const secretContext = (stationId: string) => `promotions:${stationId}`;

async function loadSaved(db: DatabaseAdapter, stationId: string): Promise<Saved> {
  const parsed = savedSchema.safeParse((await db.settings.get(stationId, SCOPE_KEY))?.value ?? {});
  return parsed.success ? parsed.data : savedSchema.parse({});
}

const emptyListing = (): PromotionListing => listingSchema.parse({});

/** What the Promotions page shows. The secret never leaves the server. */
export async function loadPromotions(db: DatabaseAdapter, stationId: string) {
  const saved = await loadSaved(db, stationId);
  const listing = listingSchema.safeParse(saved.listing ?? {});
  const posts = saved.posts.flatMap((post) => {
    const parsed = postSchema.safeParse(post);
    return parsed.success ? [parsed.data] : [];
  });
  return { listing: listing.success ? listing.data : emptyListing(), posts, sentAt: saved.sentAt, problem: saved.problem };
}

/** The station's secret, made the first time it's needed. */
async function secretFor(db: DatabaseAdapter, stationId: string): Promise<string> {
  const saved = await loadSaved(db, stationId);
  if (saved.secret) {
    try {
      return decryptSecret(saved.secret, getEnv().ENCRYPTION_KEY, secretContext(stationId));
    } catch {
      // The encryption key changed: a new secret, and auvyra.org simply sees the new one from now on.
    }
  }
  const secret = randomBytes(32).toString("base64url");
  await db.settings.set(stationId, SCOPE_KEY, { ...saved, secret: encryptSecret(secret, getEnv().ENCRYPTION_KEY, secretContext(stationId)) });
  return secret;
}

/** What /api/app/v1/promotions/proof shows: the secret's SHA-256, never the secret. Empty until there is one. */
export async function promotionsProof(db: DatabaseAdapter, stationId: string): Promise<string> {
  const saved = await loadSaved(db, stationId);
  if (!saved.secret) return "";
  try {
    return createHash("sha256").update(decryptSecret(saved.secret, getEnv().ENCRYPTION_KEY, secretContext(stationId))).digest("hex");
  } catch {
    return "";
  }
}

/**
 * A development copy (`next dev`) may use plain http, so promotions can be tried against a local
 * auvyra.org. A built station, as every real one is, always needs https.
 */
const allowsHttp = () => process.env.NODE_ENV === "development";

/** A picture or link on this station's own site, as a full address, "" for nothing, or null when it's anywhere else. */
export function ownAddress(value: string, siteUrl: string, http = false): string | null {
  if (!value) return "";
  try {
    const site = new URL(siteUrl);
    const url = new URL(value, site);
    return url.origin === site.origin && (url.protocol === "https:" || (http && url.protocol === "http:")) ? url.href : null;
  } catch {
    return null;
  }
}

/** The station's page on a social network, as an https address, or null when it isn't on that network. */
export function socialAddress(network: SocialNetwork, value: string): string | null {
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase().replace(/^www\./, "");
    const known = (SOCIAL_NETWORKS[network].hosts as readonly string[]).some((allowed) => host === allowed || host.endsWith(`.${allowed}`));
    return url.protocol === "https:" && known && !url.username && !url.password && url.pathname.length > 1 ? url.href : null;
  } catch {
    return null;
  }
}

export type Fetcher = (url: string, init?: RequestInit) => Promise<Response>;

const ON_SITE = "Use a picture from your own website, such as one from the Media Library";
const check = (fields: Record<string, string>): FormResult => ({ ok: false, fields, message: "Check the highlighted fields." });

/** The station's page on auvyra.org, worked out from where promotions are sent. */
export function promotionsPage(siteUrl: string): string {
  try {
    return new URL(`/promotions/${new URL(siteUrl).host}`, getEnv().AUVYRA_PROMOTIONS_URL).href;
  } catch {
    return "";
  }
}

/**
 * Saves the promotions and sends them to auvyra.org. Turning the listing off and leaving no posts
 * takes the station off auvyra.org. Owners only: it's the station speaking in public.
 */
export async function savePromotions({ db, user, stationId }: { db: DatabaseAdapter; user: User; stationId: string }, input: unknown, fetcher: Fetcher = fetch, now = new Date()): Promise<FormResult> {
  if (!can(user.role, "system.manage")) return { ok: false, message: "Only an owner can change the station's promotions." };
  const parsed = promotionsInputSchema.safeParse(input);
  if (!parsed.success) return fieldErrors(parsed.error);
  const env = getEnv();
  const siteUrl = new URL(env.APP_URL).origin;
  const http = allowsHttp();
  if (!siteUrl.startsWith("https://") && !http) return { ok: false, message: "Promotions need your website on https, set in APP_URL, so auvyra.org can check they come from you." };
  const own = (value: string) => ownAddress(value, siteUrl, http);

  // The listing: pictures and the Listen link on this site, social links on their networks.
  const given = parsed.data.listing;
  const bannerUrl = own(given.bannerUrl);
  if (bannerUrl === null) return check({ "listing.bannerUrl": ON_SITE });
  const listenUrl = own(given.listenUrl);
  if (listenUrl === null) return check({ "listing.listenUrl": "Link to a page on your own website" });
  const gallery: string[] = [];
  for (const [index, picture] of given.gallery.entries()) {
    const url = own(picture);
    if (url === null) return check({ [`listing.gallery.${index}`]: ON_SITE });
    if (url) gallery.push(url);
  }
  const socials: PromotionListing["socials"] = [];
  for (const [index, social] of given.socials.entries()) {
    if (!social.url) continue;
    const url = socialAddress(social.network, social.url);
    if (url === null) return check({ [`listing.socials.${index}`]: `Use the address of your station's page on ${SOCIAL_NETWORKS[social.network].label}, starting https://` });
    socials.push({ network: social.network, url });
  }
  const genres = [...new Set(given.genres.filter(Boolean))];
  const listing: PromotionListing = { ...given, bannerUrl, listenUrl, gallery, socials, genres };

  const posts: PromotionPost[] = [];
  for (const [index, post] of parsed.data.posts.entries()) {
    const imageUrl = own(post.imageUrl);
    const link = own(post.link);
    if (imageUrl === null) return check({ [`posts.${index}.imageUrl`]: ON_SITE });
    if (link === null) return check({ [`posts.${index}.link`]: "Link to a page on your own website" });
    const pictures: string[] = [];
    for (const [at, picture] of post.gallery.entries()) {
      const url = own(picture);
      if (url === null) return check({ [`posts.${index}.gallery.${at}`]: ON_SITE });
      if (url) pictures.push(url);
    }
    posts.push({
      ...post,
      id: post.id || randomUUID(),
      imageUrl,
      link,
      gallery: pictures,
      // Only what fits the kind.
      happensAt: post.kind === "event" ? post.happensAt : "",
      location: post.kind === "event" ? post.location : "",
      code: post.kind === "offer" ? post.code : "",
    });
  }
  // Finished ones are tidied away; they wouldn't show anyway.
  const current = posts.filter((post) => Date.parse(post.endsAt) > now.getTime());

  const saved = await loadSaved(db, stationId);
  await db.settings.set(stationId, SCOPE_KEY, { ...saved, listing, posts: current });
  const secret = await secretFor(db, stationId);

  let problem = "";
  try {
    const response = await fetcher(env.AUVYRA_PROMOTIONS_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", "User-Agent": "Auvyra" },
      body: JSON.stringify({ site: siteUrl, secret, listing, posts: current }),
      redirect: "error",
      signal: AbortSignal.timeout(20_000),
    });
    const answer = (await response.json().catch(() => null)) as { message?: unknown } | null;
    if (!response.ok) problem = typeof answer?.message === "string" && answer.message.length <= 300 ? answer.message : `auvyra.org answered ${response.status}.`;
  } catch {
    problem = "Couldn't reach auvyra.org. Your promotions are saved here; save again to send them.";
  }
  await db.settings.set(stationId, SCOPE_KEY, { ...(await loadSaved(db, stationId)), sentAt: problem ? saved.sentAt : now.toISOString(), problem });
  await db.activityLogs.record({ stationId, actorId: user.id, action: "promotions.saved", summary: `${user.name} updated the station's promotions on auvyra.org` });
  if (problem) return { ok: false, message: `Saved here, but not on auvyra.org: ${problem}` };
  const live = listing.enabled || current.length > 0;
  return { ok: true, message: live ? "Saved, and live on auvyra.org." : "Saved. Your station is off auvyra.org's promotions page." };
}

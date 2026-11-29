import { unserializePhp, type PhpValue } from "./php";
import {
  decodeEntities,
  emptyBundle,
  IMPORT_LIMITS,
  minutesBetween,
  parseDay,
  parseTime,
  plainText,
  webAddress,
  type ImportBundle,
  type ImportedPost,
  type ImportedShow,
} from "./types";

/**
 * WordPress, the most common radio station website. Two ways in:
 *
 * - The site's address. WordPress's public REST API gives posts and pages, and the Radio Station
 *   plugin's API, when the station turned it on, gives the weekly schedule and each show's hosts.
 * - The export file from Tools, Export, for a site whose API is switched off or which is no longer
 *   online. The Radio Station plugin keeps show times in it as PHP-serialised settings.
 */

/** Downloads JSON from the old site. Supplied by the caller, which guards the network. */
export type FetchJson = (url: string) => Promise<{ status: number; json: unknown }>;

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);
const text = (value: unknown) => (typeof value === "string" ? value : typeof value === "number" ? String(value) : "");
const rendered = (value: unknown) => (isObject(value) ? text(value.rendered) : text(value));

/** WordPress gives GMT dates without a zone: "2026-11-24T18:00:00". */
const gmtDate = (value: unknown): Date | null => {
  const raw = text(value).trim();
  if (!raw || raw.startsWith("0000")) return null;
  const date = new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(raw) ? raw : `${raw.replace(" ", "T")}Z`);
  return Number.isNaN(date.getTime()) ? null : date;
};

/** The site's address, cleaned up: "radio.example.com" becomes "https://radio.example.com". */
export function siteBase(input: string): string | null {
  const value = input.trim();
  if (!value) return null;
  const address = webAddress(/^https?:\/\//i.test(value) ? value : `https://${value}`);
  if (!address) return null;
  const url = new URL(address);
  // A username or password in the address is never sent on, so it is refused, not quietly dropped.
  if (url.username || url.password) return null;
  // An address pasted from inside the site still works: only the part before /wp-json or /wp-admin is kept.
  const path = url.pathname.replace(/\/(wp-json|wp-admin|wp-login\.php).*$/, "").replace(/\/+$/, "");
  return `${url.origin}${path}`;
}

function postFrom(item: Json): ImportedPost | null {
  const title = decodeEntities(plainText(rendered(item.title)));
  if (!title) return null;
  const embedded = isObject(item._embedded) ? item._embedded : {};
  const media = Array.isArray(embedded["wp:featuredmedia"]) ? embedded["wp:featuredmedia"][0] : null;
  const terms = Array.isArray(embedded["wp:term"]) ? embedded["wp:term"].flat() : [];
  const category = terms.find((term): term is Json => isObject(term) && term.taxonomy === "category" && term.slug !== "uncategorized");
  return {
    title,
    body: rendered(item.content),
    publishedAt: gmtDate(item.date_gmt) ?? gmtDate(item.date),
    imageUrl: isObject(media) ? webAddress(text(media.source_url)) : null,
    category: category ? decodeEntities(text(category.name)).slice(0, 80) || null : null,
    slug: text(item.slug) || null,
  };
}

async function listAll(fetchJson: FetchJson, url: string, limit: number): Promise<Json[]> {
  const items: Json[] = [];
  for (let page = 1; items.length < limit && page <= Math.ceil(limit / 100); page += 1) {
    const { status, json } = await fetchJson(`${url}${url.includes("?") ? "&" : "?"}per_page=100&page=${page}`);
    // A site can keep its posts or pages to itself. That is said, not shown as "none".
    if (page === 1 && status !== 200) throw new Error(`The site answered ${status}.`);
    // WordPress answers 400 for a page past the end.
    if (status !== 200 || !Array.isArray(json) || json.length === 0) break;
    items.push(...json.filter(isObject));
    if (json.length < 100) break;
  }
  return items.slice(0, limit);
}

/** Shifts from the Radio Station plugin's schedule, wherever they sit in the answer. */
function collectShifts(value: unknown, day: number | null, out: { day: number; shift: Json }[], depth = 0) {
  if (depth > 6) return;
  if (Array.isArray(value)) {
    for (const item of value) collectShifts(item, day, out, depth + 1);
    return;
  }
  if (!isObject(value)) return;
  if ("start" in value && "end" in value && ("show" in value || "day" in value)) {
    const shiftDay = parseDay(text(value.day)) ?? day;
    if (shiftDay !== null) out.push({ day: shiftDay, shift: value });
    return;
  }
  for (const [key, item] of Object.entries(value)) collectShifts(item, parseDay(key) ?? day, out, depth + 1);
}

/** "8:00 am", "08:00", or a date with a time in it. */
const timeIn = (value: unknown) => parseTime(text(value)) ?? parseTime(/(\d{1,2}:\d{2}(?:\s?[ap]\.?m\.?)?)/i.exec(text(value))?.[1]?.replace(/\./g, "") ?? "");

function addSlot(shows: Map<string, ImportedShow>, name: string, slot: { day: number; start: string; minutes: number }, timezone: string | null) {
  const show = shows.get(name.toLowerCase()) ?? { name, description: "", artworkUrl: null, presenters: [], slots: [], timezone };
  if (!show.slots.some((existing) => existing.day === slot.day && existing.start === slot.start && existing.minutes === slot.minutes)) show.slots.push(slot);
  shows.set(name.toLowerCase(), show);
  return show;
}

/** Everything the site's public API gives. Throws with a message to show when the site can't be read. */
export async function fromWordPressSite(base: string, fetchJson: FetchJson): Promise<ImportBundle> {
  const bundle = emptyBundle(`WordPress (${new URL(base).host})`);
  const index = await fetchJson(`${base}/wp-json/`);
  if (index.status !== 200 || !isObject(index.json) || !Array.isArray(index.json.namespaces)) {
    throw new Error("That site's WordPress API couldn't be read. Check the address, or use an export file from Tools, Export in WordPress instead.");
  }
  const namespaces = index.json.namespaces.map(text);

  const refused = (what: string) => (error: unknown) => {
    bundle.warnings.push(`The site wouldn't list its ${what}${error instanceof Error && /answered/.test(error.message) ? ` (${error.message.replace(/.$/, "")})` : ""}. Use an export file from Tools, Export in WordPress to bring them.`);
    return [] as Json[];
  };
  const posts = await listAll(fetchJson, `${base}/wp-json/wp/v2/posts?_embed=1`, IMPORT_LIMITS.news).catch(refused("posts"));
  bundle.news = posts.map(postFrom).filter((post): post is ImportedPost => post !== null);
  const pages = await listAll(fetchJson, `${base}/wp-json/wp/v2/pages?_embed=1`, IMPORT_LIMITS.pages).catch(refused("pages"));
  bundle.pages = pages.map(postFrom).filter((post): post is ImportedPost => post !== null);
  if (posts.length >= IMPORT_LIMITS.news) bundle.warnings.push(`Only the newest ${IMPORT_LIMITS.news} posts are imported.`);

  if (!namespaces.includes("radio")) {
    bundle.warnings.push("The Radio Station plugin's API isn't on, so shows and the schedule can't be read from this site. Turn on its REST API in the plugin's settings, or import an export file instead.");
    return bundle;
  }

  const schedule = await fetchJson(`${base}/wp-json/radio/schedule/`);
  if (schedule.status !== 200 || !isObject(schedule.json)) {
    bundle.warnings.push("The Radio Station plugin's schedule couldn't be read.");
    return bundle;
  }
  const timezone = text(schedule.json.timezone) || null;
  const shifts: { day: number; shift: Json }[] = [];
  collectShifts(schedule.json.schedule ?? schedule.json, null, shifts);
  const shows = new Map<string, ImportedShow>();
  for (const { day, shift } of shifts) {
    // Overrides are one-off changes, not the weekly schedule.
    if (Number(shift.override) === 1 || Number(shift.disabled) === 1) continue;
    const show = isObject(shift.show) ? shift.show : {};
    const name = decodeEntities(text(show.name) || text(shift.title)).trim();
    const start = timeIn(shift.start);
    const end = timeIn(shift.end);
    if (!name || !start || !end) {
      bundle.warnings.push(`A ${["", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"][day]} slot${name ? ` for ${name}` : ""} had times that couldn't be read, so it was skipped.`);
      continue;
    }
    const entry = addSlot(shows, name, { day, start, minutes: minutesBetween(start, end) }, timezone);
    for (const host of Array.isArray(show.hosts) ? show.hosts : []) {
      const hostName = decodeEntities(text(isObject(host) ? host.name : host)).trim();
      if (hostName && !entry.presenters.includes(hostName)) entry.presenters.push(hostName);
    }
  }

  // The show posts themselves, for each show's description and picture, when the plugin shares them.
  const showPosts = await listAll(fetchJson, `${base}/wp-json/wp/v2/show?_embed=1`, IMPORT_LIMITS.shows).catch(() => []);
  for (const post of showPosts) {
    const details = postFrom(post);
    const show = details && shows.get(details.title.toLowerCase());
    if (!details || !show) continue;
    show.description = plainText(details.body).slice(0, 2000);
    show.artworkUrl = details.imageUrl;
  }

  bundle.shows = [...shows.values()];
  const hosts = new Set(bundle.shows.flatMap((show) => show.presenters));
  bundle.presenters = [...hosts].map((name) => ({ name, bio: "", photoUrl: null, djNames: [] }));
  return bundle;
}

// The export file, read without a full XML parser: WordPress writes it in one fixed shape, with every
// free-text value in CDATA.
const cdata = (value: string) => value.replace(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/, "$1").replace(/\]\]\]\]><!\[CDATA\[>/g, "]]>");
/**
 * Every <name>...</name> in the file, in one pass. Not a pattern: a file of opening tags with none
 * closed would make a pattern search to the end of the file from each one, and a 10 MB file like
 * that would stop the whole station for an hour.
 */
function tags(xml: string, name: string, most = Number.POSITIVE_INFINITY): { whole: string; inner: string }[] {
  const open = `<${name}`;
  const close = `</${name}>`;
  const found: { whole: string; inner: string }[] = [];
  let at = 0;
  while (found.length < most) {
    const start = xml.indexOf(open, at);
    if (start < 0) break;
    const next = xml[start + open.length];
    // <items> is not <item>, and <item/> has nothing in it.
    if (next !== ">" && next !== " " && next !== "\n" && next !== "\t" && next !== "\r") {
      at = start + open.length;
      continue;
    }
    const openEnd = xml.indexOf(">", start);
    const end = openEnd < 0 ? -1 : xml.indexOf(close, openEnd + 1);
    // Not closed, so nothing after it is either.
    if (end < 0) break;
    found.push({ whole: xml.slice(start, end + close.length), inner: cdata(xml.slice(openEnd + 1, end)) });
    at = end + close.length;
  }
  return found;
}
const tag = (xml: string, name: string) => tags(xml, name, 1)[0]?.inner ?? "";

const unescapeXml = (value: string) => value.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");

/** The Radio Station plugin's show times: hour, minute and am or pm, for the start and the end. */
function shiftsOf(value: PhpValue | null): { day: number; start: string; end: string }[] {
  const list = Array.isArray(value) ? value : value && typeof value === "object" ? Object.values(value) : [];
  const out: { day: number; start: string; end: string }[] = [];
  for (const entry of list) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const field = (key: string) => String(entry[key] ?? "").trim();
    if (field("disabled") === "yes" || field("disabled") === "1") continue;
    const day = parseDay(field("day"));
    const start = parseTime(`${field("start_hour")}:${field("start_min").padStart(2, "0") || "00"}${field("start_meridian")}`);
    const end = parseTime(`${field("end_hour")}:${field("end_min").padStart(2, "0") || "00"}${field("end_meridian")}`);
    if (day !== null && start && end) out.push({ day, start, end });
  }
  return out;
}

export function fromWordPressExport(xml: string, fileName: string): ImportBundle {
  const bundle = emptyBundle(`a WordPress export (${fileName})`);
  if (!/<rss[\s>]/.test(xml) || !xml.includes("wordpress.org/export")) {
    bundle.warnings.push("That doesn't look like a WordPress export file. In WordPress, use Tools, Export, All content.");
    return bundle;
  }
  const site = tag(xml.split("<item>")[0] ?? "", "link") || undefined;
  const authors = new Map(tags(xml, "wp:author").map(({ inner }) => [tag(inner, "wp:author_id"), unescapeXml(tag(inner, "wp:author_display_name"))]));
  const items = tags(xml, "item").map(({ inner }) => inner);
  const attachments = new Map(items.filter((item) => tag(item, "wp:post_type") === "attachment").map((item) => [tag(item, "wp:post_id"), webAddress(tag(item, "wp:attachment_url"), site)]));
  const meta = (item: string) => new Map(tags(item, "wp:postmeta").map(({ inner }) => [tag(inner, "wp:meta_key"), tag(inner, "wp:meta_value")]));

  const shows = new Map<string, ImportedShow>();
  for (const item of items) {
    const type = tag(item, "wp:post_type");
    if (tag(item, "wp:status") !== "publish") continue;
    const fields = meta(item);
    const title = decodeEntities(unescapeXml(tag(item, "title"))).trim();
    const body = tag(item, "content:encoded");
    const image = attachments.get(fields.get("_thumbnail_id") ?? "") ?? attachments.get(fields.get("show_image_id") ?? "") ?? null;
    if (!title) continue;

    if (type === "post" || type === "page") {
      const category = tags(item, "category").find(({ whole }) => /domain="category"/.test(whole) && !/nicename="uncategorized"/.test(whole));
      const post: ImportedPost = {
        title,
        body,
        publishedAt: gmtDate(tag(item, "wp:post_date_gmt")),
        imageUrl: image,
        category: category ? decodeEntities(unescapeXml(category.inner)).slice(0, 80) : null,
        slug: tag(item, "wp:post_name") || null,
      };
      (type === "post" ? bundle.news : bundle.pages).push(post);
    }

    if (type === "show") {
      const show: ImportedShow = { name: title, description: plainText(body).slice(0, 2000), artworkUrl: image, presenters: [], slots: [], timezone: null };
      for (const shift of shiftsOf(unserializePhp(fields.get("show_sched") ?? ""))) {
        show.slots.push({ day: shift.day, start: shift.start, minutes: minutesBetween(shift.start, shift.end) });
      }
      const hostIds = unserializePhp(fields.get("show_user_list") ?? "");
      for (const id of Array.isArray(hostIds) ? hostIds : []) {
        const name = authors.get(String(id));
        if (name && !show.presenters.includes(name)) show.presenters.push(name);
      }
      if (Array.isArray(hostIds) && hostIds.length > show.presenters.length) bundle.warnings.push(`Some of ${title}'s hosts aren't in the export file, so they weren't linked. Add them after importing.`);
      if (show.slots.length === 0) bundle.warnings.push(`${title} has no times in the export file, so it's imported without a time. Set one after importing.`);
      shows.set(title.toLowerCase(), show);
    }
  }

  bundle.shows = [...shows.values()];
  bundle.presenters = [...new Set(bundle.shows.flatMap((show) => show.presenters))].map((name) => ({ name, bio: "", photoUrl: null, djNames: [] }));
  bundle.news = bundle.news.sort((a, b) => (b.publishedAt?.getTime() ?? 0) - (a.publishedAt?.getTime() ?? 0)).slice(0, IMPORT_LIMITS.news);
  if (items.length > 0 && bundle.news.length + bundle.pages.length + bundle.shows.length === 0) bundle.warnings.push("The file has no published posts, pages or shows.");
  return bundle;
}

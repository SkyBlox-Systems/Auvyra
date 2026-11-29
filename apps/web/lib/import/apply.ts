import { isConflictError, type DatabaseAdapter, type Presenter, type Station, type User } from "@auvyra/database";
import { sanitizeRichText } from "../sanitize";
import { sameName, saveDjNames } from "../services/live-host";
import { uniqueSlug } from "../forms";
import { toSlug } from "../slug";
import { IMPORT_KINDS, IMPORT_LIMITS, MOST_TEXT, type ImportBundle, type ImportKind, type ImportedPost, type ImportedShow } from "./types";

/**
 * Saves what an importer read. Nothing that's already there is touched: a presenter or show with
 * the same name, or a story or page with the same address, is left as it is and counted as skipped.
 * Running the same import twice therefore adds nothing the second time.
 */

export interface ImportContext {
  db: DatabaseAdapter;
  user: User;
  station: Station;
}

export interface ImportChoices {
  kinds: ImportKind[];
  /** Copy pictures onto this server, so they keep working when the old site goes. */
  copyImages: boolean;
  /** The station confirmed these people agreed to its emails. Subscribers are never imported without it. */
  subscribersConsented: boolean;
}

/** Copies one picture and gives its new address, or null to keep the old one. Supplied by the caller. */
export type CopyImage = (url: string) => Promise<string | null>;

export interface KindPreview {
  kind: ImportKind;
  found: number;
  /** Already in Auvyra, so they'd be skipped. */
  existing: number;
  examples: string[];
}

export interface ImportPreview {
  source: string;
  kinds: KindPreview[];
  images: number;
  warnings: string[];
}

export interface ImportResult {
  created: Record<ImportKind, number>;
  skipped: Record<ImportKind, number>;
  imagesCopied: number;
  warnings: string[];
}

async function allPresenters(db: DatabaseAdapter, stationId: string): Promise<Presenter[]> {
  const presenters: Presenter[] = [];
  for (let page = 1; page <= 50; page += 1) {
    const result = await db.presenters.list({ stationId }, { page, perPage: 100 });
    presenters.push(...result.items);
    if (page >= result.totalPages) break;
  }
  return presenters;
}

async function existingShowNames(db: DatabaseAdapter, stationId: string): Promise<Set<string>> {
  const names = new Set<string>();
  for (let page = 1; page <= 50; page += 1) {
    const result = await db.shows.list({ stationId }, { page, perPage: 100 });
    for (const show of result.items) names.add(sameName(show.name));
    if (page >= result.totalPages) break;
  }
  return names;
}

const postSlug = (post: ImportedPost, fallback: string) => toSlug(post.slug || post.title, fallback);

const pictures = (bundle: ImportBundle) =>
  new Set(
    [
      ...bundle.presenters.map((presenter) => presenter.photoUrl),
      ...bundle.shows.map((show) => show.artworkUrl),
      ...[...bundle.news, ...bundle.pages].flatMap((post) => [post.imageUrl, ...[...post.body.slice(0, MOST_TEXT).matchAll(IMAGES)].map((match) => match[1]!)]),
    ].filter((url): url is string => Boolean(url && /^https?:\/\//i.test(url))),
  );

export async function previewImport({ db, station }: ImportContext, bundle: ImportBundle): Promise<ImportPreview> {
  const [presenters, showNames] = await Promise.all([allPresenters(db, station.id), existingShowNames(db, station.id)]);
  const presenterNames = new Set(presenters.map((presenter) => sameName(presenter.name)));
  const countExisting = async (posts: ImportedPost[], repository: "news" | "pages") => {
    let existing = 0;
    for (const post of posts.slice(0, IMPORT_LIMITS[repository])) if (await db[repository].findBySlug(station.id, postSlug(post, repository))) existing += 1;
    return existing;
  };
  let subscribersExisting = 0;
  for (const subscriber of bundle.subscribers.slice(0, IMPORT_LIMITS.subscribers)) {
    if (await db.records.findByUniqueKey(station.id, "subscriber", subscriber.email)) subscribersExisting += 1;
  }

  const kinds: KindPreview[] = [
    { kind: "presenters", found: bundle.presenters.length, existing: bundle.presenters.filter((presenter) => presenterNames.has(sameName(presenter.name))).length, examples: bundle.presenters.slice(0, 5).map((presenter) => presenter.name) },
    { kind: "shows", found: bundle.shows.length, existing: bundle.shows.filter((show) => showNames.has(sameName(show.name))).length, examples: bundle.shows.slice(0, 5).map((show) => show.name) },
    { kind: "news", found: bundle.news.length, existing: await countExisting(bundle.news, "news"), examples: bundle.news.slice(0, 5).map((post) => post.title) },
    { kind: "pages", found: bundle.pages.length, existing: await countExisting(bundle.pages, "pages"), examples: bundle.pages.slice(0, 5).map((post) => post.title) },
    { kind: "subscribers", found: bundle.subscribers.length, existing: subscribersExisting, examples: bundle.subscribers.slice(0, 3).map((subscriber) => subscriber.email.replace(/^(.).*@/, "$1…@")) },
  ];
  return { source: bundle.source, kinds: kinds.filter((entry) => entry.found > 0), images: pictures(bundle).size, warnings: bundle.warnings };
}

/** Today's date where the station is, as "2026-11-24". */
const today = (timezone: string) => new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

const validZone = (zone: string | null): zone is string => {
  if (!zone) return false;
  try {
    new Intl.DateTimeFormat("en", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
};

/** WordPress shortcodes mean nothing outside WordPress. A caption keeps its picture and its words. */
// Bounded, so a page of unclosed brackets can't make this search to the end of the text from each one.
const withoutShortcodes = (html: string) => html.replace(/\[\/?(?:caption|gallery|embed|audio|video|playlist|et_pb_[a-z_]{1,40}|vc_[a-z_]{1,40}|fusion_[a-z_]{1,40})(?:\s[^\]]{0,2000})?\]/gi, "");

/** Pictures in a story's HTML. Bounded for the same reason. */
const IMAGES = /<img\s[^>]{0,2000}?src="([^"]{1,2048})"/gi;

/**
 * One Auvyra show per time a show is on: a show at 8am on weekdays and 10am on Saturdays becomes two,
 * with the same name, because each Auvyra show has one start time.
 */
function showTimes(show: ImportedShow) {
  const groups = new Map<string, { start: string; minutes: number; days: number[]; once?: string }>();
  for (const slot of show.slots) {
    const key = slot.once ? `once|${slot.once}|${slot.start}|${slot.minutes}` : `${slot.start}|${slot.minutes}`;
    const group = groups.get(key) ?? { start: slot.start, minutes: slot.minutes, days: [], once: slot.once };
    if (!group.days.includes(slot.day)) group.days.push(slot.day);
    groups.set(key, group);
  }
  return [...groups.values()].map((group) => ({ ...group, days: group.days.sort((a, b) => a - b) }));
}

export async function applyImport(context: ImportContext, bundle: ImportBundle, choices: ImportChoices, copyImage: CopyImage): Promise<ImportResult> {
  const { db, user, station } = context;
  const created = Object.fromEntries(IMPORT_KINDS.map((kind) => [kind, 0])) as Record<ImportKind, number>;
  const skipped = { ...created };
  const warnings: string[] = [];
  const wanted = new Set(choices.kinds);

  // Pictures, each copied once however often it's used.
  const copies = new Map<string, Promise<string | null>>();
  let imagesCopied = 0;
  let imageFailures = 0;
  const picture = async (url: string | null): Promise<string | null> => {
    if (!url) return null;
    if (!choices.copyImages) return url;
    if (!copies.has(url)) {
      if (copies.size >= IMPORT_LIMITS.images) return url;
      copies.set(
        url,
        copyImage(url)
          .then((copied) => {
            if (copied) imagesCopied += 1;
            else imageFailures += 1;
            return copied ?? url;
          })
          .catch(() => {
            imageFailures += 1;
            return url;
          }),
      );
    }
    return copies.get(url)!;
  };
  const bodyWithPictures = async (html: string) => {
    const cleaned = sanitizeRichText(withoutShortcodes(html.slice(0, MOST_TEXT)));
    if (!choices.copyImages) return cleaned;
    let result = cleaned;
    for (const [, url] of cleaned.matchAll(IMAGES)) {
      // Only pictures with a full web address: anything else was never going to load.
      if (!/^https?:\/\//i.test(url!)) continue;
      const copied = await picture(url!.replace(/&amp;/g, "&"));
      if (copied && copied !== url) result = result.split(`src="${url}"`).join(`src="${copied}"`);
    }
    return result;
  };

  // Presenters first, so shows can be linked to them, including presenters only named by a show.
  const presenters = await allPresenters(db, station.id);
  const presenterIds = new Map(presenters.map((presenter) => [sameName(presenter.name), presenter.id]));
  if (wanted.has("presenters")) {
    for (const presenter of bundle.presenters.slice(0, IMPORT_LIMITS.presenters)) {
      const key = sameName(presenter.name);
      if (!key) continue;
      if (presenterIds.has(key)) {
        skipped.presenters += 1;
        continue;
      }
      const slug = await uniqueSlug(toSlug(presenter.name, "presenter"), async (candidate) => Boolean(await db.presenters.findBySlug(station.id, candidate)));
      const record = await db.presenters.create({ stationId: station.id, name: presenter.name.slice(0, 120), slug, bio: presenter.bio.slice(0, 10_000), photoUrl: await picture(presenter.photoUrl), status: "active" });
      if (presenter.djNames.length > 0) await saveDjNames(db, station.id, record.id, presenter.djNames.slice(0, 5));
      presenterIds.set(key, record.id);
      created.presenters += 1;
    }
  }

  if (wanted.has("shows")) {
    const showNames = await existingShowNames(db, station.id);
    const missingHosts = new Set<string>();
    for (const show of bundle.shows.slice(0, IMPORT_LIMITS.shows)) {
      if (showNames.has(sameName(show.name))) {
        skipped.shows += 1;
        continue;
      }
      const timezone = validZone(show.timezone) ? show.timezone : station.timezone;
      if (show.timezone && !validZone(show.timezone)) warnings.push(`${show.name}'s time zone "${show.timezone}" isn't one Auvyra knows, so your station's was used.`);
      const ids: string[] = [];
      for (const name of show.presenters) {
        const id = presenterIds.get(sameName(name));
        if (id) ids.push(id);
        else missingHosts.add(name);
      }
      const artworkUrl = await picture(show.artworkUrl);
      const times = showTimes(show);
      // A show with no time is kept as a draft, so it's there to finish rather than lost.
      for (const time of times.length > 0 ? times : [null]) {
        const slug = await uniqueSlug(toSlug(show.name, "show"), async (candidate) => Boolean(await db.shows.findBySlug(station.id, candidate)));
        await db.shows.create({
          stationId: station.id,
          name: show.name.slice(0, 160),
          slug,
          description: show.description.slice(0, 2000),
          artworkUrl,
          presenterIds: ids,
          timezone,
          startDate: time?.once ?? today(timezone),
          startTime: time?.start ?? "00:00",
          durationMinutes: Math.max(1, Math.min(1440, time?.minutes ?? 60)),
          recurrence: time && !time.once ? { frequency: "weekly", daysOfWeek: time.days, until: null } : { frequency: "none", daysOfWeek: [], until: null },
          status: time ? "active" : "draft",
        });
      }
      showNames.add(sameName(show.name));
      created.shows += 1;
    }
    if (missingHosts.size > 0) {
      warnings.push(`${[...missingHosts].slice(0, 5).join(", ")}${missingHosts.size > 5 ? " and others" : ""} present imported shows but weren't imported as presenters, so they weren't linked. Import presenters too, or link them on each show.`);
    }
  }

  for (const kind of ["news", "pages"] as const) {
    if (!wanted.has(kind)) continue;
    for (const post of (kind === "news" ? bundle.news : bundle.pages).slice(0, IMPORT_LIMITS[kind])) {
      const slug = postSlug(post, kind === "news" ? "story" : "page");
      if (await db[kind].findBySlug(station.id, slug)) {
        skipped[kind] += 1;
        continue;
      }
      const common = {
        stationId: station.id,
        title: post.title.slice(0, 200),
        slug,
        body: (await bodyWithPictures(post.body)).slice(0, 500_000),
        status: "published" as const,
        publishedAt: post.publishedAt ?? new Date(),
      };
      if (kind === "news") await db.news.create({ ...common, authorId: user.id, category: post.category, featuredImageUrl: await picture(post.imageUrl) });
      else await db.pages.create({ ...common, showInNavigation: false });
      created[kind] += 1;
    }
  }

  if (wanted.has("subscribers")) {
    if (!choices.subscribersConsented) warnings.push("Subscribers weren't imported, because you didn't confirm they agreed to your emails.");
    else
      for (const subscriber of bundle.subscribers.slice(0, IMPORT_LIMITS.subscribers)) {
        try {
          await db.records.create({
            stationId: station.id,
            kind: "subscriber",
            uniqueKey: subscriber.email,
            status: "subscribed",
            data: { email: subscriber.email, consentedAt: subscriber.consentedAt ?? new Date().toISOString(), importedFrom: bundle.source },
          });
          created.subscribers += 1;
        } catch (error) {
          if (!isConflictError(error)) throw error;
          skipped.subscribers += 1;
        }
      }
  }

  await Promise.all(copies.values());
  if (imageFailures > 0) warnings.push(`${imageFailures} ${imageFailures === 1 ? "picture" : "pictures"} couldn't be copied, so ${imageFailures === 1 ? "it still loads" : "they still load"} from the old site.`);
  if (choices.copyImages && pictures(bundle).size > IMPORT_LIMITS.images) warnings.push(`Only the first ${IMPORT_LIMITS.images} pictures were copied. The rest still load from the old site.`);

  const total = IMPORT_KINDS.reduce((sum, kind) => sum + created[kind], 0);
  await db.activityLogs.record({ stationId: station.id, actorId: user.id, action: "import.completed", summary: `${user.name} imported ${total} ${total === 1 ? "item" : "items"} from ${bundle.source}` });
  return { created, skipped, imagesCopied, warnings: [...bundle.warnings, ...warnings] };
}

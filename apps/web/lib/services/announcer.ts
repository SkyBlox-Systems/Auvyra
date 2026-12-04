import { expandShows, isConflictError, type DatabaseAdapter, type Station } from "@auvyra/database";
import { formatTime } from "../format";
import { listenerFromRecord } from "./accounts";
import { isEmailReady, queueEmail, renderEmail, siteLink } from "./email";
import { appDevicesFor, hasAppDevices, notifyAppDevices, type PushFetch } from "./app-push";
import { hasEvent, sendEvent, type Deliver } from "./webhooks";

const MINUTE_MS = 60 * 1000;
/** Wide enough that a late tick still catches a show, and the record stops a second announcement. */
const START_WINDOW_MS = 3 * MINUTE_MS;
const POST_WINDOW_MS = 15 * MINUTE_MS;
export const REMINDER_LEAD_MS = 15 * MINUTE_MS;
const KEPT = 1000;

export interface LiveState {
  isLive: boolean;
  streamerName: string;
}

export interface AnnouncerOptions {
  now?: Date;
  deliver?: Deliver;
  /** What AzuraCast says is on air now. Left out, live DJs are not announced. */
  live?: (stationId: string) => Promise<LiveState | null>;
  /** Sends app notifications through Expo. Tests pass a stand-in. */
  push?: PushFetch;
}

/** Records that an announcement went out. False means it already had, from here or before a restart. */
async function once(db: DatabaseAdapter, stationId: string, key: string): Promise<boolean> {
  try {
    await db.records.create({ stationId, kind: "announced", uniqueKey: key, status: "done" });
    return true;
  } catch (error) {
    if (isConflictError(error)) return false;
    throw error;
  }
}

async function pruneOld(db: DatabaseAdapter, stationId: string) {
  const filter = { stationId, kind: "announced" as const };
  if ((await db.records.count(filter)) <= KEPT) return;
  const { items } = await db.records.list(filter, { page: Math.floor(KEPT / 100) + 1, perPage: 100 });
  await Promise.all(items.map((item) => db.records.delete(item.id)));
}

const plain = (html: string, length: number) => {
  const text = html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  return text.length > length ? `${text.slice(0, length - 1)}…` : text;
};

/** Shows that have just started, with who presents them. */
async function startingShows(db: DatabaseAdapter, station: Station, now: Date) {
  const shows = await db.shows.listActive(station.id);
  const starting = expandShows(shows, new Date(now.getTime() - START_WINDOW_MS), new Date(now.getTime() + MINUTE_MS)).filter(
    (item) => item.startsAt <= now && item.startsAt.getTime() > now.getTime() - START_WINDOW_MS,
  );
  return Promise.all(
    starting.map(async (item) => {
      const show = shows.find((candidate) => candidate.id === item.showId);
      const presenters = show?.presenterIds.length ? await db.presenters.findByIds(show.presenterIds) : [];
      return { item, show, names: presenters.map((presenter) => presenter.name).join(" and ") };
    }),
  );
}

async function announceShows(db: DatabaseAdapter, station: Station, now: Date, deliver?: Deliver) {
  for (const { item, show, names } of await startingShows(db, station, now)) {
    if (!(await once(db, station.id, `show:${item.showId}:${item.startsAt.toISOString()}`))) continue;
    await sendEvent(
      db,
      station,
      "show.started",
      { title: `${item.name} is on air now`, description: [names && `With ${names}.`, show?.description && plain(show.description, 300)].filter(Boolean).join(" "), url: siteLink("/listen"), imageUrl: show?.artworkUrl },
      { deliver },
    );
  }
}

async function announcePosts(db: DatabaseAdapter, station: Station, now: Date, deliver?: Deliver) {
  for (const kind of ["news", "articles"] as const) {
    const { items } = await db[kind].listPublished(station.id, { perPage: 10 }, now);
    for (const post of items) {
      const at = post.publishedAt ?? post.createdAt;
      // Only what has just gone live, so connecting a channel never floods it with old stories.
      if (now.getTime() - at.getTime() > POST_WINDOW_MS) continue;
      if (!(await once(db, station.id, `post:${post.id}`))) continue;
      const excerpt = "excerpt" in post && typeof post.excerpt === "string" && post.excerpt ? post.excerpt : plain(post.body, 300);
      await sendEvent(
        db,
        station,
        "post.published",
        { title: post.title, description: excerpt, url: siteLink(`/${kind}/${post.slug}`), imageUrl: post.featuredImageUrl },
        { deliver, publishedAt: at },
      );
    }
  }
}

const lastLive = new Map<string, LiveState>();

/**
 * Reads who's on air, and returns them only if they've just gone live. Read once a minute and shared
 * by webhooks and app notifications, since a second reading would never see the change.
 */
async function justWentLive(station: Station, live: NonNullable<AnnouncerOptions["live"]>): Promise<LiveState | null> {
  const state = await live(station.id);
  if (!state) return null;
  const before = lastLive.get(station.id);
  lastLive.set(station.id, state);
  // The first reading after a restart only sets the baseline.
  if (!before || !state.isLive || (before.isLive && before.streamerName === state.streamerName)) return null;
  return state;
}

async function announceLive(db: DatabaseAdapter, station: Station, now: Date, state: LiveState, deliver?: Deliver) {
  if (!(await once(db, station.id, `live:${state.streamerName}:${now.toISOString().slice(0, 16)}`))) return;
  const name = state.streamerName || "A live DJ";
  await sendEvent(db, station, "live.started", { title: `${name} is live on ${station.name}`, url: siteLink("/listen") }, { deliver });
}

/** Where a tapped notification takes the app: the station, by its website's address. */
const stationData = () => ({ station: new URL(siteLink("/")).origin, screen: "listen" });

/** Tells phones that follow a show, or every show, that it has started. */
async function notifyShows(db: DatabaseAdapter, station: Station, now: Date, push?: PushFetch) {
  for (const { item, names } of await startingShows(db, station, now)) {
    if (!(await once(db, station.id, `push:show:${item.showId}:${item.startsAt.toISOString()}`))) continue;
    const devices = await appDevicesFor(db, station.id, (device) => device.allShows || device.shows.includes(item.showId));
    if (devices.length === 0) continue;
    await notifyAppDevices(db, devices, { title: `${item.name} is on air`, body: names ? `With ${names} on ${station.name}. Tap to listen.` : `On ${station.name} now. Tap to listen.`, data: stationData() }, push);
  }
}

/** Tells phones that asked when a DJ goes live. */
async function notifyLive(db: DatabaseAdapter, station: Station, now: Date, state: LiveState, push?: PushFetch) {
  if (!(await once(db, station.id, `push:live:${state.streamerName}:${now.toISOString().slice(0, 16)}`))) return;
  const devices = await appDevicesFor(db, station.id, (device) => device.live);
  if (devices.length === 0) return;
  const name = state.streamerName || "A live DJ";
  await notifyAppDevices(db, devices, { title: `${name} is live`, body: `On ${station.name} now. Tap to listen.`, data: stationData() }, push);
}

/** Emails listeners who asked, shortly before a show they saved begins. */
async function sendReminders(db: DatabaseAdapter, station: Station, now: Date) {
  if (!(await isEmailReady(db, station.id))) return;
  const shows = await db.shows.listActive(station.id);
  const soon = expandShows(shows, now, new Date(now.getTime() + REMINDER_LEAD_MS)).filter((item) => item.startsAt > now && item.startsAt.getTime() <= now.getTime() + REMINDER_LEAD_MS);
  if (soon.length === 0) return;
  const showIds = new Set(soon.map((item) => item.showId));

  for (let page = 1, totalPages = 1; page <= totalPages; page += 1) {
    const result = await db.records.list({ stationId: station.id, kind: "favorite", value: "show" }, { page, perPage: 100 });
    totalPages = result.totalPages;
    for (const favorite of result.items) {
      const targetId = String(favorite.data.targetId ?? "");
      if (favorite.data.remind !== true || !favorite.parentId || !showIds.has(targetId)) continue;
      for (const item of soon.filter((occurrence) => occurrence.showId === targetId)) {
        if (!(await once(db, station.id, `reminder:${favorite.parentId}:${item.showId}:${item.startsAt.toISOString()}`))) continue;
        const record = await db.records.findById(favorite.parentId);
        const listener = record ? listenerFromRecord(record) : null;
        if (!listener || listener.status !== "active" || !listener.verified) continue;
        const minutes = Math.max(1, Math.round((item.startsAt.getTime() - now.getTime()) / MINUTE_MS));
        const message = renderEmail(
          { name: station.name, primaryColor: station.branding.primaryColor },
          {
            subject: `${item.name} starts at ${formatTime(item.startsAt, station.timezone)}`,
            heading: `${item.name} starts in ${minutes} ${minutes === 1 ? "minute" : "minutes"}`,
            paragraphs: [`You asked us to remind you. It is on ${station.name} at ${formatTime(item.startsAt, station.timezone)}.`],
            action: { label: "Listen live", url: siteLink("/listen") },
            footer: "Turn these reminders off on the show's page, or in your account.",
          },
        );
        await queueEmail(db, station.id, listener.email, message);
      }
    }
  }
}

/** Runs every minute from the background worker. Each step stands alone, so one failure skips only itself. */
export async function runAnnouncements(db: DatabaseAdapter, options: AnnouncerOptions = {}): Promise<void> {
  const now = options.now ?? new Date();
  const { items: stations } = await db.stations.list({ perPage: 100 });
  for (const station of stations) {
    const steps: (() => Promise<void>)[] = [() => sendReminders(db, station, now)];
    const pushing = await hasAppDevices(db, station.id).catch(() => false);
    const webhookLive = Boolean(options.live) && (await hasEvent(db, station.id, "live.started"));
    const wentLive = options.live && (webhookLive || pushing) ? await justWentLive(station, options.live).catch(() => null) : null;
    if (await hasEvent(db, station.id, "show.started")) steps.push(() => announceShows(db, station, now, options.deliver));
    if (await hasEvent(db, station.id, "post.published")) steps.push(() => announcePosts(db, station, now, options.deliver));
    if (wentLive && webhookLive) steps.push(() => announceLive(db, station, now, wentLive, options.deliver));
    if (pushing) steps.push(() => notifyShows(db, station, now, options.push));
    if (wentLive && pushing) steps.push(() => notifyLive(db, station, now, wentLive, options.push));
    for (const step of steps) await step().catch(() => undefined);
    await pruneOld(db, station.id).catch(() => undefined);
  }
}

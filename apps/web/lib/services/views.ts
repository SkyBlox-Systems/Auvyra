import { isConflictError, type DatabaseAdapter } from "@auvyra/database";

export type ViewedKind = "news" | "articles";

const DAY_MS = 24 * 60 * 60 * 1000;
const FLUSH_MS = 60 * 1000;
const REPEAT_MS = 30 * 60 * 1000;
const MOST_REMEMBERED = 20_000;
const BOTS = /bot|crawl|spider|slurp|preview|facebookexternalhit|embedly|monitor|headless|lighthouse/i;

interface Tally {
  stationId: string;
  kind: ViewedKind;
  postId: string;
  day: string;
  count: number;
}

interface ViewState {
  /** Counted in memory and written once a minute, so a busy story costs one write, not one per reader. */
  pending: Map<string, Tally>;
  /** Who read what recently, kept as an opaque key, so a refresh does not count twice. */
  recent: Map<string, number>;
  flushing: Promise<void>;
  timer: ReturnType<typeof setInterval> | null;
}

// Next builds route handlers and pages separately, so module state would not be shared between them.
const shared = globalThis as typeof globalThis & { __auvyraViews?: ViewState };
const state = (shared.__auvyraViews ??= { pending: new Map(), recent: new Map(), flushing: Promise.resolve(), timer: null });
const { pending, recent } = state;

export interface View {
  stationId: string;
  kind: ViewedKind;
  postId: string;
  /** A short-lived digest of the reader. Never stored. */
  visitor: string;
  userAgent: string;
}

/** Nothing about the reader is kept: only how many times each post was read on each day. */
export function recordView(db: DatabaseAdapter, view: View, now = Date.now()): boolean {
  if (!view.userAgent || BOTS.test(view.userAgent)) return false;
  const seen = `${view.visitor}|${view.postId}`;
  const last = recent.get(seen);
  if (last && now - last < REPEAT_MS) return false;
  if (recent.size > MOST_REMEMBERED) recent.clear();
  recent.set(seen, now);

  const day = new Date(now).toISOString().slice(0, 10);
  const key = `${view.stationId}|${view.kind}|${view.postId}|${day}`;
  const tally = pending.get(key) ?? { stationId: view.stationId, kind: view.kind, postId: view.postId, day, count: 0 };
  tally.count += 1;
  pending.set(key, tally);
  state.timer ??= setInterval(() => void flushViews(db).catch(() => undefined), FLUSH_MS);
  state.timer.unref?.();
  return true;
}

async function write(db: DatabaseAdapter, tally: Tally) {
  const uniqueKey = `${tally.kind}:${tally.postId}:${tally.day}`;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const existing = await db.records.findByUniqueKey(tally.stationId, "post_views", uniqueKey);
    if (existing) {
      await db.records.update(existing.id, { data: { ...existing.data, count: Number(existing.data.count ?? 0) + tally.count } });
      return;
    }
    try {
      await db.records.create({ stationId: tally.stationId, kind: "post_views", uniqueKey, value: tally.postId, status: tally.kind, data: { day: tally.day, count: tally.count } });
      return;
    } catch (error) {
      if (!isConflictError(error)) throw error;
    }
  }
}

/** One at a time, so two writes can never add to the same row at once and lose a count. */
export function flushViews(db: DatabaseAdapter): Promise<void> {
  state.flushing = state.flushing.then(async () => {
    const tallies = [...pending.values()];
    pending.clear();
    for (const tally of tallies) await write(db, tally);
  });
  return state.flushing;
}

/** Reads per post since a number of days ago, newest rows first so the scan stops early. */
export async function viewsByPost(db: DatabaseAdapter, stationId: string, days: number, now = new Date()): Promise<Map<string, { kind: ViewedKind; views: number }>> {
  await flushViews(db);
  const firstDay = new Date(now.getTime() - (days - 1) * DAY_MS).toISOString().slice(0, 10);
  const totals = new Map<string, { kind: ViewedKind; views: number }>();
  for (let page = 1; ; page += 1) {
    const { items, totalPages } = await db.records.list({ stationId, kind: "post_views" }, { page, perPage: 100 });
    let older = false;
    for (const row of items) {
      const day = String(row.data.day ?? "");
      if (day < firstDay) {
        older = true;
        continue;
      }
      const entry = totals.get(row.value ?? "") ?? { kind: row.status as ViewedKind, views: 0 };
      entry.views += Number(row.data.count ?? 0);
      totals.set(row.value ?? "", entry);
    }
    // Rows are made on a post's first read each day, so once they are all older the rest are too.
    if (page >= totalPages || (older && items.every((row) => String(row.data.day ?? "") < firstDay))) return totals;
  }
}

export interface MostRead {
  kind: ViewedKind;
  id: string;
  title: string;
  slug: string;
  views: number;
}

/** Only what is still published and live, so a story taken down drops off the list. */
export async function mostRead(db: DatabaseAdapter, stationId: string, { days, limit }: { days: number; limit: number }, now = new Date()): Promise<MostRead[]> {
  const totals = [...(await viewsByPost(db, stationId, days, now)).entries()].toSorted((a, b) => b[1].views - a[1].views);
  const results: MostRead[] = [];
  for (const [id, { kind, views }] of totals) {
    if (results.length >= limit) break;
    if (kind !== "news" && kind !== "articles") continue;
    const post = await db[kind].findById(id);
    const live = post?.stationId === stationId && post.status === "published" && (!post.publishedAt || post.publishedAt <= now);
    if (live) results.push({ kind, id, title: post.title, slug: post.slug, views });
  }
  return results;
}

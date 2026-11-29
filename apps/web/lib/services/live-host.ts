import type { DatabaseAdapter, Presenter } from "@auvyra/database";
import { z } from "zod";
import { getDb } from "../db";
import { createTtlCache } from "../ttl-cache";

/**
 * Who is live, so the website can show their name and picture instead of the DJ account's bare name.
 * AzuraCast only says which DJ account is broadcasting, so it is matched to a presenter, in order:
 *
 * 1. A DJ name the station linked on the presenter's page, for accounts made in AzuraCast itself.
 * 2. The Auvyra Live account made for a login, and the presenter that login is linked to.
 * 3. A presenter with exactly the same name.
 *
 * With no match, AzuraCast's own artwork for the DJ account is used, if it has any.
 */

/** Where live.ts keeps the DJ accounts it made, by Auvyra login. */
export const STREAMERS_KEY = "live.streamers";
/** DJ names linked to presenters, by presenter ID. */
const DJ_NAMES_KEY = "live.djNames";
export const MOST_DJ_NAMES = 5;

export interface LiveHost {
  name: string;
  imageUrl: string | null;
  /** The presenter's page, under /presenters, when they have a public one. */
  slug: string | null;
}

const djNamesSchema = z.record(z.string(), z.array(z.string()));
const streamersSchema = z.record(z.string(), z.object({ name: z.string(), username: z.string() }).loose());

/** Names compare without case, spacing or accents, as people type them differently in each place. */
export const sameName = (name: string) =>
  name
    .normalize("NFKD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();

export async function loadDjNames(db: DatabaseAdapter, stationId: string): Promise<Record<string, string[]>> {
  const parsed = djNamesSchema.safeParse((await db.settings.get(stationId, DJ_NAMES_KEY))?.value ?? {});
  return parsed.success ? parsed.data : {};
}

/** Which presenter, other than this one, already has one of these DJ names. */
export async function djNameTakenBy(db: DatabaseAdapter, stationId: string, presenterId: string | null, names: string[]): Promise<{ name: string; presenterId: string } | null> {
  const wanted = new Set(names.map(sameName));
  for (const [otherId, theirs] of Object.entries(await loadDjNames(db, stationId))) {
    if (otherId === presenterId) continue;
    const clash = theirs.find((name) => wanted.has(sameName(name)));
    if (clash) return { name: clash, presenterId: otherId };
  }
  return null;
}

export async function saveDjNames(db: DatabaseAdapter, stationId: string, presenterId: string, names: string[]): Promise<void> {
  const all = await loadDjNames(db, stationId);
  if (names.length > 0) all[presenterId] = names;
  else delete all[presenterId];
  await db.settings.set(stationId, DJ_NAMES_KEY, all);
  clearLiveHosts();
}

export interface LiveHostSources {
  presenters: Pick<Presenter, "id" | "name" | "slug" | "photoUrl" | "status" | "userId">[];
  djNames: Record<string, string[]>;
  /** The DJ accounts Auvyra Live made, by login. */
  accounts: { userId: string; name: string; username: string }[];
}

/** The matching, kept apart from the database so it can be tested on its own. */
export function matchLiveHost(streamerName: string, art: string | null, sources: LiveHostSources): LiveHost | null {
  const wanted = sameName(streamerName);
  // Inactive presenters have no public page, and may have left: their picture isn't used.
  const presenters = sources.presenters.filter((presenter) => presenter.status !== "inactive");
  const byId = (id: string | null | undefined) => presenters.find((presenter) => presenter.id === id);
  const account = wanted ? sources.accounts.find((entry) => sameName(entry.name) === wanted || sameName(entry.username) === wanted) : undefined;

  const presenter = wanted
    ? (byId(Object.entries(sources.djNames).find(([, names]) => names.some((name) => sameName(name) === wanted))?.[0]) ??
      (account ? presenters.find((entry) => entry.userId === account.userId) : undefined) ??
      presenters.find((entry) => sameName(entry.name) === wanted))
    : undefined;

  if (presenter) return { name: presenter.name, imageUrl: presenter.photoUrl ?? art, slug: presenter.slug };
  return art ? { name: streamerName, imageUrl: art, slug: null } : null;
}

// Asked for on every now-playing request, so kept briefly. On globalThis, so a presenter saved from
// a server action clears it for the route handlers too: each has its own copy of this module.
const shared = globalThis as typeof globalThis & { __auvyraLiveHosts?: ReturnType<typeof createTtlCache<LiveHost | null>> };
const hosts = (shared.__auvyraLiveHosts ??= createTtlCache<LiveHost | null>(30_000));

export function clearLiveHosts(): void {
  hosts.clear();
}

export function findLiveHost(stationId: string, streamerName: string, art: string | null): Promise<LiveHost | null> {
  return hosts.get(`${stationId}\u0000${streamerName}\u0000${art ?? ""}`, async () => {
    const db = await getDb();
    const [{ items: presenters }, djNames, saved] = await Promise.all([
      db.presenters.list({ stationId }, { perPage: 100 }),
      loadDjNames(db, stationId),
      db.settings.get(stationId, STREAMERS_KEY),
    ]);
    const streamers = streamersSchema.safeParse(saved?.value ?? {});
    const accounts = streamers.success ? Object.entries(streamers.data).map(([userId, entry]) => ({ userId, name: entry.name, username: entry.username })) : [];
    return matchLiveHost(streamerName, art, { presenters, djNames, accounts });
  });
}

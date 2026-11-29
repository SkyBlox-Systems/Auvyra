import { expandShows, idSchema, presenterStatusSchema, socialLinkSchema, webUrlSchema, type DatabaseAdapter, type User } from "@auvyra/database";
import { z } from "zod";
import { summarizeListeners } from "../analytics";
import { can } from "../auth/permissions";
import { fieldErrors, uniqueSlug, type FormResult } from "../forms";
import { toSlug } from "../slug";
import { clearLiveHosts, djNameTakenBy, MOST_DJ_NAMES, saveDjNames } from "./live-host";
import { storeImage } from "./media";

export const presenterInputSchema = z.object({
  name: z.string().trim().min(1, "Enter a name").max(120),
  photoUrl: z.union([z.literal(""), webUrlSchema]).transform((value) => value || null),
  bio: z.string().trim().max(10_000),
  socialLinks: z.array(socialLinkSchema).max(12),
  status: presenterStatusSchema,
  /** The login that presents as this person, which opens their presenter dashboard. */
  userId: z.union([z.literal(""), idSchema]).default("").transform((value) => value || null),
  /**
   * The DJ account names this person goes live as in AzuraCast, separated by commas, so the website
   * shows their name and picture while they're live. Kept apart from the presenter: see live-host.ts.
   */
  djNames: z
    .string()
    .max(400)
    .default("")
    .transform((value) => [...new Set(value.split(",").map((name) => name.trim()).filter(Boolean))])
    .refine((names) => names.length <= MOST_DJ_NAMES, `${MOST_DJ_NAMES} DJ names at most`)
    .refine((names) => names.every((name) => name.length <= 60), "Each DJ name can be 60 characters at most"),
});

export type PresenterInput = z.input<typeof presenterInputSchema>;

interface Context {
  db: DatabaseAdapter;
  user: User;
  stationId: string;
}

export async function findLinkedPresenter(db: DatabaseAdapter, stationId: string, userId: string) {
  const { items } = await db.presenters.list({ stationId }, { perPage: 100 });
  return items.find((presenter) => presenter.userId === userId) ?? null;
}

const profileInputSchema = presenterInputSchema.pick({ photoUrl: true, bio: true, socialLinks: true });

/** Presenters look after their own page. Their name and status stay with the station. */
export async function saveOwnProfile({ db, user, stationId }: Context, input: unknown): Promise<FormResult> {
  if (!can(user.role, "onair.view")) return { ok: false, message: "You do not have permission to do that." };
  const presenter = await findLinkedPresenter(db, stationId, user.id);
  if (!presenter) return { ok: false, message: "Your account is not linked to a presenter profile." };
  const parsed = profileInputSchema.safeParse(input);
  if (!parsed.success) return fieldErrors(parsed.error);
  await db.presenters.update(presenter.id, parsed.data);
  clearLiveHosts();
  await db.activityLogs.record({ stationId, actorId: user.id, action: "presenter.saved", entityType: "presenter", entityId: presenter.id, summary: `${user.name} updated their presenter profile` });
  return { ok: true };
}

/**
 * A picture for a presenter's profile, also shown while they're live. Presenters can't upload files
 * in general, so this lets them add one for their own profile only; managers can for anyone.
 */
export async function uploadPresenterPhoto(context: Context, whose: "mine" | "any", file: { name: string; bytes: Uint8Array }): Promise<FormResult> {
  const { db, user, stationId } = context;
  if (whose === "any") {
    if (!can(user.role, "presenters.manage")) return { ok: false, message: "You do not have permission to manage presenters." };
  } else {
    if (!can(user.role, "onair.view")) return { ok: false, message: "You do not have permission to do that." };
    if (!(await findLinkedPresenter(db, stationId, user.id))) return { ok: false, message: "Your account is not linked to a presenter profile." };
  }
  return storeImage(context, file);
}

const DAY_MS = 24 * 60 * 60 * 1000;
const LOOK_AHEAD_DAYS = 14;
const LOOK_BACK_DAYS = 28;
const UPCOMING_SHOWN = 8;

/** Only this presenter's shows, and listener readings taken while they were on air. */
export async function loadPresenterDashboard(db: DatabaseAdapter, stationId: string, presenterId: string, now = new Date()) {
  const shows = (await db.shows.listActive(stationId)).filter((show) => show.presenterIds.includes(presenterId));
  const occurrences = expandShows(shows, new Date(now.getTime() - LOOK_BACK_DAYS * DAY_MS), new Date(now.getTime() + LOOK_AHEAD_DAYS * DAY_MS));
  const current = occurrences.find((show) => show.startsAt <= now && show.endsAt > now) ?? null;
  const upcoming = occurrences.filter((show) => show.startsAt > now);
  const last = occurrences.filter((show) => show.endsAt <= now).at(-1) ?? null;
  const samples = last ? await db.listenerSamples.list({ stationId, from: last.startsAt, to: last.endsAt }) : [];
  return {
    current,
    next: upcoming[0] ?? null,
    upcoming: upcoming.slice(0, UPCOMING_SHOWN),
    last,
    lastAudience: samples.length > 0 ? summarizeListeners(samples) : null,
    pendingShoutouts: await db.records.count({ stationId, kind: "shoutout", status: "pending" }),
  };
}

export async function savePresenter({ db, user, stationId }: Context, id: string | null, input: unknown): Promise<FormResult> {
  if (!can(user.role, "presenters.manage")) return { ok: false, message: "You do not have permission to manage presenters." };
  const parsed = presenterInputSchema.safeParse(input);
  if (!parsed.success) return fieldErrors(parsed.error);
  const { djNames, ...data } = parsed.data;

  if (data.userId) {
    const other = await findLinkedPresenter(db, stationId, data.userId);
    if (other && other.id !== id) return { ok: false, fields: { userId: `Already linked to ${other.name}` } };
    if (!(await db.users.findById(data.userId))) return { ok: false, fields: { userId: "That account no longer exists" } };
  }
  // One DJ account can only show one person's picture.
  const clash = await djNameTakenBy(db, stationId, id, djNames);
  const clashWith = clash && (await db.presenters.findById(clash.presenterId));
  if (clash && clashWith) return { ok: false, fields: { djNames: `${clash.name} is already linked to ${clashWith.name}` } };

  if (id) {
    const existing = await db.presenters.findById(id);
    if (!existing || existing.stationId !== stationId) return { ok: false, message: "That presenter no longer exists." };
    await db.presenters.update(id, data);
  } else {
    const slug = await uniqueSlug(toSlug(data.name, "presenter"), async (candidate) =>
      Boolean(await db.presenters.findBySlug(stationId, candidate)),
    );
    id = (await db.presenters.create({ ...data, stationId, slug })).id;
  }
  await saveDjNames(db, stationId, id, djNames);

  await db.activityLogs.record({
    stationId,
    actorId: user.id,
    action: "presenter.saved",
    entityType: "presenter",
    entityId: id,
    summary: `${user.name} saved presenter ${parsed.data.name}`,
  });
  return { ok: true, id };
}

export async function deletePresenter({ db, user, stationId }: Context, id: string): Promise<FormResult> {
  if (!can(user.role, "presenters.manage")) return { ok: false, message: "You do not have permission to manage presenters." };
  const existing = await db.presenters.findById(id);
  if (!existing || existing.stationId !== stationId) return { ok: false, message: "That presenter no longer exists." };

  // Neither engine enforces this with a foreign key, so it is checked here.
  const { items, total } = await db.shows.list({ stationId, presenterId: id }, { perPage: 3 });
  if (total > 0) {
    const names = items.map((show) => show.name).join(", ");
    return { ok: false, message: `Remove ${existing.name} from their shows first: ${names}${total > items.length ? " and others" : ""}.` };
  }

  await db.presenters.delete(id);
  await saveDjNames(db, stationId, id, []);
  await db.activityLogs.record({
    stationId,
    actorId: user.id,
    action: "presenter.deleted",
    entityType: "presenter",
    entityId: id,
    summary: `${user.name} deleted presenter ${existing.name}`,
  });
  return { ok: true };
}

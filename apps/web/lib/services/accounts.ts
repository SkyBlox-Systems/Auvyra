import { randomBytes } from "node:crypto";
import { emailSchema, isConflictError, type DatabaseAdapter, type Station, type StationRecord, type User } from "@auvyra/database";
import { z } from "zod";
import { burnPasswordCheck, hashPassword, passwordSchema, verifyPassword } from "../auth/password";
import { can } from "../auth/permissions";
import { hashToken } from "../auth/session-store";
import { fieldErrors, type FormResult } from "../forms";
import { isEmailReady, queueEmail, renderEmail, siteLink, mayRepeatEmail } from "./email";
import { notify } from "./notifications";

const DAY_MS = 24 * 60 * 60 * 1000;
export const SESSION_MS = 30 * DAY_MS;
const VERIFY_MS = 7 * DAY_MS;
const RESET_MS = 60 * 60 * 1000;
const MOST_SESSIONS_CLEARED = 100;
const SWEEP_PAGE = 100;

const dataSchema = z.object({
  name: z.string(),
  email: z.string(),
  passwordHash: z.string(),
  verifiedAt: z.string().nullable(),
});

const expirySchema = z.object({ expiresAt: z.string() });

export interface Listener {
  id: string;
  name: string;
  email: string;
  verified: boolean;
  status: string;
  createdAt: Date;
}

function toListener(record: StationRecord): Listener | null {
  const parsed = dataSchema.safeParse(record.data);
  return parsed.success && record.kind === "listener" ? { id: record.id, name: parsed.data.name, email: parsed.data.email, verified: parsed.data.verifiedAt !== null, status: record.status, createdAt: record.createdAt } : null;
}

const nameSchema = z.string().trim().min(1, "Enter your name").max(60);
/** A field hidden from people. Bots that fill in every input give themselves away. */
const honeypot = z.string().max(200).default("");

const signUpSchema = z.object({ name: nameSchema, email: emailSchema, password: passwordSchema, website: honeypot });

async function issueToken(db: DatabaseAdapter, stationId: string, listenerId: string, purpose: "verify" | "reset", lifetime: number): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  await db.records.create({
    stationId,
    kind: "listener_token",
    parentId: listenerId,
    uniqueKey: hashToken(token),
    value: purpose,
    status: "active",
    data: { expiresAt: new Date(Date.now() + lifetime).toISOString() },
  });
  return token;
}

/** Tokens work once, and only the digest is stored, as with session tokens. */
async function redeemToken(db: DatabaseAdapter, stationId: string, token: string, purpose: "verify" | "reset"): Promise<string | null> {
  const record = await db.records.findByUniqueKey(stationId, "listener_token", hashToken(token));
  if (!record || record.value !== purpose) return null;
  await db.records.delete(record.id);
  return isExpired(record) ? null : record.parentId;
}

const brandOf = (station: Station) => ({ name: station.name, primaryColor: station.branding.primaryColor });

async function queueVerification(db: DatabaseAdapter, station: Station, listener: Pick<Listener, "id" | "email">) {
  const token = await issueToken(db, station.id, listener.id, "verify", VERIFY_MS);
  const message = renderEmail(brandOf(station), {
    subject: `Confirm your ${station.name} account`,
    heading: "Confirm your email",
    paragraphs: [
      `Someone created a ${station.name} account with this email address. If it was you, confirm it to finish setting up your account.`,
      "If it wasn't you, don't confirm it: ignore this email, and the account is deleted in a week.",
    ],
    action: { label: "It was me: confirm my email", url: siteLink(`/account/verify?token=${token}`) },
  });
  await queueEmail(db, station.id, listener.email, message);
}

export async function registerListener(db: DatabaseAdapter, station: Station, input: unknown): Promise<FormResult & { listener?: Listener }> {
  const parsed = signUpSchema.safeParse(input);
  if (!parsed.success) return fieldErrors(parsed.error);
  const { name, email, password, website } = parsed.data;
  if (website) return { ok: true };
  const verifying = await isEmailReady(db, station.id);
  const data = { name, email, passwordHash: await hashPassword(password), verifiedAt: null };

  let record: StationRecord;
  try {
    record = await db.records.create({ stationId: station.id, kind: "listener", uniqueKey: email, status: "active", data });
  } catch (error) {
    if (!isConflictError(error)) throw error;
    if (!verifying) return { ok: false, fields: { email: "An account already uses this address." }, message: "Check the highlighted fields." };
    // The reply stays the same, so this form cannot reveal who has an account. The owner hears about it
    // instead, once an hour at most.
    if (!mayRepeatEmail(`signup:${station.id}`, email)) return { ok: true, message: "Check your inbox to confirm your email." };
    await queueEmail(db, station.id, email, renderEmail(brandOf(station), {
      subject: `Your ${station.name} account`,
      heading: "You already have an account",
      paragraphs: ["Someone tried to create an account with this address. If that was you, sign in, or reset your password if you have forgotten it. If not, you can ignore this email."],
      action: { label: "Sign in", url: siteLink("/account/sign-in") },
    }));
    return { ok: true, message: "Check your inbox to confirm your email." };
  }
  await notify(db, station.id, "listener", `${name} created an account`, "/dashboard/listeners");
  const listener = toListener(record)!;
  if (verifying) {
    await queueVerification(db, station, listener);
    return { ok: true, message: "Check your inbox to confirm your email." };
  }
  return { ok: true, listener };
}

export type SignInResult = { ok: true; listener: Listener } | { ok: false; message: string; unverified?: boolean };

const WRONG = "That email or password is not right.";

export async function authenticateListener(db: DatabaseAdapter, stationId: string, email: unknown, password: unknown): Promise<SignInResult> {
  const address = emailSchema.safeParse(email);
  const secret = typeof password === "string" ? password : "";
  const record = address.success ? await db.records.findByUniqueKey(stationId, "listener", address.data) : null;
  const stored = record ? dataSchema.safeParse(record.data) : null;
  if (!record || !stored?.success) {
    await burnPasswordCheck(secret);
    return { ok: false, message: WRONG };
  }
  // An account moved from another station has no password until its listener sets one.
  if (!stored.data.passwordHash) {
    await burnPasswordCheck(secret);
    return { ok: false, message: "This account was moved from another server, so it needs a new password. Use Forgot your password? to set one." };
  }
  if (!(await verifyPassword(stored.data.passwordHash, secret))) return { ok: false, message: WRONG };
  if (record.status !== "active") return { ok: false, message: "This account has been closed. Contact the station if you think that is a mistake." };
  // With no mail server left, nobody could ever confirm, so the account just works.
  if (!stored.data.verifiedAt && (await isEmailReady(db, stationId))) return { ok: false, message: "Confirm your email first. We have sent you a new link.", unverified: true };
  return { ok: true, listener: toListener(record)! };
}

export async function resendVerification(db: DatabaseAdapter, station: Station, email: unknown): Promise<void> {
  const address = emailSchema.safeParse(email);
  const record = address.success ? await db.records.findByUniqueKey(station.id, "listener", address.data) : null;
  const listener = record ? toListener(record) : null;
  if (listener && !listener.verified) await queueVerification(db, station, listener);
}

export async function verifyListenerEmail(db: DatabaseAdapter, stationId: string, token: string): Promise<FormResult> {
  const id = await redeemToken(db, stationId, token, "verify");
  const record = id ? await db.records.findById(id) : null;
  if (!record) return { ok: false, message: "That link has expired. Sign in to get a new one." };
  await db.records.update(record.id, { data: { ...record.data, verifiedAt: new Date().toISOString() } });
  return { ok: true, message: "Your email is confirmed. You can sign in now." };
}

export async function startListenerSession(db: DatabaseAdapter, stationId: string, listenerId: string): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  await db.records.create({ stationId, kind: "listener_session", parentId: listenerId, uniqueKey: hashToken(token), status: "active", data: { expiresAt: new Date(Date.now() + SESSION_MS).toISOString() } });
  return token;
}

export async function findListenerBySession(db: DatabaseAdapter, stationId: string, token: string): Promise<Listener | null> {
  const session = await db.records.findByUniqueKey(stationId, "listener_session", hashToken(token));
  if (!session?.parentId) return null;
  if (isExpired(session)) {
    await db.records.delete(session.id);
    return null;
  }
  const record = await db.records.findById(session.parentId);
  const listener = record ? toListener(record) : null;
  return listener?.status === "active" ? listener : null;
}

export async function endListenerSession(db: DatabaseAdapter, stationId: string, token: string): Promise<void> {
  const session = await db.records.findByUniqueKey(stationId, "listener_session", hashToken(token));
  if (session) await db.records.delete(session.id);
}

async function endEverySession(db: DatabaseAdapter, stationId: string, listenerId: string) {
  const { items } = await db.records.list({ stationId, kind: "listener_session", parentId: listenerId }, { perPage: MOST_SESSIONS_CLEARED });
  await Promise.all(items.map((item) => db.records.delete(item.id)));
}

/** Reset links still waiting would otherwise go on working after the password has changed. */
async function cancelResetLinks(db: DatabaseAdapter, stationId: string, listenerId: string) {
  const { items } = await db.records.list({ stationId, kind: "listener_token", parentId: listenerId, value: "reset" }, { perPage: MOST_SESSIONS_CLEARED });
  await Promise.all(items.map((item) => db.records.delete(item.id)));
}

/** How long an account nobody confirmed is kept, while a mail server could have sent the link. */
const UNCONFIRMED_MS = 7 * 24 * 60 * 60 * 1000;

const isExpired = (record: StationRecord) => {
  const expiry = expirySchema.safeParse(record.data);
  return !expiry.success || new Date(expiry.data.expiresAt).getTime() <= Date.now();
};

/**
 * Old sign-ins and unused links would otherwise stay in the database for good. Accounts nobody
 * confirmed within a week go too, while the station sends email: someone may have signed up with an
 * address that isn't theirs.
 */
export async function sweepExpiredListenerRecords(db: DatabaseAdapter, stationId: string): Promise<void> {
  if (await isEmailReady(db, stationId)) {
    const cutoff = Date.now() - UNCONFIRMED_MS;
    for (let page = 1; page <= 20; page += 1) {
      const { items, totalPages } = await db.records.list({ stationId, kind: "listener" }, { page, perPage: SWEEP_PAGE });
      const stale = items.filter((item) => item.data.verifiedAt === null && item.createdAt.getTime() < cutoff);
      for (const item of stale) {
        await db.records.deleteByParent(stationId, item.id);
        await db.records.delete(item.id);
      }
      if (page >= totalPages) break;
    }
  }
  for (const kind of ["listener_session", "listener_token"] as const) {
    const filter = { stationId, kind };
    const { totalPages } = await db.records.list(filter, { perPage: SWEEP_PAGE });
    // Newest first, so the oldest are on the last page. Anything missed goes on the next sweep.
    for (let page = totalPages; page >= 1; page -= 1) {
      const { items } = await db.records.list(filter, { page, perPage: SWEEP_PAGE });
      const expired = items.filter(isExpired);
      await Promise.all(expired.map((item) => db.records.delete(item.id)));
      if (expired.length < items.length) break;
    }
  }
}

/** The reply never changes, so this form cannot reveal who has an account. */
export async function requestPasswordReset(db: DatabaseAdapter, station: Station, email: unknown): Promise<FormResult> {
  const address = emailSchema.safeParse(email);
  const reply: FormResult = { ok: true, message: "If that address has an account, a reset link is on its way." };
  if (!address.success) return reply;
  const record = await db.records.findByUniqueKey(station.id, "listener", address.data);
  if (!record || !toListener(record)) return reply;
  const token = await issueToken(db, station.id, record.id, "reset", RESET_MS);
  const message = renderEmail(brandOf(station), {
    subject: `Reset your ${station.name} password`,
    heading: "Reset your password",
    paragraphs: ["Use this link within an hour to choose a new password. If you did not ask for this, you can ignore this email."],
    action: { label: "Choose a new password", url: siteLink(`/account/reset?token=${token}`) },
  });
  await queueEmail(db, station.id, address.data, message);
  return reply;
}

export async function resetListenerPassword(db: DatabaseAdapter, stationId: string, token: string, password: unknown): Promise<FormResult> {
  const parsed = passwordSchema.safeParse(password);
  if (!parsed.success) return { ok: false, fields: { password: parsed.error.issues[0]?.message ?? "Choose a different password" } };
  const id = await redeemToken(db, stationId, token, "reset");
  const record = id ? await db.records.findById(id) : null;
  if (!record) return { ok: false, message: "That link has expired. Ask for a new one." };
  // Getting the link proves the address, so this also finishes any confirmation still waiting.
  await db.records.update(record.id, { data: { ...record.data, passwordHash: await hashPassword(parsed.data), verifiedAt: record.data.verifiedAt ?? new Date().toISOString() } });
  await endEverySession(db, stationId, record.id);
  await cancelResetLinks(db, stationId, record.id);
  return { ok: true, message: "Password changed. You can sign in now." };
}

export async function updateListenerName(db: DatabaseAdapter, listener: Listener, name: unknown): Promise<FormResult> {
  const parsed = nameSchema.safeParse(name);
  if (!parsed.success) return { ok: false, fields: { name: parsed.error.issues[0]?.message ?? "Enter your name" } };
  const record = await db.records.findById(listener.id);
  if (!record) return { ok: false, message: "That account no longer exists." };
  await db.records.update(record.id, { data: { ...record.data, name: parsed.data } });
  return { ok: true, message: "Saved." };
}

export async function changeListenerPassword(db: DatabaseAdapter, listener: Listener, input: { current?: unknown; next?: unknown }): Promise<FormResult> {
  const record = await db.records.findById(listener.id);
  const stored = record ? dataSchema.safeParse(record.data) : null;
  if (!record || !stored?.success) return { ok: false, message: "That account no longer exists." };
  if (!(await verifyPassword(stored.data.passwordHash, typeof input.current === "string" ? input.current : ""))) return { ok: false, fields: { current: "That password is not right." } };
  const next = passwordSchema.safeParse(input.next);
  if (!next.success) return { ok: false, fields: { next: next.error.issues[0]?.message ?? "Choose a different password" } };
  await db.records.update(record.id, { data: { ...record.data, passwordHash: await hashPassword(next.data) } });
  // A session someone else took, or a reset link they asked for, stops working. This device signs in again.
  await endEverySession(db, record.stationId, record.id);
  await cancelResetLinks(db, record.stationId, record.id);
  return { ok: true, message: "Password changed." };
}

/** Removes the account and everything that hangs off it. Likes and votes were always anonymous. */
export async function deleteListener(db: DatabaseAdapter, stationId: string, listenerId: string): Promise<void> {
  await db.records.deleteByParent(stationId, listenerId);
  await db.records.delete(listenerId);
}

export type FavoriteType = "show" | "presenter" | "track";

const favoriteSchema = z.object({ title: z.string(), note: z.string().default(""), href: z.string().default(""), art: z.string().nullable().default(null), remind: z.boolean().default(false) });

export type Favorite = z.infer<typeof favoriteSchema> & { type: FavoriteType; targetId: string };

const favoriteKey = (listenerId: string, type: FavoriteType, targetId: string) => `${listenerId}:${type}:${targetId}`;

export async function isFavorite(db: DatabaseAdapter, stationId: string, listenerId: string, type: FavoriteType, targetId: string): Promise<boolean> {
  return (await db.records.findByUniqueKey(stationId, "favorite", favoriteKey(listenerId, type, targetId))) !== null;
}

export async function saveFavorite(db: DatabaseAdapter, stationId: string, listenerId: string, type: FavoriteType, targetId: string, details: z.input<typeof favoriteSchema>): Promise<void> {
  try {
    await db.records.create({ stationId, kind: "favorite", parentId: listenerId, uniqueKey: favoriteKey(listenerId, type, targetId), value: type, status: "saved", data: { ...favoriteSchema.parse(details), targetId } });
  } catch (error) {
    if (!isConflictError(error)) throw error;
  }
}

export async function removeFavorite(db: DatabaseAdapter, stationId: string, listenerId: string, type: FavoriteType, targetId: string): Promise<void> {
  const existing = await db.records.findByUniqueKey(stationId, "favorite", favoriteKey(listenerId, type, targetId));
  if (existing) await db.records.delete(existing.id);
}

/** Saving the show if needed, because a reminder for something not saved would be hard to find again. */
export async function setShowReminder(db: DatabaseAdapter, stationId: string, listenerId: string, showId: string, details: z.input<typeof favoriteSchema>, remind: boolean): Promise<void> {
  const key = favoriteKey(listenerId, "show", showId);
  const existing = await db.records.findByUniqueKey(stationId, "favorite", key);
  if (existing) await db.records.update(existing.id, { data: { ...existing.data, remind } });
  else await saveFavorite(db, stationId, listenerId, "show", showId, { ...details, remind });
}

export async function isReminding(db: DatabaseAdapter, stationId: string, listenerId: string, showId: string): Promise<boolean> {
  const existing = await db.records.findByUniqueKey(stationId, "favorite", favoriteKey(listenerId, "show", showId));
  return existing?.data.remind === true;
}

export async function listFavorites(db: DatabaseAdapter, stationId: string, listenerId: string): Promise<Favorite[]> {
  const { items } = await db.records.list({ stationId, kind: "favorite", parentId: listenerId }, { perPage: 100 });
  return items.flatMap((record) => {
    const parsed = favoriteSchema.safeParse(record.data);
    return parsed.success && record.value ? [{ ...parsed.data, type: record.value as FavoriteType, targetId: String(record.data.targetId ?? "") }] : [];
  });
}

/** Everything held about one person, for them to download. */
export async function exportListenerData(db: DatabaseAdapter, stationId: string, listener: Listener) {
  return {
    exportedAt: new Date().toISOString(),
    account: { name: listener.name, email: listener.email, verified: listener.verified, createdAt: listener.createdAt.toISOString() },
    favorites: await listFavorites(db, stationId, listener.id),
  };
}

const DENIED: FormResult = { ok: false, message: "You do not have permission to manage listener accounts." };

interface StaffContext {
  db: DatabaseAdapter;
  user: User;
  stationId: string;
}

async function findManaged({ db, stationId }: StaffContext, id: string) {
  const record = await db.records.findById(id);
  return record?.stationId === stationId && record.kind === "listener" ? record : null;
}

export { toListener as listenerFromRecord };

export async function setListenerStatus(context: StaffContext, id: string, status: "active" | "disabled"): Promise<FormResult> {
  if (!can(context.user.role, "community.manage")) return DENIED;
  if (!(await findManaged(context, id))) return { ok: false, message: "That account no longer exists." };
  await context.db.records.update(id, { status });
  if (status === "disabled") await endEverySession(context.db, context.stationId, id);
  return { ok: true };
}

export async function removeListener(context: StaffContext, id: string): Promise<FormResult> {
  if (!can(context.user.role, "community.manage")) return DENIED;
  if (!(await findManaged(context, id))) return { ok: false, message: "That account no longer exists." };
  await deleteListener(context.db, context.stationId, id);
  return { ok: true };
}

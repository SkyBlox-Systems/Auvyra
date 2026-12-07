"use server";

import { demoLock } from "@/lib/demo/mode";
import { revalidatePath } from "next/cache";
import { getDb } from "@/lib/db";
import type { FormResult } from "@/lib/forms";
import { clearAccountCookie, getCurrentListener, readAccountCookie, setAccountCookie } from "@/lib/listener-session";
import { clientAddress, createRateLimiter, createSlowdown, isSharedAddress, passwordChecks, pause } from "@/lib/rate-limit";
import {
  authenticateListener,
  changeListenerPassword,
  deleteListener,
  endListenerSession,
  isFavorite,
  registerListener,
  removeFavorite,
  requestPasswordReset,
  resendVerification,
  resetListenerPassword,
  saveFavorite,
  setShowReminder,
  isReminding,
  startListenerSession,
  updateListenerName,
  verifyListenerEmail,
  type FavoriteType,
} from "@/lib/services/accounts";
import { isEmailReady } from "@/lib/services/email";

import { loadSiteConfig } from "@/lib/site-config";
import { translated } from "@/lib/i18n/server";

const WINDOW_MS = 15 * 60 * 1000;
const perVisitor = createRateLimiter({ limit: 10, windowMs: WINDOW_MS });
// Without a trusted proxy every visitor shares one address. Only what sends email has a limit on that
// (looser, and across everyone), because a flood of sign-ups would otherwise be a flood of email.
// Signing in, and links with a token, have no shared limit, so nobody can lock every listener out.
const mailShared = createRateLimiter({ limit: 150, windowMs: WINDOW_MS });
// Guesses at one account, or by one signed-in listener, are slowed down rather than refused.
const perAccount = createSlowdown({ after: 5, maxDelayMs: 8000, windowMs: WINDOW_MS });
const perListener = createRateLimiter({ limit: 10, windowMs: WINDOW_MS });

const BUSY: FormResult = { ok: false, message: "That is a lot of attempts. Please try again later." };
const CLOSED: FormResult = { ok: false, message: "Accounts are not available right now." };

/** "mail" for what sends email, "any" for the rest. */
async function underLimit(kind: "mail" | "any" = "any"): Promise<boolean> {
  const address = await clientAddress();
  if (!isSharedAddress(address)) return perVisitor.consume(address).allowed;
  return kind === "mail" ? mailShared.consume("everyone").allowed : true;
}

/** A password check, slowed down for an account that's being guessed at, and queued with every other. */
async function checkListenerPassword<T>(email: unknown, check: () => Promise<T>): Promise<T | null> {
  const key = String(email ?? "").trim().toLowerCase().slice(0, 254);
  await pause(perAccount.delayFor(key));
  return passwordChecks()(check);
}

async function currentSite() {
  const db = await getDb();
  const { items } = await db.stations.list({ perPage: 1 });
  const station = items[0];
  if (!station) return null;
  const config = await loadSiteConfig(db, station.id);
  return config.features.accounts ? { db, station } : null;
}

async function signUpActionUntranslated(input: unknown): Promise<FormResult> {
  const locked = await demoLock();
  if (locked) return locked;
  if (!(await underLimit("mail"))) return BUSY;
  const site = await currentSite();
  if (!site) return CLOSED;
  const { listener, ...result } = await registerListener(site.db, site.station, input);
  if (listener) await setAccountCookie(await startListenerSession(site.db, site.station.id, listener.id));
  return result as FormResult;
}

async function signInActionUntranslated(input: { email?: unknown; password?: unknown }): Promise<FormResult> {
  if (!(await underLimit())) return BUSY;
  const site = await currentSite();
  if (!site) return CLOSED;
  const result = await checkListenerPassword(input.email, () => authenticateListener(site.db, site.station.id, input.email, input.password));
  if (!result) return BUSY;
  const key = String(input.email ?? "").trim().toLowerCase();
  if (result.ok) perAccount.succeeded(key);
  else perAccount.failed(key);
  if (!result.ok) {
    if (result.unverified) await resendVerification(site.db, site.station, input.email);
    return { ok: false, message: result.message };
  }
  await setAccountCookie(await startListenerSession(site.db, site.station.id, result.listener.id));
  return { ok: true };
}

export async function signOutListenerAction(): Promise<void> {
  const token = await readAccountCookie();
  const db = await getDb();
  const { items } = await db.stations.list({ perPage: 1 });
  if (token && items[0]) await endListenerSession(db, items[0].id, token);
  await clearAccountCookie();
}

async function forgotPasswordActionUntranslated(email: unknown): Promise<FormResult> {
  const locked = await demoLock();
  if (locked) return locked;
  if (!(await underLimit("mail"))) return BUSY;
  const site = await currentSite();
  if (!site) return CLOSED;
  if (!(await isEmailReady(site.db, site.station.id))) return { ok: false, message: "This station cannot send email yet, so ask the team to help." };
  return requestPasswordReset(site.db, site.station, email);
}

async function resetPasswordActionUntranslated(token: string, password: unknown): Promise<FormResult> {
  if (!(await underLimit())) return BUSY;
  const site = await currentSite();
  return site ? resetListenerPassword(site.db, site.station.id, String(token), password) : CLOSED;
}

async function verifyEmailActionUntranslated(token: string): Promise<FormResult> {
  if (!(await underLimit())) return BUSY;
  const site = await currentSite();
  return site ? verifyListenerEmail(site.db, site.station.id, String(token)) : CLOSED;
}

async function updateNameActionUntranslated(name: unknown): Promise<FormResult> {
  const [site, listener] = await Promise.all([currentSite(), getCurrentListener()]);
  if (!site || !listener) return CLOSED;
  const result = await updateListenerName(site.db, listener, name);
  if (result.ok) revalidatePath("/account");
  return result;
}

async function changeAccountPasswordActionUntranslated(input: { current?: unknown; next?: unknown }): Promise<FormResult> {
  const [site, listener] = await Promise.all([currentSite(), getCurrentListener()]);
  if (!site || !listener) return CLOSED;
  if (!perListener.consume(listener.id).allowed) return BUSY;
  const result = (await passwordChecks()(() => changeListenerPassword(site.db, listener, input))) ?? BUSY;
  // Every session ended with the old password, this one too, so it starts again here.
  if (result.ok) await setAccountCookie(await startListenerSession(site.db, site.station.id, listener.id));
  return result;
}

/** Asks for the password again, because a borrowed browser should not be able to do this. */
async function deleteAccountActionUntranslated(password: unknown): Promise<FormResult> {
  const [site, listener] = await Promise.all([currentSite(), getCurrentListener()]);
  if (!site || !listener) return CLOSED;
  if (!perListener.consume(listener.id).allowed) return BUSY;
  const check = await passwordChecks()(() => authenticateListener(site.db, site.station.id, listener.email, password));
  if (!check) return BUSY;
  if (!check.ok) return { ok: false, fields: { password: "That password is not right." } };
  await deleteListener(site.db, site.station.id, listener.id);
  await clearAccountCookie();
  return { ok: true };
}

/** Only for a show that exists here, and only when the station can send email. */
export async function toggleShowReminderAction(showId: string): Promise<{ remind: boolean } | null> {
  const [site, listener] = await Promise.all([currentSite(), getCurrentListener()]);
  if (!site || !listener || !(await isEmailReady(site.db, site.station.id))) return null;
  const show = await site.db.shows.findById(String(showId));
  if (show?.stationId !== site.station.id) return null;
  const remind = !(await isReminding(site.db, site.station.id, listener.id, show.id));
  await setShowReminder(site.db, site.station.id, listener.id, show.id, { title: show.name, href: `/shows/${show.slug}` }, remind);
  return { remind };
}

/** Details are read here, so a browser can only save things that really exist on this site. */
export async function toggleFavoriteAction(type: FavoriteType, targetId: string): Promise<{ saved: boolean } | null> {
  const [site, listener] = await Promise.all([currentSite(), getCurrentListener()]);
  if (!site || !listener) return null;
  const { db, station } = site;
  if (await isFavorite(db, station.id, listener.id, type, targetId)) {
    await removeFavorite(db, station.id, listener.id, type, targetId);
    return { saved: false };
  }
  const item = type === "show" ? await db.shows.findById(targetId) : type === "presenter" ? await db.presenters.findById(targetId) : null;
  if (item?.stationId !== station.id) return null;
  const href = type === "show" ? `/shows/${item.slug}` : `/presenters/${item.slug}`;
  await saveFavorite(db, station.id, listener.id, type, targetId, { title: item.name, href });
  return { saved: true };
}

export async function signUpAction(input: unknown): Promise<FormResult> {
  return translated(await signUpActionUntranslated(input));
}

export async function signInAction(input: { email?: unknown; password?: unknown }): Promise<FormResult> {
  return translated(await signInActionUntranslated(input));
}

export async function forgotPasswordAction(email: unknown): Promise<FormResult> {
  return translated(await forgotPasswordActionUntranslated(email));
}

export async function resetPasswordAction(token: string, password: unknown): Promise<FormResult> {
  return translated(await resetPasswordActionUntranslated(token, password));
}

export async function verifyEmailAction(token: string): Promise<FormResult> {
  return translated(await verifyEmailActionUntranslated(token));
}

export async function updateNameAction(name: unknown): Promise<FormResult> {
  return translated(await updateNameActionUntranslated(name));
}

export async function changeAccountPasswordAction(input: { current?: unknown; next?: unknown }): Promise<FormResult> {
  return translated(await changeAccountPasswordActionUntranslated(input));
}

export async function deleteAccountAction(password: unknown): Promise<FormResult> {
  return translated(await deleteAccountActionUntranslated(password));
}

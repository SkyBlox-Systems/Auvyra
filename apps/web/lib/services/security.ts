import type { DatabaseAdapter, User } from "@auvyra/database";
import { z } from "zod";
import type { FormResult } from "../forms";
import { describeDevice, sendAccountAlert } from "./account-alerts";
import { loadSecurityPolicy, twoFactorStatus } from "./two-factor";

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const KNOWN_DEVICES_KEY = "security.known_devices";
const MOST_DEVICES = 20;
/** Failed passwords on one account, from anywhere, before its owner is told. */
const ALERT_AFTER_FAILURES = 10;
/** Wrong codes after a right password before the owner is told: their password is probably known. */
const ALERT_AFTER_CODE_FAILURES = 3;
/** Past this, failures still count but stop filling the activity history. */
const MOST_LOGGED_FAILURES = 20;

interface Failures {
  times: number[];
  alerted: boolean;
}

// Server actions and pages can be separate module copies, so counts live on globalThis.
const shared = globalThis as typeof globalThis & { __auvyraSignInFailures?: Map<string, Failures> };
const failures = (shared.__auvyraSignInFailures ??= new Map<string, Failures>());

function countFailure(key: string, now: number): Failures {
  const entry = failures.get(key) ?? { times: [], alerted: false };
  entry.times = [...entry.times.filter((time) => now - time < HOUR_MS), now];
  if (entry.times.length === 1) entry.alerted = false;
  if (failures.size > 10_000) failures.clear();
  failures.set(key, entry);
  return entry;
}

export function clearFailures(userId: string): void {
  failures.delete(`password:${userId}`);
  failures.delete(`code:${userId}`);
}

const knownDevicesSchema = z.array(z.string()).catch([]);

/** Called once a sign-in has fully succeeded. A device never seen on this account sends its owner an email. */
export async function recordSignIn(db: DatabaseAdapter, user: User, userAgent: string | null, method: "password" | "two-factor" | "recovery" = "password"): Promise<void> {
  const device = describeDevice(userAgent);
  clearFailures(user.id);
  await db.activityLogs.record({
    actorId: user.id,
    action: method === "recovery" ? "auth.signed_in_recovery" : "auth.signed_in",
    entityType: "user",
    entityId: user.id,
    summary: `${user.name} signed in on ${device}${method === "recovery" ? " with a recovery code" : ""}`,
  });

  const saved = await db.settings.get(`user:${user.id}`, KNOWN_DEVICES_KEY);
  const known = knownDevicesSchema.parse(saved?.value ?? []);
  if (!known.includes(device)) {
    await db.settings.set(`user:${user.id}`, KNOWN_DEVICES_KEY, [device, ...known].slice(0, MOST_DEVICES));
    // The first device on an account is the one that set it up, so it is not news.
    if (known.length > 0) {
      await sendAccountAlert(db, user, {
        subject: `New sign-in on ${device}`,
        heading: "A new device signed in to your account",
        paragraphs: [`Someone signed in to your dashboard account on ${device}, at ${new Date().toUTCString()}.`, "If this was you, there is nothing to do. If not, change your password now, sign out your other devices under Your account, and turn on two-factor sign-in."],
      });
    }
  }

  if (method === "recovery") {
    const { recoveryLeft } = await twoFactorStatus(db, user.id);
    await sendAccountAlert(db, user, {
      subject: "A recovery code was used",
      heading: "A recovery code was used to sign in",
      paragraphs: [`Someone signed in with one of your recovery codes on ${device}. Each code works once, and you have ${recoveryLeft} left.`, "If this was not you, change your password and make new recovery codes under Your account."],
    });
  }
}

/** A wrong password. Unknown addresses are ignored, so the history only holds real accounts. */
export async function recordFailedSignIn(db: DatabaseAdapter, email: string, now = Date.now()): Promise<void> {
  const user = await db.users.findByEmail(email).catch(() => null);
  if (!user) return;
  const entry = countFailure(`password:${user.id}`, now);
  if (entry.times.length <= MOST_LOGGED_FAILURES) {
    await db.activityLogs.record({ action: "auth.sign_in_failed", entityType: "user", entityId: user.id, summary: `A sign-in as ${user.name} failed: wrong password` });
  }
  if (entry.times.length >= ALERT_AFTER_FAILURES && !entry.alerted) {
    entry.alerted = true;
    await db.activityLogs.record({ action: "auth.sign_in_attack", entityType: "user", entityId: user.id, summary: `${entry.times.length} failed sign-ins as ${user.name} in an hour` });
    await sendAccountAlert(db, user, {
      subject: "Someone is trying to sign in to your account",
      heading: "Someone is trying to sign in to your account",
      paragraphs: [`There have been ${entry.times.length} failed sign-ins to your dashboard account in the last hour.`, "Your account is safe while your password is long and unique. Turn on two-factor sign-in under Your account to make sure."],
    });
  }
}

/** A wrong code after a right password. */
export async function recordFailedCode(db: DatabaseAdapter, user: User, now = Date.now()): Promise<void> {
  const entry = countFailure(`code:${user.id}`, now);
  if (entry.times.length <= MOST_LOGGED_FAILURES) {
    await db.activityLogs.record({ action: "auth.two_factor_failed", entityType: "user", entityId: user.id, summary: `A sign-in as ${user.name} had the right password but a wrong code` });
  }
  if (entry.times.length >= ALERT_AFTER_CODE_FAILURES && !entry.alerted) {
    entry.alerted = true;
    await sendAccountAlert(db, user, {
      subject: "Your password was used, but the code was wrong",
      heading: "Someone may know your password",
      paragraphs: ["Someone entered your correct password, then got the two-factor code wrong several times. Two-factor sign-in stopped them.", "If this was not you, change your password now."],
    });
  }
}

export interface DeviceSession {
  id: string;
  device: string;
  signedInAt: Date;
  lastActiveAt: Date;
  current: boolean;
}

export async function listOwnSessions(db: DatabaseAdapter, userId: string, currentSessionId: string | null, now = new Date()): Promise<DeviceSession[]> {
  const sessions = await db.sessions.listByUser(userId);
  return sessions
    .filter((session) => session.expiresAt > now)
    .map((session) => ({ id: session.id, device: describeDevice(session.userAgent), signedInAt: session.createdAt, lastActiveAt: session.lastSeenAt, current: session.id === currentSessionId }));
}

/** Only ever one of your own, and never the one you are using. */
export async function signOutOwnSession(db: DatabaseAdapter, user: User, sessionId: string, currentSessionId: string | null): Promise<FormResult> {
  const mine = await db.sessions.listByUser(user.id);
  if (!mine.some((session) => session.id === sessionId)) return { ok: false, message: "That device is already signed out." };
  if (sessionId === currentSessionId) return { ok: false, message: "Use Sign out to end this session." };
  await db.sessions.delete(sessionId);
  await db.activityLogs.record({ actorId: user.id, action: "auth.session_revoked", entityType: "user", entityId: user.id, summary: `${user.name} signed out a device` });
  return { ok: true, message: "Signed out." };
}

export async function signOutOtherOwnSessions(db: DatabaseAdapter, user: User, currentSessionId: string | null): Promise<FormResult> {
  const others = (await db.sessions.listByUser(user.id)).filter((session) => session.id !== currentSessionId);
  for (const session of others) await db.sessions.delete(session.id);
  if (others.length > 0) {
    await db.activityLogs.record({ actorId: user.id, action: "auth.sessions_revoked", entityType: "user", entityId: user.id, summary: `${user.name} signed out ${others.length} other ${others.length === 1 ? "device" : "devices"}` });
  }
  return { ok: true, message: others.length === 0 ? "No other devices were signed in." : `Signed out ${others.length} other ${others.length === 1 ? "device" : "devices"}.` };
}

export interface SecurityCheck {
  ok: boolean;
  label: string;
}

/** The weak spots an owner can fix, worst first. */
export async function securityChecks(db: DatabaseAdapter, { azuracastUrl }: { azuracastUrl: string | null }, now = new Date()): Promise<SecurityCheck[]> {
  const { items } = await db.users.list({ perPage: 100 });
  const team = items.filter((user) => user.status === "active");
  const [policy, statuses] = await Promise.all([loadSecurityPolicy(db), Promise.all(team.map((user) => twoFactorStatus(db, user.id)))]);
  const protectedCount = statuses.filter((status) => status.enabled).length;
  const unused = team.filter((user) => (user.lastLoginAt ? now.getTime() - user.lastLoginAt.getTime() > 90 * DAY_MS : now.getTime() - user.createdAt.getTime() > 30 * DAY_MS));

  const checks: SecurityCheck[] = [
    {
      ok: protectedCount === team.length,
      label: protectedCount === team.length ? "Everyone on the team uses two-factor sign-in" : `${protectedCount} of ${team.length} team ${team.length === 1 ? "account uses" : "accounts use"} two-factor sign-in`,
    },
    { ok: policy.requireTwoFactor, label: policy.requireTwoFactor ? "Two-factor sign-in is required for everyone" : "Two-factor sign-in is optional for the team" },
    {
      ok: unused.length === 0,
      label: unused.length === 0 ? "No unused team accounts" : `${unused.length} team ${unused.length === 1 ? "account has" : "accounts have"} not been used for 90 days. Disable any nobody needs.`,
    },
  ];
  if (azuracastUrl) {
    const secure = azuracastUrl.startsWith("https://");
    checks.push({ ok: secure, label: secure ? "AzuraCast is reached over HTTPS" : "AzuraCast is reached over plain http, so its API key travels unencrypted" });
  }
  return checks.toSorted((a, b) => Number(a.ok) - Number(b.ok));
}

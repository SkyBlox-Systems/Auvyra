import { decryptSecret, encryptSecret } from "@auvyra/config";
import type { DatabaseAdapter, User } from "@auvyra/database";
import { z } from "zod";
import { verifyPassword } from "../auth/password";
import { can } from "../auth/permissions";
import { formatSecret, generateRecoveryCodes, generateTotpSecret, hashRecoveryCode, matchTotp, otpauthUri } from "../auth/totp";
import { getEnv } from "../env";
import type { FormResult } from "../forms";
import { sendAccountAlert } from "./account-alerts";

const KEY = "security.two_factor";
const PENDING_KEY = "security.two_factor_pending";
const PENDING_MS = 15 * 60 * 1000;
const scope = (userId: string) => `user:${userId}`;
/** Ties each encrypted key to its owner, so a key copied onto another account will not open. */
const secretContext = (userId: string) => `user:${userId}:totp`;

const storedSchema = z.object({
  secret: z.string(),
  enabledAt: z.string(),
  /** The last time step used, so a code cannot be used twice. */
  lastStep: z.number().int().default(-1),
  /** SHA-256 digests. The codes are shown once and never stored. */
  recovery: z.array(z.string()).default([]),
});
const pendingSchema = z.object({ secret: z.string(), createdAt: z.string() });
type Stored = z.infer<typeof storedSchema>;

async function load(db: DatabaseAdapter, userId: string): Promise<Stored | null> {
  const saved = await db.settings.get(scope(userId), KEY);
  const parsed = storedSchema.safeParse(saved?.value);
  return parsed.success ? parsed.data : null;
}

const save = (db: DatabaseAdapter, userId: string, stored: Stored) => db.settings.set(scope(userId), KEY, stored);
/** Null when the key cannot be opened, as after ENCRYPTION_KEY changes: the code is refused, and nothing crashes. */
function open(userId: string, sealed: string): string | null {
  try {
    return decryptSecret(sealed, getEnv().ENCRYPTION_KEY, secretContext(userId));
  } catch {
    return null;
  }
}
const digest = (userId: string, code: string) => hashRecoveryCode(code, getEnv().ENCRYPTION_KEY, userId);

export interface TwoFactorStatus {
  enabled: boolean;
  enabledAt: string | null;
  recoveryLeft: number;
}

export async function twoFactorStatus(db: DatabaseAdapter, userId: string): Promise<TwoFactorStatus> {
  const stored = await load(db, userId);
  return { enabled: stored !== null, enabledAt: stored?.enabledAt ?? null, recoveryLeft: stored?.recovery.length ?? 0 };
}

export const hasTwoFactor = async (db: DatabaseAdapter, userId: string) => (await load(db, userId)) !== null;

export interface TwoFactorSetup {
  /** For typing into an app by hand, in groups of four. */
  secret: string;
  /** For the QR code. */
  uri: string;
}

/** Nothing changes until a code from the app proves it was set up correctly. */
export async function beginTwoFactorSetup(db: DatabaseAdapter, user: User, issuer: string): Promise<TwoFactorSetup | FormResult> {
  if (await hasTwoFactor(db, user.id)) return { ok: false, message: "Two-factor sign-in is already on." };
  const secret = generateTotpSecret();
  await db.settings.set(scope(user.id), PENDING_KEY, { secret: encryptSecret(secret, getEnv().ENCRYPTION_KEY, secretContext(user.id)), createdAt: new Date().toISOString() });
  return { secret: formatSecret(secret), uri: otpauthUri({ issuer, account: user.email, secret }) };
}

export type RecoveryResult = FormResult & { recoveryCodes?: string[] };

const confirmSchema = z.object({ code: z.string().trim().max(7).default(""), password: z.string().max(128).default("") });

/** The password is asked for too, as for a new password: a borrowed session must not be able to lock its owner out. */
export async function confirmTwoFactorSetup(db: DatabaseAdapter, user: User, input: unknown, now = Date.now()): Promise<RecoveryResult> {
  const saved = await db.settings.get(scope(user.id), PENDING_KEY);
  const pending = pendingSchema.safeParse(saved?.value);
  if (!pending.success || now - new Date(pending.data.createdAt).getTime() > PENDING_MS) {
    return { ok: false, message: "That setup ran out of time. Start again." };
  }
  const { code, password } = confirmSchema.parse(input ?? {});
  if (!password || !(await verifyPassword(user.passwordHash, password))) return { ok: false, fields: { password: "That password is not correct." } };
  const secret = open(user.id, pending.data.secret);
  if (secret === null) return { ok: false, message: "That setup ran out of time. Start again." };
  const step = matchTotp(secret, code, now);
  if (step === null) return { ok: false, fields: { code: "That code is not right. Check your phone sets its time automatically, then try the newest code." } };

  const recoveryCodes = generateRecoveryCodes();
  await save(db, user.id, { secret: pending.data.secret, enabledAt: new Date(now).toISOString(), lastStep: step, recovery: recoveryCodes.map((item) => digest(user.id, item)) });
  await db.settings.delete(scope(user.id), PENDING_KEY);
  await db.activityLogs.record({ actorId: user.id, action: "auth.two_factor_enabled", entityType: "user", entityId: user.id, summary: `${user.name} turned on two-factor sign-in` });
  await sendAccountAlert(db, user, {
    subject: "Two-factor sign-in is on",
    heading: "Two-factor sign-in is on",
    paragraphs: ["From now on, signing in needs your password and a code from your authenticator app.", "If you did not do this, sign in, change your password and turn it off."],
  });
  return { ok: true, recoveryCodes };
}

export type SecondFactor = "code" | "recovery";

/** A code from the app, or one of the recovery codes, each of which works once. */
export async function verifySecondFactor(db: DatabaseAdapter, userId: string, input: unknown, now = Date.now()): Promise<SecondFactor | null> {
  const stored = await load(db, userId);
  const value = String(input ?? "").trim().slice(0, 40);
  if (!stored || !value) return null;
  if (/^\d{3}\s?\d{3}$/.test(value)) {
    const secret = open(userId, stored.secret);
    const step = secret === null ? null : matchTotp(secret, value, now, stored.lastStep);
    if (step === null) return null;
    await save(db, userId, { ...stored, lastStep: step });
    return "code";
  }
  const given = digest(userId, value);
  if (!stored.recovery.includes(given)) return null;
  await save(db, userId, { ...stored, recovery: stored.recovery.filter((item) => item !== given) });
  return "recovery";
}

const turnOffSchema = z.object({ password: z.string().min(1, "Enter your password").max(128), code: z.string().trim().min(1, "Enter a code from your app").max(40) });

export async function disableTwoFactor(db: DatabaseAdapter, user: User, input: unknown): Promise<FormResult> {
  if ((await loadSecurityPolicy(db)).requireTwoFactor) return { ok: false, message: "Your station requires two-factor sign-in, so it cannot be turned off." };
  const parsed = turnOffSchema.safeParse(input);
  if (!parsed.success) return { ok: false, fields: Object.fromEntries(parsed.error.issues.map((issue) => [String(issue.path[0]), issue.message])) };
  if (!(await verifyPassword(user.passwordHash, parsed.data.password))) return { ok: false, fields: { password: "That password is not correct." } };
  if (!(await verifySecondFactor(db, user.id, parsed.data.code))) return { ok: false, fields: { code: "That code is not right." } };
  await removeTwoFactor(db, user.id);
  await db.activityLogs.record({ actorId: user.id, action: "auth.two_factor_disabled", entityType: "user", entityId: user.id, summary: `${user.name} turned off two-factor sign-in` });
  await sendAccountAlert(db, user, {
    subject: "Two-factor sign-in was turned off",
    heading: "Two-factor sign-in was turned off",
    paragraphs: ["Signing in now needs only your password.", "If you did not do this, change your password straight away and turn it back on."],
  });
  return { ok: true, message: "Two-factor sign-in is off." };
}

export async function replaceRecoveryCodes(db: DatabaseAdapter, user: User, code: unknown): Promise<RecoveryResult> {
  const stored = await load(db, user.id);
  if (!stored) return { ok: false, message: "Two-factor sign-in is not on." };
  if ((await verifySecondFactor(db, user.id, code)) !== "code") return { ok: false, fields: { code: "Enter the current code from your app." } };
  const recoveryCodes = generateRecoveryCodes();
  const latest = (await load(db, user.id)) ?? stored;
  await save(db, user.id, { ...latest, recovery: recoveryCodes.map((item) => digest(user.id, item)) });
  await db.activityLogs.record({ actorId: user.id, action: "auth.recovery_codes_replaced", entityType: "user", entityId: user.id, summary: `${user.name} made new recovery codes` });
  return { ok: true, recoveryCodes };
}

export async function removeTwoFactor(db: DatabaseAdapter, userId: string): Promise<void> {
  await db.settings.delete(scope(userId), KEY);
  await db.settings.delete(scope(userId), PENDING_KEY);
}

// The team rule. It covers everyone with a dashboard account, on every station.
const POLICY_SCOPE = "system";
const POLICY_KEY = "security.policy";

export const securityPolicySchema = z.object({ requireTwoFactor: z.boolean().default(false) });
export type SecurityPolicy = z.infer<typeof securityPolicySchema>;

export async function loadSecurityPolicy(db: DatabaseAdapter): Promise<SecurityPolicy> {
  const saved = await db.settings.get(POLICY_SCOPE, POLICY_KEY);
  const parsed = securityPolicySchema.safeParse(saved?.value ?? {});
  return parsed.success ? parsed.data : { requireTwoFactor: false };
}

export async function saveSecurityPolicy(db: DatabaseAdapter, user: User, input: unknown): Promise<FormResult> {
  if (!can(user.role, "system.manage")) return { ok: false, message: "You do not have permission to change security settings." };
  const parsed = securityPolicySchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "Those settings could not be read." };
  if (parsed.data.requireTwoFactor && !(await hasTwoFactor(db, user.id))) {
    return { ok: false, message: "Turn on two-factor sign-in for your own account first, under Your account." };
  }
  await db.settings.set(POLICY_SCOPE, POLICY_KEY, parsed.data);
  await db.activityLogs.record({
    actorId: user.id,
    action: "security.policy_updated",
    summary: parsed.data.requireTwoFactor ? `${user.name} made two-factor sign-in required` : `${user.name} made two-factor sign-in optional`,
  });
  return { ok: true, message: "Saved." };
}

/** True when the team rule asks for two-factor sign-in and this person has not set it up yet. */
export async function mustSetUpTwoFactor(db: DatabaseAdapter, user: Pick<User, "id">): Promise<boolean> {
  return (await loadSecurityPolicy(db)).requireTwoFactor && !(await hasTwoFactor(db, user.id));
}

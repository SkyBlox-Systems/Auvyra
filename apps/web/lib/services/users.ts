import { randomBytes } from "node:crypto";
import { emailSchema, isConflictError, userRoleSchema, type DatabaseAdapter, type User, type UserRole } from "@auvyra/database";
import { z } from "zod";
import { hashPassword, passwordSchema, verifyPassword } from "../auth/password";
import { can } from "../auth/permissions";
import { fieldErrors, type FormResult } from "../forms";
import { sendAccountAlert } from "./account-alerts";
import { revokeLiveEverywhere } from "./live";
import { hasTwoFactor, removeTwoFactor } from "./two-factor";

const DENIED: FormResult = { ok: false, message: "You do not have permission to manage users." };

/** Owners can grant anything. Administrators cannot grant power equal to their own. */
export function assignableRoles(actor: User["role"]): UserRole[] {
  if (actor === "owner") return ["owner", "administrator", "editor", "writer", "presenter", "viewer"];
  if (actor === "administrator") return ["editor", "writer", "presenter", "viewer"];
  return [];
}

function mayManage(actor: User, target: User): boolean {
  if (actor.id === target.id) return false;
  return actor.role === "owner" || assignableRoles(actor.role).includes(target.role);
}

/** Shown once to whoever created the account, since Auvyra sends no email. */
const temporaryPassword = () => randomBytes(15).toString("base64url");

const createSchema = z.object({
  name: z.string().trim().min(1, "Enter a name").max(120),
  email: emailSchema,
  role: userRoleSchema,
});

export type UserResult = FormResult & { temporaryPassword?: string };

interface Context {
  db: DatabaseAdapter;
  user: User;
}

export async function createUser({ db, user }: Context, input: unknown): Promise<UserResult> {
  if (!can(user.role, "users.manage")) return DENIED;
  const parsed = createSchema.safeParse(input);
  if (!parsed.success) return fieldErrors(parsed.error);
  if (!assignableRoles(user.role).includes(parsed.data.role)) return { ok: false, message: "You cannot assign that role." };

  const password = temporaryPassword();
  try {
    const created = await db.users.create({ ...parsed.data, passwordHash: await hashPassword(password) });
    await db.activityLogs.record({ actorId: user.id, action: "user.created", entityType: "user", entityId: created.id, summary: `${user.name} added ${created.name}` });
    return { ok: true, id: created.id, temporaryPassword: password };
  } catch (error) {
    if (isConflictError(error)) return { ok: false, fields: { email: "Someone already uses this email." }, message: "Check the highlighted fields." };
    throw error;
  }
}

async function loadTarget({ db, user }: Context, id: string): Promise<User | FormResult> {
  if (!can(user.role, "users.manage")) return DENIED;
  const target = await db.users.findById(id);
  if (!target) return { ok: false, message: "That account no longer exists." };
  if (target.id === user.id) return { ok: false, message: "You cannot change your own account here." };
  if (!mayManage(user, target)) return { ok: false, message: "You cannot change that account." };
  return target;
}

const isResult = (value: User | FormResult): value is FormResult => "ok" in value;

export async function setUserRole(context: Context, id: string, role: unknown): Promise<FormResult> {
  const target = await loadTarget(context, id);
  if (isResult(target)) return target;
  const parsed = userRoleSchema.safeParse(role);
  if (!parsed.success || !assignableRoles(context.user.role).includes(parsed.data)) return { ok: false, message: "You cannot assign that role." };
  await context.db.users.update(id, { role: parsed.data });
  // A role that cannot broadcast does not keep a DJ account.
  if (!can(parsed.data, "onair.view")) await revokeLiveEverywhere(context.db, id);
  await context.db.activityLogs.record({ actorId: context.user.id, action: "user.role_changed", entityType: "user", entityId: id, summary: `${context.user.name} made ${target.name} ${parsed.data}` });
  return { ok: true };
}

export async function setUserEnabled(context: Context, id: string, enabled: boolean): Promise<FormResult> {
  const target = await loadTarget(context, id);
  if (isResult(target)) return target;
  await context.db.users.update(id, { status: enabled ? "active" : "disabled" });
  if (!enabled) await context.db.sessions.deleteByUser(id);
  if (!enabled) await revokeLiveEverywhere(context.db, id);
  await context.db.activityLogs.record({ actorId: context.user.id, action: enabled ? "user.enabled" : "user.disabled", entityType: "user", entityId: id, summary: `${context.user.name} ${enabled ? "enabled" : "disabled"} ${target.name}` });
  return { ok: true };
}

export async function resetUserPassword(context: Context, id: string): Promise<UserResult> {
  const target = await loadTarget(context, id);
  if (isResult(target)) return target;
  const password = temporaryPassword();
  await context.db.users.update(id, { passwordHash: await hashPassword(password) });
  await context.db.sessions.deleteByUser(id);
  await context.db.activityLogs.record({ actorId: context.user.id, action: "user.password_reset", entityType: "user", entityId: id, summary: `${context.user.name} reset the password for ${target.name}` });
  return { ok: true, temporaryPassword: password };
}

/** For someone who lost both their phone and their recovery codes. They sign in with their password and set it up again. */
export async function resetUserTwoFactor(context: Context, id: string): Promise<FormResult> {
  const target = await loadTarget(context, id);
  if (isResult(target)) return target;
  if (!(await hasTwoFactor(context.db, id))) return { ok: false, message: `${target.name} does not use two-factor sign-in.` };
  await removeTwoFactor(context.db, id);
  await context.db.activityLogs.record({ actorId: context.user.id, action: "auth.two_factor_reset", entityType: "user", entityId: id, summary: `${context.user.name} turned off two-factor sign-in for ${target.name}` });
  await sendAccountAlert(context.db, target, {
    subject: "Two-factor sign-in was reset",
    heading: "Two-factor sign-in was reset on your account",
    paragraphs: [`${context.user.name} turned off two-factor sign-in for your account, so you can set it up again.`, "If you did not ask for this, tell your station owner straight away."],
  });
  return { ok: true, message: `Two-factor sign-in is off for ${target.name}.` };
}

export async function deleteUser(context: Context, id: string): Promise<FormResult> {
  const target = await loadTarget(context, id);
  if (isResult(target)) return target;
  await context.db.sessions.deleteByUser(id);
  await revokeLiveEverywhere(context.db, id);
  await context.db.users.delete(id);
  // Their two-factor key, known devices and preferences go with them.
  for (const setting of await context.db.settings.list(`user:${id}`)) await context.db.settings.delete(`user:${id}`, setting.key);
  await context.db.activityLogs.record({ actorId: context.user.id, action: "user.deleted", entityType: "user", summary: `${context.user.name} removed ${target.name}` });
  return { ok: true };
}

const passwordChangeSchema = z.object({ current: z.string().min(1, "Enter your current password").max(128), next: passwordSchema });

/** The caller starts a fresh session afterward, because every existing one is revoked. */
export async function changeOwnPassword({ db, user }: Context, input: unknown): Promise<FormResult> {
  const parsed = passwordChangeSchema.safeParse(input);
  if (!parsed.success) return fieldErrors(parsed.error);
  if (!(await verifyPassword(user.passwordHash, parsed.data.current))) {
    return { ok: false, fields: { current: "That password is not correct." }, message: "Check the highlighted fields." };
  }
  await db.users.update(user.id, { passwordHash: await hashPassword(parsed.data.next) });
  await db.sessions.deleteByUser(user.id);
  return { ok: true, message: "Password changed." };
}

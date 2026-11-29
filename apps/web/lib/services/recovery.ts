import { randomBytes } from "node:crypto";
import { emailSchema, type DatabaseAdapter } from "@auvyra/database";
import { z } from "zod";
import { hashPassword } from "../auth/password";
import type { FormResult } from "../forms";
import { tokensMatch } from "../setup";
import { sendAccountAlert } from "./account-alerts";
import { removeTwoFactor } from "./two-factor";

const recoverSchema = z.object({ token: z.string().max(500), email: emailSchema });

export type RecoveryOutcome = FormResult & { temporaryPassword?: string };

/**
 * For an owner locked out by a forgotten password or a lost phone. It needs the setup token from the server's
 * .env file, so only whoever runs the server can use it. Two-factor sign-in is reset, every session ends,
 * and a temporary password is shown once.
 */
export async function recoverOwnerAccount(db: DatabaseAdapter, input: unknown, setupToken: string): Promise<RecoveryOutcome> {
  const parsed = recoverSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "Enter the setup token and the owner's email." };
  if (!tokensMatch(parsed.data.token, setupToken)) return { ok: false, message: "That setup token is not correct." };

  const user = await db.users.findByEmail(parsed.data.email).catch(() => null);
  if (!user || user.role !== "owner") return { ok: false, message: "No owner account uses that email." };

  const temporaryPassword = randomBytes(15).toString("base64url");
  await db.users.update(user.id, { passwordHash: await hashPassword(temporaryPassword), status: "active" });
  await removeTwoFactor(db, user.id);
  await db.sessions.deleteByUser(user.id);
  await db.activityLogs.record({ action: "auth.owner_recovered", entityType: "user", entityId: user.id, summary: `The owner account for ${user.name} was recovered with the setup token` });
  await sendAccountAlert(db, user, {
    subject: "Your owner account was recovered",
    heading: "Your owner account was recovered",
    paragraphs: ["Someone used the setup token from your server to give your account a new password and turn off two-factor sign-in.", "If this was not you, someone can read your server's settings. Change the SETUP_TOKEN and ENCRYPTION_KEY in your .env file and check who has access to the server."],
  });
  return { ok: true, temporaryPassword };
}

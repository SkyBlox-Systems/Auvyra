import { contactStatusSchema, emailSchema, type DatabaseAdapter, type User } from "@auvyra/database";
import { z } from "zod";
import { can } from "../auth/permissions";
import { fieldErrors, type FormResult } from "../forms";
import { notify } from "./notifications";

export const contactInputSchema = z.object({
  name: z.string().trim().min(1, "Enter your name").max(120),
  email: emailSchema,
  subject: z.string().trim().max(160).transform((value) => value || null),
  message: z.string().trim().min(10, "Write a little more").max(5000, "Keep it under 5,000 characters"),
  /** A field hidden from people. Bots that fill in every input give themselves away. */
  website: z.string().max(200),
});

export type ContactInput = z.input<typeof contactInputSchema>;

export async function submitContact(db: DatabaseAdapter, stationId: string, input: unknown): Promise<FormResult> {
  const parsed = contactInputSchema.safeParse(input);
  if (!parsed.success) return fieldErrors(parsed.error);
  const { website, ...fields } = parsed.data;
  // Report success to a bot, so it has no reason to adapt.
  if (website) return { ok: true };
  await db.contactSubmissions.create({ stationId, ...fields });
  await notify(db, stationId, "message", `New message from ${fields.name}`, "/dashboard/contact");
  return { ok: true };
}

interface Context {
  db: DatabaseAdapter;
  user: User;
  stationId: string;
}

async function findOwned({ db, stationId }: Context, id: string) {
  const message = await db.contactSubmissions.findById(id);
  return message?.stationId === stationId ? message : null;
}

export async function setContactStatus(context: Context, id: string, status: unknown): Promise<FormResult> {
  if (!can(context.user.role, "contact.review")) return { ok: false, message: "You do not have permission to manage messages." };
  const parsed = contactStatusSchema.safeParse(status);
  if (!parsed.success) return { ok: false, message: "Unknown status." };
  if (!(await findOwned(context, id))) return { ok: false, message: "That message no longer exists." };
  await context.db.contactSubmissions.update(id, { status: parsed.data });
  return { ok: true };
}

export async function deleteContact(context: Context, id: string): Promise<FormResult> {
  if (!can(context.user.role, "contact.review")) return { ok: false, message: "You do not have permission to manage messages." };
  if (!(await findOwned(context, id))) return { ok: false, message: "That message no longer exists." };
  await context.db.contactSubmissions.delete(id);
  return { ok: true };
}

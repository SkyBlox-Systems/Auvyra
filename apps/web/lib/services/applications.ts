import {
  applicationPositionSchema,
  applicationStatusSchema,
  emailSchema,
  type Application,
  type DatabaseAdapter,
  type User,
} from "@auvyra/database";
import { z } from "zod";
import { can } from "../auth/permissions";
import { fieldErrors, type FormResult } from "../forms";
import { notify } from "./notifications";

export const APPLICATIONS_CONFIG_KEY = "applications.config";

export const positionLabels: Record<Application["position"], string> = {
  dj: "DJ",
  presenter: "Presenter",
  news_writer: "News writer",
  moderator: "Moderator",
  developer: "Developer",
  community_staff: "Community staff",
};

export const applicationsConfigSchema = z.object({
  /** Positions accepting applications. Empty means applications are closed. */
  open: z.array(applicationPositionSchema).max(6).default([]),
  intro: z.string().trim().max(500).default(""),
  questions: z
    .array(z.object({ label: z.string().trim().min(1, "Enter a question").max(120), required: z.boolean() }))
    .max(12)
    .default([{ label: "Tell us about yourself", required: true }]),
});

export type ApplicationsConfig = z.infer<typeof applicationsConfigSchema>;

export async function loadApplicationsConfig(db: DatabaseAdapter, stationId: string): Promise<ApplicationsConfig> {
  const saved = await db.settings.get(stationId, APPLICATIONS_CONFIG_KEY);
  const parsed = applicationsConfigSchema.safeParse(saved?.value ?? {});
  return parsed.success ? parsed.data : applicationsConfigSchema.parse({});
}

const applySchema = z.object({
  position: applicationPositionSchema,
  name: z.string().trim().min(1, "Enter your name").max(120),
  email: emailSchema,
  answers: z.record(z.string().max(120), z.string().trim().max(10_000)),
  /** A field hidden from people. Bots that fill in every input give themselves away. */
  website: z.string().max(200),
});

export async function submitApplication(db: DatabaseAdapter, stationId: string, input: unknown): Promise<FormResult> {
  const parsed = applySchema.safeParse(input);
  if (!parsed.success) return fieldErrors(parsed.error);
  const { position, name, email, answers, website } = parsed.data;
  if (website) return { ok: true };

  const config = await loadApplicationsConfig(db, stationId);
  if (!config.open.includes(position)) return { ok: false, message: "That position is not accepting applications." };

  // Only configured questions are kept, stored under their label so later edits leave old answers readable.
  const kept: Record<string, string> = {};
  const fields: Record<string, string> = {};
  for (const question of config.questions) {
    const answer = answers[question.label]?.trim() ?? "";
    if (question.required && !answer) fields[`answers.${question.label}`] = "Please answer this question.";
    if (answer) kept[question.label] = answer;
  }
  if (Object.keys(fields).length > 0) return { ok: false, fields, message: "Check the highlighted fields." };

  await db.applications.create({ stationId, position, applicantName: name, applicantEmail: email, answers: kept });
  await notify(db, stationId, "application", `${name} applied to join the team`, "/dashboard/applications");
  return { ok: true };
}

interface Context {
  db: DatabaseAdapter;
  user: User;
  stationId: string;
}

const DENIED: FormResult = { ok: false, message: "You do not have permission to review applications." };

async function findOwned({ db, stationId }: Context, id: string) {
  const application = await db.applications.findById(id);
  return application?.stationId === stationId ? application : null;
}

export async function setApplicationStatus(context: Context, id: string, status: unknown): Promise<FormResult> {
  if (!can(context.user.role, "applications.review")) return DENIED;
  const parsed = applicationStatusSchema.safeParse(status);
  if (!parsed.success) return { ok: false, message: "Unknown status." };
  if (!(await findOwned(context, id))) return { ok: false, message: "That application no longer exists." };
  await context.db.applications.update(id, { status: parsed.data });
  return { ok: true };
}

export async function addApplicationNote(context: Context, id: string, body: unknown): Promise<FormResult> {
  if (!can(context.user.role, "applications.review")) return DENIED;
  const parsed = z.string().trim().min(1, "Write a note first").max(5000).safeParse(body);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message };
  if (!(await findOwned(context, id))) return { ok: false, message: "That application no longer exists." };
  await context.db.applications.addNote(id, { authorId: context.user.id, body: parsed.data });
  return { ok: true };
}

export async function deleteApplication(context: Context, id: string): Promise<FormResult> {
  if (!can(context.user.role, "applications.review")) return DENIED;
  if (!(await findOwned(context, id))) return { ok: false, message: "That application no longer exists." };
  await context.db.applications.delete(id);
  return { ok: true };
}

export async function saveApplicationsConfig({ db, user, stationId }: Context, input: unknown): Promise<FormResult> {
  if (!can(user.role, "applications.review")) return DENIED;
  const parsed = applicationsConfigSchema.safeParse(input);
  if (!parsed.success) return fieldErrors(parsed.error);
  await db.settings.set(stationId, APPLICATIONS_CONFIG_KEY, parsed.data);
  return { ok: true, message: "Application form saved." };
}

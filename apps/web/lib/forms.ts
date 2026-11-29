import type { z } from "zod";

/** What a server action reports back to a form. Field keys match the form's inputs. */
export type FormResult =
  | { ok: true; id?: string; message?: string }
  | { ok: false; message?: string; fields?: Record<string, string> };

export function fieldErrors(error: z.ZodError): FormResult {
  const fields: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join(".");
    fields[key] ??= issue.message;
  }
  return { ok: false, fields, message: "Check the highlighted fields." };
}

/** Finds a free slug: `name`, `name-2`, `name-3`. */
export async function uniqueSlug(base: string, isTaken: (slug: string) => Promise<boolean>): Promise<string> {
  for (let suffix = 1; suffix < 500; suffix += 1) {
    const candidate = suffix === 1 ? base : `${base}-${suffix}`;
    if (!(await isTaken(candidate))) return candidate;
  }
  throw new Error("Could not find a free slug");
}

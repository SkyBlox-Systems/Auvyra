import "server-only";
import { cache } from "react";
import { getPublicSite } from "../public-site";
import { translator, type Language, type Translate } from "./languages";
import { MESSAGES } from "./messages";

/** The station's language and a translator for it, for the public website's server components. */
export const getI18n = cache(async (): Promise<{ language: Language; t: Translate }> => {
  const { config } = await getPublicSite();
  return { language: config.language, t: translator(MESSAGES[config.language]) };
});

/** Translates a phrase into the station's language: const t = await getT(); t("Listen live"). */
export async function getT(): Promise<Translate> {
  return (await getI18n()).t;
}

/**
 * A server action's answer in the station's language: its message, and the message for each field.
 * The wording comes from the services in English, so the same phrases are in the dictionaries.
 */
export async function translated<Result>(result: Result): Promise<Result> {
  if (!result || typeof result !== "object") return result;
  const t = await getT();
  const copy = { ...result } as Record<string, unknown>;
  if (typeof copy.message === "string") copy.message = t(copy.message);
  if (copy.fields && typeof copy.fields === "object") {
    copy.fields = Object.fromEntries(Object.entries(copy.fields as Record<string, unknown>).map(([key, value]) => [key, typeof value === "string" ? t(value) : value]));
  }
  return copy as Result;
}

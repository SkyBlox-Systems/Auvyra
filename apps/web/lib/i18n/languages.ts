// The languages a station's public website can be shown in. The dashboard stays in English.
// This file runs in the browser too, so it imports nothing but types.

export const LANGUAGES = {
  en: "English",
  es: "Español",
  fr: "Français",
  de: "Deutsch",
  pt: "Português",
  it: "Italiano",
  nl: "Nederlands",
} as const;

export type Language = keyof typeof LANGUAGES;

export const LANGUAGE_CODES = Object.keys(LANGUAGES) as [Language, ...Language[]];

/** English phrase → the same phrase in another language. English needs none: the phrase is its own key. */
export type Messages = Readonly<Record<string, string>>;

export type Vars = Readonly<Record<string, string | number>>;

/** Puts values into a phrase's {placeholders}. */
export function fill(text: string, vars?: Vars): string {
  if (!vars) return text;
  return text.replace(/\{(\w+)\}/g, (whole, name: string) => (name in vars ? String(vars[name]) : whole));
}

/** A phrase in the station's language, or in English when there's no translation for it. */
export function translate(messages: Messages, text: string, vars?: Vars): string {
  return fill(messages[text] ?? text, vars);
}

export type Translate = (text: string, vars?: Vars) => string;

export const translator =
  (messages: Messages): Translate =>
  (text, vars) =>
    translate(messages, text, vars);

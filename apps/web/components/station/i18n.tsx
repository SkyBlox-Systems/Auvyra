"use client";

import { createContext, useContext, useMemo, type ReactNode } from "react";
import { translator, type Language, type Messages, type Translate } from "@/lib/i18n/languages";

const Context = createContext<{ language: Language; t: Translate }>({ language: "en", t: translator({}) });

/** The station's language, for the parts of the public site that run in the browser. */
export function I18nProvider({ language, messages, children }: { language: Language; messages: Messages; children: ReactNode }) {
  const value = useMemo(() => ({ language, t: translator(messages) }), [language, messages]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

/** Translates a phrase into the station's language: t("Listen live"), t("{count} listening now", { count }). */
export function useT(): Translate {
  return useContext(Context).t;
}

export function useLanguage(): Language {
  return useContext(Context).language;
}

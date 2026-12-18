import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import * as Localization from "expo-localization";
import { I18nManager } from "react-native";
import {
  de,
  en,
  isRtl,
  LANGUAGES,
  offeredLanguage,
  SUPPORTED,
  type Language,
  type TranslationKey as SharedKey,
} from "../../web/src/lib/i18n.data";
import type { Spelling } from "../../web/src/lib/reasonText";
import { exactly, useClockLayout } from "./clock";
import { locales } from "./locales";
import { api } from "./api";
import { phoneLocales, type PhoneKey } from "./phoneText";
import { translator } from "./translate";

export type { Language };

/** A sentence from the shared table or from the phone's own. */
export type TranslationKey = SharedKey | PhoneKey;
export { LANGUAGES, isRtl };

// The sentences come from web/src/lib/i18n.data.ts, shared with the container.
// The chosen language is kept in the engine's settings so the phone and the
// desktop agree; the phone's locale is only the fallback for a fresh install.

/** The translate function, typed so a plain helper can take one. */
export type T = (key: TranslationKey, vars?: Record<string, string | number>) => string;

interface I18n {
  t: T;
  lang: string;
  setLang: (code: string) => void;
  rtl: boolean;
  /** How the numbers and moments a reason holds are written, for reasonText and entryNote. */
  spell: Spelling;
  /** Whether the stored language has been asked for, so the screens can wait for it. */
  settled: boolean;
  /** Asks the engine for the stored language, once it answers. */
  load: () => Promise<void>;
}

const Ctx = createContext<I18n | null>(null);

function fromDevice(): string {
  for (const locale of Localization.getLocales()) {
    const code = offeredLanguage(locale.languageTag);
    if (code) return code;
  }
  return "en";
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState(fromDevice);
  const [settled, setSettled] = useState(false);
  // Every screen that shows a time asks for the language, so rendering here
  // when the clock or region changes redraws the times already on screen.
  useClockLayout();

  // The screens wait for this: a language arriving once the native headers are
  // drawn makes react-native-screens add a header view that already has a
  // parent, and the app crashes. A failed read keeps the phone's language
  // rather than holding the app on its start screen.
  const load = useCallback(async () => {
    try {
      const stored = (await api.readSettings()).language;
      if (stored && SUPPORTED.includes(stored)) setLangState(stored);
    } finally {
      setSettled(true);
    }
  }, []);

  const setLang = useCallback((code: string) => {
    setLangState(code);
    void api.writeSettings({ language: code }).catch(() => {});
  }, []);

  const t = useMemo(
    () => translator(lang === "en" ? en : lang === "de" ? de : (locales[lang] ?? {}), phoneLocales[lang]),
    [lang],
  );
  const spell = useMemo<Spelling>(() => ({ lang, moment: (iso) => exactly(iso, lang) }), [lang]);

  const rtl = isRtl(lang);

  // Right to left is a layout direction that React Native applies to every
  // row and margin, so it is set once here.
  useEffect(() => {
    I18nManager.allowRTL(true);
    if (I18nManager.isRTL !== rtl) I18nManager.forceRTL(rtl);
  }, [rtl]);

  return <Ctx.Provider value={{ t, lang, setLang, rtl, settled, load, spell }}>{children}</Ctx.Provider>;
}

export function useT(): I18n {
  const value = useContext(Ctx);
  if (!value) throw new Error("useT outside I18nProvider");
  return value;
}

/**
 * A finding of a job's check or comparison in the reader's language, with
 * the side it names translated too. A code this build does not know keeps the
 * engine's own sentence.
 */
export function findingText(t: T, finding: { code: string; vars?: Record<string, string>; text: string }): string {
  const key = `finding.${finding.code}` as TranslationKey;
  if (!(key in en)) return finding.text;
  const vars: Record<string, string> = {};
  for (const [name, value] of Object.entries(finding.vars ?? {})) {
    vars[name] = name === "side" && (value === "left" || value === "right") ? t(`side.${value}`) : value;
  }
  return t(key, vars);
}

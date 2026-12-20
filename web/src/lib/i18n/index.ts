"use client";

import { useCallback } from "react";

import { usePreferencesStore } from "@/stores/preferences/preferences-provider";

import { en, type TranslationKey } from "./en";
import { ko } from "./ko";
import type { Locale } from "./types";

export { LOCALE_LABELS, LOCALE_VALUES, type Locale } from "./types";
export type { TranslationKey } from "./en";
export { localizeAgentDescription } from "./agents";

const DICTS: Record<Locale, Record<TranslationKey, string>> = { en, ko };

export function translate(
  locale: Locale,
  key: TranslationKey,
  vars?: Record<string, string | number>,
): string {
  const dict = DICTS[locale] ?? en;
  let text = dict[key] ?? en[key] ?? key;
  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      text = text.replaceAll(`{${k}}`, String(v));
    }
  }
  return text;
}

export function useLocale(): Locale {
  return usePreferencesStore((s) => s.locale);
}

export function useT() {
  const locale = usePreferencesStore((s) => s.locale);
  return useCallback(
    (key: TranslationKey, vars?: Record<string, string | number>) => translate(locale, key, vars),
    [locale],
  );
}

/**
 * Lightweight inline EN/KO selector backed by the global locale preference.
 * Ideal for page-local copy where keeping EN and KO side-by-side prevents drift.
 */
export function useTr() {
  const locale = usePreferencesStore((s) => s.locale);
  return useCallback((enText: string, koText: string) => (locale === "ko" ? koText : enText), [locale]);
}

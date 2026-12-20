export const LOCALE_VALUES = ["en", "ko"] as const;
export type Locale = (typeof LOCALE_VALUES)[number];

export const LOCALE_LABELS: Record<Locale, string> = {
  en: "English",
  ko: "한국어",
};

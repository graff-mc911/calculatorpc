/** The 8 interface languages of MAISTRO (ТЗ етап 17). Order = order in the language picker. */
export const UI_LANGS = ['uk', 'en', 'es', 'de', 'pl', 'fr', 'it', 'pt'] as const;
export type UiLang = (typeof UI_LANGS)[number];

export const LANG_META: Record<UiLang, { name: string; flag: string; locale: string; currency: string }> = {
  uk: { name: 'Українська', flag: '🇺🇦', locale: 'uk-UA', currency: 'UAH' },
  en: { name: 'English', flag: '🇬🇧', locale: 'en-GB', currency: 'EUR' },
  es: { name: 'Español', flag: '🇪🇸', locale: 'es-ES', currency: 'EUR' },
  de: { name: 'Deutsch', flag: '🇩🇪', locale: 'de-DE', currency: 'EUR' },
  pl: { name: 'Polski', flag: '🇵🇱', locale: 'pl-PL', currency: 'PLN' },
  fr: { name: 'Français', flag: '🇫🇷', locale: 'fr-FR', currency: 'EUR' },
  it: { name: 'Italiano', flag: '🇮🇹', locale: 'it-IT', currency: 'EUR' },
  pt: { name: 'Português', flag: '🇵🇹', locale: 'pt-PT', currency: 'EUR' },
};

export function isUiLang(v: unknown): v is UiLang {
  return typeof v === 'string' && (UI_LANGS as readonly string[]).includes(v);
}

/**
 * First device language we support, by primary subtag (pt-BR → pt, de-AT → de).
 * Russian/Belarusian speakers get Ukrainian only if they also list it; otherwise English.
 */
export function detectLanguage(preferred: readonly string[] | undefined | null): UiLang {
  for (const tag of preferred ?? []) {
    const primary = String(tag).toLowerCase().split(/[-_]/)[0];
    if (isUiLang(primary)) return primary;
  }
  return 'en';
}

/** Intl locale for formatting. Legacy (non-UI) languages fall back to English formatting. */
export function intlLocale(lang: string): string {
  return isUiLang(lang) ? LANG_META[lang].locale : 'en-GB';
}

/** Language for generated documents: a UI language, else English. */
export function docLang(lang: string | null | undefined): UiLang {
  return isUiLang(lang) ? lang : 'en';
}

export const fill = (s: string, vars: Record<string, string | number>) =>
  s.replace(/\{(\w+)\}/g, (_, k) => (k in vars ? String(vars[k]) : `{${k}}`));

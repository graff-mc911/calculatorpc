import React, { createContext, useContext, useState, useEffect } from 'react';
import { translations } from '../lib/languages';
import { UI_DICT } from '../i18n/ui';
import { detectLanguage, fill, intlLocale, isUiLang } from '../i18n/locales';

interface LanguageContextType {
  language: string;
  /** true while the language follows the device (no manual choice yet). */
  isAuto: boolean;
  /** A language code, or 'auto' to follow the device language. */
  setLanguage: (lang: string) => void;
  t: (key: string, vars?: Record<string, string | number>) => string;
  /** Intl locale for numbers, money and dates (uk-UA, de-DE, …). */
  locale: string;
}

const LanguageContext = createContext<LanguageContextType | undefined>(undefined);
const STORE = 'language';
const AUTO = 'language-auto';

const deviceLanguages = (): readonly string[] =>
  typeof navigator === 'undefined' ? [] : navigator.languages?.length ? navigator.languages : [navigator.language];

function initialLanguage(): { lang: string; auto: boolean } {
  const saved = localStorage.getItem(STORE);
  // A saved choice (incl. older non-UI languages from the previous app) is kept as it was.
  if (saved && localStorage.getItem(AUTO) !== '1') return { lang: saved, auto: false };
  return { lang: detectLanguage(deviceLanguages()), auto: true };
}

export const LanguageProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [state, setState] = useState(initialLanguage);
  const language = state.lang;

  useEffect(() => {
    localStorage.setItem(STORE, language);
    if (state.auto) localStorage.setItem(AUTO, '1');
    else localStorage.removeItem(AUTO);
    document.documentElement.lang = language;
  }, [language, state.auto]);

  const setLanguage = (lang: string) => {
    setState(lang === 'auto' ? { lang: detectLanguage(deviceLanguages()), auto: true } : { lang, auto: false });
  };

  const t = (key: string, vars?: Record<string, string | number>): string => {
    const own = isUiLang(language) ? (UI_DICT[language] as Record<string, string>)[key] : undefined;
    const s =
      own ??
      translations[language]?.[key] ??
      (UI_DICT.en as Record<string, string>)[key] ??
      translations.en?.[key] ??
      translations.uk?.[key] ??
      key;
    return vars ? fill(s, vars) : s;
  };

  const value = React.useMemo(
    () => ({ language, isAuto: state.auto, setLanguage, t, locale: intlLocale(language) }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [language, state.auto]
  );

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
};

export const useLanguage = () => {
  const context = useContext(LanguageContext);
  if (!context) {
    throw new Error('useLanguage must be used within a LanguageProvider');
  }
  return context;
};

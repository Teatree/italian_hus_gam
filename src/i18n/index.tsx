import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { en, es, it, type Strings } from './strings';

// ─────────────────────────────────────────────────────────────────────────────
//  LANGUAGE
//  The page speaks English, Italian or Spanish. The choice is, in order: a ?lang=xx in the
//  address (kept, and stripped from the bar), the player's saved choice ("gmc-lang"), the
//  browser's languages, then English. The "?" sheet holds the switch.
//
//  Two things follow the language besides the words: number formatting (€685,000 in English,
//  685.000 € in Italian and Spanish, see src/game/format.ts) and a house's clues, which a
//  config may hold in all three languages (see LocalizedText below).
// ─────────────────────────────────────────────────────────────────────────────

export type Lang = 'en' | 'it' | 'es';
export const LANGS: Lang[] = ['en', 'it', 'es'];
export const LANG_NAMES: Record<Lang, string> = { en: 'English', it: 'Italiano', es: 'Español' };
// The locale used for numbers and dates.
export const LOCALE: Record<Lang, string> = { en: 'en-US', it: 'it-IT', es: 'es-ES' };

const DICT: Record<Lang, Strings> = { en, it, es };
const STORAGE_KEY = 'gmc-lang';

function isLang(v: unknown): v is Lang {
  return v === 'en' || v === 'it' || v === 'es';
}

function detect(): Lang {
  try {
    const url = new URL(window.location.href);
    const asked = url.searchParams.get('lang')?.toLowerCase();
    if (asked !== undefined && asked !== null) {
      url.searchParams.delete('lang');
      window.history.replaceState(null, '', url.toString());
      if (isLang(asked)) {
        try {
          localStorage.setItem(STORAGE_KEY, asked);
        } catch {
          // storage may be off; the choice then lasts for this page only
        }
        return asked;
      }
    }
  } catch {
    // ignore a malformed address
  }
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (isLang(saved)) return saved;
  } catch {
    // ignore
  }
  for (const tag of navigator.languages ?? [navigator.language]) {
    const base = tag?.slice(0, 2).toLowerCase();
    if (isLang(base)) return base;
  }
  return 'en';
}

// The language is held here as well as in React state, so plain helpers (formatEuro, the
// share text builder) can read it without being handed it. setLang updates both.
let current: Lang = detect();

export function currentLang(): Lang {
  return current;
}

export function strings(lang: Lang = current): Strings {
  return DICT[lang];
}

function applyToDocument(lang: Lang) {
  document.documentElement.lang = lang;
  document.title = DICT[lang].pageTitle;
}

interface I18n {
  lang: Lang;
  t: Strings;
  setLang: (lang: Lang) => void;
}

const I18nContext = createContext<I18n>({ lang: current, t: DICT[current], setLang: () => {} });

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(current);

  useEffect(() => {
    applyToDocument(lang);
  }, [lang]);

  function setLang(next: Lang) {
    current = next;
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // ignore
    }
    setLangState(next);
  }

  return <I18nContext.Provider value={{ lang, t: DICT[lang], setLang }}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18n {
  return useContext(I18nContext);
}

// ── Text written in a house's config ────────────────────────────────────────────────────────
// A clue (or the place) is either plain English text, or the same text in each language:
//   "Private Garden"
//   { "en": "Private Garden", "it": "Giardino privato", "es": "Jardín privado" }
// A missing language falls back to English. scripts/translate-hints.mjs turns the first form
// into the second.
export type LocalizedText = string | { en: string; it?: string; es?: string };

export function localized(text: LocalizedText | undefined, lang: Lang = current): string {
  if (text === undefined || text === null) return '';
  if (typeof text === 'string') return text;
  return text[lang] || text.en || '';
}

// The English form, for anything that parses a clue ("Located in Lerici" → "Lerici").
export function english(text: LocalizedText | undefined): string {
  return localized(text, 'en');
}

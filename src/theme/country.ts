import { DEFAULT_TITLE_ICON } from '../admin';
import type { PropertyData } from '../types';
import { currentLang, strings, type Lang } from '../i18n';

// ─────────────────────────────────────────────────────────────────────────────
//  COUNTRIES
//  A house's country comes from data its config already has: the title-icon filename
//  ("spain_icon.png"), with the share flag as a fallback. Nothing new to author per house.
//
//  The country sets <html data-country="…">, which picks the accent colour, the shutter
//  colour and the CSS flag (tokens.css), plus the chip text ("Maison Nº 12 · France") and the
//  confetti colours, and the share flag when the config doesn't name one.
//
//  To add a country: one [data-country="xx"] line in src/styles/tokens.css, one entry in
//  COUNTRY below, and its "<name>_icon" / flag emoji in the two lookup tables.
// ─────────────────────────────────────────────────────────────────────────────

export type CountryCode = 'it' | 'es' | 'pt' | 'fr' | 'gr' | 'fi';

interface Country {
  name: string; // the country's own name for itself
  english: string; // its name in English
  named: Record<Exclude<Lang, 'en'>, string>; // its name in Italian and Spanish, for the alt text
  word: string; // its word for "house"
  flag: string[]; // flag colours, used for the win confetti
  emoji: string; // the flag emoji, for the share text
}

export const COUNTRY: Record<CountryCode, Country> = {
  it: { name: 'Italia', english: 'Italy', named: { it: 'Italia', es: 'Italia' }, word: 'Casa', flag: ['#009246', '#F4F5F0', '#CE2B37'], emoji: '🇮🇹' },
  es: { name: 'España', english: 'Spain', named: { it: 'Spagna', es: 'España' }, word: 'Casa', flag: ['#AA151B', '#F1BF00', '#AA151B'], emoji: '🇪🇸' },
  pt: { name: 'Portugal', english: 'Portugal', named: { it: 'Portogallo', es: 'Portugal' }, word: 'Casa', flag: ['#046A38', '#DA291C', '#FFE900'], emoji: '🇵🇹' },
  fr: { name: 'France', english: 'France', named: { it: 'Francia', es: 'Francia' }, word: 'Maison', flag: ['#0055A4', '#F4F5F0', '#EF4135'], emoji: '🇫🇷' },
  gr: { name: 'Hellas', english: 'Greece', named: { it: 'Grecia', es: 'Grecia' }, word: 'Spíti', flag: ['#0D5EAF', '#F4F5F0', '#0D5EAF'], emoji: '🇬🇷' },
  fi: { name: 'Suomi', english: 'Finland', named: { it: 'Finlandia', es: 'Finlandia' }, word: 'Talo', flag: ['#002F6C', '#F4F5F0', '#002F6C'], emoji: '🇫🇮' },
};

export const DEFAULT_COUNTRY: CountryCode = 'it';

// The alt text of a listing photo, in the page language: what it shows and where. Never
// anything about the price.
export function photoAlt(country: CountryCode, index: number, total: number, lang: Lang = currentLang()): string {
  const c = COUNTRY[country];
  return strings(lang).photoAlt(lang === 'en' ? c.english : c.named[lang], index + 1, total);
}

// "<name>_icon.png" → country.
const ICON_COUNTRY: Record<string, CountryCode> = {
  italy: 'it',
  spain: 'es',
  portugal: 'pt',
  france: 'fr',
  greece: 'gr',
  finland: 'fi',
};

// Share flag → country.
const FLAG_COUNTRY: Record<string, CountryCode> = {
  '🇮🇹': 'it',
  '🇪🇸': 'es',
  '🇵🇹': 'pt',
  '🇫🇷': 'fr',
  '🇬🇷': 'gr',
  '🇫🇮': 'fi',
};

function fromIcon(file: string | undefined): CountryCode | null {
  const name = /^([a-z]+)_icon\./i.exec(file ?? '')?.[1]?.toLowerCase();
  return (name && ICON_COUNTRY[name]) || null;
}

let warned = false;

// The country a house is dressed as. Unknown or missing → Italy.
export function countryOf(house: Pick<PropertyData, 'titleIcon' | 'shareFlag'> | null): CountryCode {
  if (!house) return DEFAULT_COUNTRY;
  const code =
    fromIcon(house.titleIcon) ??
    (house.shareFlag ? FLAG_COUNTRY[house.shareFlag] : undefined) ??
    fromIcon(house.titleIcon ? undefined : DEFAULT_TITLE_ICON);
  if (code) return code;
  if (import.meta.env.DEV && !warned) {
    warned = true;
    console.warn(
      `[country] no country known for titleIcon "${house.titleIcon}" / shareFlag "${house.shareFlag}" — using Italy.`,
    );
  }
  return DEFAULT_COUNTRY;
}

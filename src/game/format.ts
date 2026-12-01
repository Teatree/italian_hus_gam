import { LOCALE, currentLang, type Lang } from '../i18n';

// Prices follow the page language: "€685,000" in English, "685.000 €" in Italian and Spanish.
const euroFormats = new Map<Lang, Intl.NumberFormat>();
function euroFormat(lang: Lang): Intl.NumberFormat {
  let f = euroFormats.get(lang);
  if (!f) {
    f = new Intl.NumberFormat(LOCALE[lang], {
      style: 'currency',
      currency: 'EUR',
      maximumFractionDigits: 0,
      // Spanish leaves four-digit numbers ungrouped by default; group them like the rest.
      useGrouping: 'always',
    } as unknown as Intl.NumberFormatOptions);
    euroFormats.set(lang, f);
  }
  return f;
}

// Format a number as euros in the page language, e.g. 685000 -> "€685,000" / "685.000 €".
export function formatEuro(value: number, lang: Lang = currentLang()): string {
  return euroFormat(lang).format(value);
}

// A plain whole number in the page language: 1204 -> "1,204" / "1.204".
export function formatCount(value: number, lang: Lang = currentLang()): string {
  return new Intl.NumberFormat(LOCALE[lang], { useGrouping: 'always' } as unknown as Intl.NumberFormatOptions).format(value);
}

// The thousands separator the price field uses: "," in English, "." in Italian and Spanish.
function groupSeparator(lang: Lang): string {
  return lang === 'en' ? ',' : '.';
}

// The compact value shown under a try circle: "650k" below a million, "1.5M" / "2M" / "12.3M"
// from a million up and "4B" from a billion (one decimal, a trailing ".0" dropped; a decimal
// comma in Italian and Spanish). Values that would round up to "1000k" read as "1M", and a
// guess of plain zeros reads "0".
export function formatShortEuro(value: number, lang: Lang = currentLang()): string {
  const dec = (n: number) => {
    const s = n.toFixed(1).replace(/\.0$/, '');
    return lang === 'en' ? s : s.replace('.', ',');
  };
  if (value === 0) return '0';
  if (value >= 999_500_000) return `${dec(value / 1_000_000_000)}B`;
  if (value >= 999_500) return `${dec(value / 1_000_000)}M`;
  return `${Math.round(value / 1000)}k`;
}

// Parse a free-form price the player typed (strips €, spaces, thousands separators).
// Returns null if there is no usable number.
export function parsePrice(input: string): number | null {
  const cleaned = input.replace(/[^0-9]/g, '');
  if (cleaned === '') return null;
  const n = Number(cleaned);
  return Number.isFinite(n) && n > 0 ? n : null;
}

// The most digits a guess can have (so the largest guess is €9,999,999,999 — ten digits, room
// for "4 billion" and for a long run of zeros).
export const MAX_PRICE_DIGITS = 10;

// What the price field keeps of whatever was typed or pasted: digits only, capped at
// MAX_PRICE_DIGITS, with leading zeros dropped once a real digit follows them — but a run of
// nothing but zeros is kept as typed, so deleting the "1" from "1,000" leaves "000" in the
// field rather than emptying it. "€ 1.250.000" -> "1250000", "000450000" -> "450000",
// "0000" -> "0000".
export function cleanPriceDigits(input: string): string {
  const digits = input.replace(/[^0-9]/g, '').slice(0, MAX_PRICE_DIGITS);
  return /^0+$/.test(digits) ? digits : digits.replace(/^0+/, '');
}

// Those digits as the field shows them, grouped for the page language: "450000" -> "450,000"
// (English) or "450.000" (Italian, Spanish); "0000" -> "0,000". Returns "" when there are no
// digits, so the placeholder stays visible.
export function formatPriceDigits(digits: string, lang: Lang = currentLang()): string {
  return digits.replace(/\B(?=(\d{3})+$)/g, groupSeparator(lang));
}

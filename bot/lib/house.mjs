// Which house is today's, what it says, and whether it is live on the site yet.
//
// The puzzle day matches the game (src/game/schedule.ts): it starts at 10:00 Kyiv time. The
// bot reads the house from the repo checkout it runs in (git pull before each run), and
// before posting it checks the live site's code really contains that house, so a house that
// was never pushed is never advertised.

import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';

// KEEP IN SYNC with src/admin.ts: RESET_HOUR, RESET_TIME_ZONE, MAX_TRIES, TOLERANCE, FAR_THRESHOLD.
export const RESET_HOUR = 10;
export const RESET_TIME_ZONE = 'Europe/Kyiv';
export const MAX_TRIES = 6;
export const TOLERANCE = 0.1;
export const FAR_THRESHOLD = 0.3;

function zoned(date) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: RESET_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const get = (t) => Number(parts.find((p) => p.type === t)?.value);
  return { y: get('year'), m: get('month'), d: get('day'), h: get('hour') % 24 };
}

const pad = (n) => String(n).padStart(2, '0');

// The DD_MM_YY of the puzzle day running at `now`, and how many hours are left in it.
export function puzzleDay(now = new Date()) {
  const z = zoned(now);
  let day = new Date(Date.UTC(z.y, z.m - 1, z.d));
  if (z.h < RESET_HOUR) day = new Date(day.getTime() - 86_400_000);
  const slug = `${pad(day.getUTCDate())}_${pad(day.getUTCMonth() + 1)}_${String(day.getUTCFullYear()).slice(2)}`;
  // Hours until the next 10:00 in Kyiv (approximate across DST, good enough for "too late").
  const hoursIntoDay = (z.h - RESET_HOUR + 24) % 24;
  return { slug, hoursLeft: 24 - hoursIntoDay };
}

// Find src/properties/<month>/<slug>/ and read it.
export async function loadHouse(repo, slug) {
  const base = join(repo, 'src', 'properties');
  for (const month of await readdir(base)) {
    const folder = join(base, month, slug);
    try {
      const cfg = JSON.parse(await readFile(join(folder, 'config.json'), 'utf8'));
      const files = await readdir(folder);
      const photo = files
        .filter((f) => /^photo-1\.(webp|png|jpe?g|avif)$/i.test(f))
        .sort()[0];
      return { slug, folder, cfg, photo: photo ? join(folder, photo) : null };
    } catch {
      // not in this month
    }
  }
  return null;
}

// A clue in English, whatever form it is stored in.
export function english(fact) {
  if (!fact) return '';
  return typeof fact === 'string' ? fact : fact.en || '';
}

const COUNTRY = {
  italy: { name: 'Italy', flag: '🇮🇹' },
  spain: { name: 'Spain', flag: '🇪🇸' },
  portugal: { name: 'Portugal', flag: '🇵🇹' },
  france: { name: 'France', flag: '🇫🇷' },
  greece: { name: 'Greece', flag: '🇬🇷' },
  finland: { name: 'Finland', flag: '🇫🇮' },
};

// The house's country and share flag, the way src/theme/country.ts works them out.
export function countryOf(cfg) {
  const fromIcon = /^([a-z]+)_icon\./i.exec(cfg.titleIcon ?? 'italy_icon.png')?.[1]?.toLowerCase();
  const c = COUNTRY[fromIcon] ?? COUNTRY.italy;
  return { name: c.name, flag: cfg.shareFlag ?? c.flag };
}

// Is this house in the live site's code? The bundle keeps every config's path as a string.
export async function isLive(siteUrl, slug) {
  const html = await (await fetch(siteUrl, { cache: 'no-store' })).text();
  const script = /assets\/index-[\w-]+\.js/.exec(html)?.[0];
  if (!script) throw new Error('could not find the site script on ' + siteUrl);
  const js = await (await fetch(new URL(script, siteUrl), { cache: 'no-store' })).text();
  return js.includes(`/${slug}/config.json`);
}

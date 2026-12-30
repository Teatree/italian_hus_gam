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
      // Every photo slot that exists, 1..6.
      const photos = {};
      for (const f of files.sort()) {
        const m = /^photo-(\d)\.(webp|png|jpe?g|avif)$/i.exec(f);
        if (m && !photos[m[1]]) photos[m[1]] = join(folder, f);
      }
      let credits = null;
      try {
        credits = JSON.parse(await readFile(join(folder, 'credits.json'), 'utf8'));
      } catch {
        // no credits.json
      }
      return { slug, folder, cfg, credits, photos, photo: photos['1'] ?? null };
    } catch {
      // not in this month
    }
  }
  return null;
}

// Which photo to post. Never one with Tassos in it: the slots listed in config.json's
// "tassos" (the photos the Tassos step works on), and any slot credits.json marks as swapped.
// `override` (--photo N) wins, for a house whose Tassos photo predates that list.
// -> { n, path, why } or null when every photo has Tassos.
export function pickPhoto(house, override = null) {
  const tassos = new Set((house.cfg.tassos ?? []).map(String));
  for (const [n, p] of Object.entries(house.credits?.photos ?? {})) if (p?.tassos) tassos.add(String(n));
  if (override) {
    const path = house.photos[String(override)];
    if (!path) throw new Error(`this house has no photo-${override}`);
    return { n: String(override), path, why: `photo ${override}, as asked${tassos.has(String(override)) ? ' (it is marked as having Tassos!)' : ''}` };
  }
  for (const n of ['1', '2', '3', '4', '5', '6']) {
    if (house.photos[n] && !tassos.has(n)) {
      return { n, path: house.photos[n], why: n === '1' ? 'photo 1' : `photo ${n} (photo ${[...tassos].sort().join(', ')} ${tassos.size > 1 ? 'have' : 'has'} Tassos)` };
    }
  }
  return null;
}

// Which house this really is: the listing number in its link. A house nobody played gets its
// folder copied to a new date, and the number is what stays the same.
// KEEP IN SYNC with houseId in src/properties/index.ts.
export function houseId(cfg) {
  const link = (cfg?.propertyUrl ?? '').trim();
  return link.replace(/[?#].*$/, '').match(/\d{5,}/)?.[0] ?? link;
}

// The earlier post of this same house under another date, or null. Posts made before they
// carried a houseId are looked up through their date's folder.
export async function earlierPost(repo, house, posts) {
  const id = houseId(house.cfg);
  if (!id) return null;
  for (const post of [...posts].reverse()) {
    if (post.slug === house.slug) continue;
    const postId = post.houseId ?? houseId((await loadHouse(repo, post.slug))?.cfg);
    if (postId === id) return post;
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
// Throws when the site can't be read (network, server error), so a hiccup is never taken for
// "not pushed": the caller retries those and only skips on a real false.
export async function isLive(siteUrl, slug) {
  const get = async (url) => {
    const r = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(30_000) });
    if (!r.ok) throw new Error(`${url} answered ${r.status}`);
    return r.text();
  };
  const html = await get(siteUrl);
  const script = /assets\/index-[\w-]+\.js/.exec(html)?.[0];
  if (!script) throw new Error('could not find the site script on ' + siteUrl);
  const js = await get(new URL(script, siteUrl));
  return js.includes(`/${slug}/config.json`);
}

// isLive with retries for network trouble: tries `tries` times, `gapMs` apart.
export async function isLiveWithRetry(siteUrl, slug, { tries = 6, gapMs = 60_000, log = () => {} } = {}) {
  let last;
  for (let i = 1; i <= tries; i++) {
    try {
      return await isLive(siteUrl, slug);
    } catch (e) {
      last = e;
      const why = e.cause?.code ? `${e.message} (${e.cause.code})` : e.message;
      log(`  could not check the site (try ${i} of ${tries}): ${why}`);
      if (i < tries) await new Promise((r) => setTimeout(r, gapMs));
    }
  }
  throw last;
}

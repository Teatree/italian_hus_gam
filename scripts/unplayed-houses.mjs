// List the houses nobody has ever played, so they can be used again on another date.
//
//   node scripts/unplayed-houses.mjs        # or double-click unplayed-houses.bat
//
// "Played" means at least one guess, by anyone, you included. A visit without a guess is shown
// but doesn't count. Copies of a house are one house here: the same listing link on two dates
// is counted together, so a house that was copied and then played is not in the list.
//
// Only days that are over count. A house whose copy is waiting on a later date is listed
// separately, because it is already being used again. Houses from before the analytics started
// are left out, since nobody can tell whether they were played.
//
// The numbers come from the analytics sheet through its web app (?action=plays in
// scripts/apps-script/Code.gs). GMC_ANALYTICS_URL points it somewhere else, for testing.
// It only reads: nothing in the sheet or in the house folders is changed.

import { readdir, readFile } from 'node:fs/promises';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { houseId, puzzleDay } from '../bot/lib/house.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PROPERTIES = join(ROOT, 'src', 'properties');
// KEEP IN SYNC with src/analytics.ts.
const ANALYTICS_URL =
  process.env.GMC_ANALYTICS_URL ||
  'https://script.google.com/macros/s/AKfycbxUdBfTKaNfAJD2tgT51Mr9UMc4eKzvWEvOIcQEyL1lcuaTmx6C1TRh2wyhg_HmdkfL/exec';
// The first day the analytics sheet has rows for.
const FIRST_TRACKED_DAY = '08_06_26';

// '08_06_26' -> 260608, so dates compare as numbers.
const order = (slug) => Number(slug.split('_').reverse().join(''));
const shown = (slug) => slug.replace(/_/g, '.');

// Every dated house folder: { slug, folder, id, name }.
async function datedHouses(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const folder = join(dir, entry.name);
    if (!/^\d\d_\d\d_\d\d$/.test(entry.name)) {
      out.push(...(await datedHouses(folder)));
      continue;
    }
    let cfg;
    try {
      cfg = JSON.parse(await readFile(join(folder, 'config.json'), 'utf8'));
    } catch {
      continue; // no config yet, or one that can't be read
    }
    const facts = (cfg.facts ?? []).map((f) => (typeof f === 'string' ? f : f?.en ?? ''));
    // The location clue names the house best; without one, the first clue has to do.
    const name = (facts.find((f) => /^Located /i.test(f)) ?? facts[0] ?? '').replace(/^Located (in )?/i, '');
    out.push({ slug: entry.name, folder, id: houseId(cfg) || entry.name, name });
  }
  return out;
}

function stop(message) {
  console.error(message);
  process.exit(1);
}

async function fetchPlays() {
  let body;
  try {
    const res = await fetch(`${ANALYTICS_URL}?action=plays`, { signal: AbortSignal.timeout(45_000) });
    body = await res.text();
  } catch (e) {
    stop(`Could not reach the analytics sheet (${e.cause?.code ?? e.message}). Check the internet connection and try again.`);
  }
  let data = null;
  try {
    data = JSON.parse(body);
  } catch {
    // not JSON: handled below
  }
  if (data?.ok && data.byHouse && data.byDay) return data;
  if (data?.error === 'unknown action') {
    stop(
      [
        'The analytics sheet does not have the play counts yet. Once only:',
        '  1. Open the analytics sheet, then Extensions > Apps Script.',
        '  2. Replace everything in Code.gs with the contents of scripts\\apps-script\\Code.gs, and save.',
        '  3. Deploy > Manage deployments > the pencil > Version: New version > Deploy.',
        '     (Keep the same deployment, so the address stays the same.)',
        'Then run this again.',
      ].join('\n'),
    );
  }
  stop(`The analytics sheet gave an answer this script does not understand: ${data?.error ?? body.slice(0, 200)}`);
}

const today = order(puzzleDay().slug);
const houses = new Map(); // id -> its dated folders, oldest first
for (const h of (await datedHouses(PROPERTIES)).sort((a, b) => order(a.slug) - order(b.slug))) {
  if (!houses.has(h.id)) houses.set(h.id, []);
  houses.get(h.id).push(h);
}

console.log('Reading the analytics sheet...\n');
const { byHouse, byDay } = await fetchPlays();

const free = [];
const waiting = [];
let checked = 0;
for (const [id, dates] of houses) {
  const over = dates.filter((d) => order(d.slug) < today);
  if (!over.length || order(dates[0].slug) < order(FIRST_TRACKED_DAY)) continue;
  checked++;
  const counts = [byHouse[id], ...dates.map((d) => byDay[d.slug])].filter(Boolean);
  const total = (k) => counts.reduce((n, c) => n + (c[k] ?? 0), 0);
  if (total('played') > 0) continue;
  const next = dates.filter((d) => order(d.slug) >= today);
  (next.length ? waiting : free).push({ over, next, visits: total('visits') });
}

function print({ over, next, visits }) {
  const last = over.at(-1);
  const seen = visits === 0 ? 'no visits' : `${visits} visit${visits === 1 ? '' : 's'}, no guesses`;
  console.log(`  ${over.map((d) => shown(d.slug)).join(' and ')}  ${last.name}  (${seen})`);
  console.log(`      ${relative(ROOT, last.folder)}${next.length ? `  -> again on ${next.map((d) => shown(d.slug)).join(', ')}` : ''}`);
}

console.log(`NEVER PLAYED: ${free.length} of ${checked} houses\n`);
free.forEach(print);
if (waiting.length) {
  console.log(`\nNever played, but already on the schedule again: ${waiting.length}\n`);
  waiting.forEach(print);
}
console.log('\nTo use one again, copy its folder to the new date.');

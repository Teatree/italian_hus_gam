// Who the photos of each house belong to, kept next to its config as credits.json.
//
// The site never shows this file and never ships it: the app's discovery glob only picks up
// config.json and photo-* files, so credits.json stays out of the bundle. It is a record for
// us, in case an agency asks where its photos are used or wants them taken down.
//
//   {
//     "source": "idealista",
//     "listingId": "35846679",
//     "listingUrl": "https://www.idealista.it/en/immobile/35846679/",
//     "advertiser": "Engel & Völkers Arona - Lago Maggiore",
//     "advertiserType": "professional",          // or "private" / "unknown"
//     "listingOnline": true,                     // false once idealista says the ad is gone
//     "checked": "2026-12-01",                   // when the advertiser was last read
//     "photos": {                                // slot -> idealista foto number (+ image URL
//       "1": { "foto": 11, "image": "https://img4.idealista.it/..." }   // once fetched)
//     }
//   }
//
// Written by fetch-photos.mjs (image URLs), autofill-config.mjs and fetch-credits.mjs
// (advertiser). Every writer merges, so no field written by another script is lost.

import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { listingId } from './idealista.mjs';

export const CREDITS_FILE = 'credits.json';

export async function readCredits(folder) {
  try {
    return JSON.parse(await readFile(join(folder, CREDITS_FILE), 'utf8'));
  } catch {
    return null;
  }
}

const today = () => new Date().toISOString().slice(0, 10);

// Merge `patch` into the folder's credits.json (creating it), filling the listing fields
// from the config. `photos` merges per slot.
export async function updateCredits(folder, cfg, patch = {}) {
  const old = (await readCredits(folder)) ?? {};
  const photos = { ...(old.photos ?? {}) };
  for (const [slot, foto] of Object.entries(cfg.prop_pictures ?? {})) {
    photos[slot] = { ...(photos[slot] ?? {}), foto };
  }
  for (const [slot, value] of Object.entries(patch.photos ?? {})) {
    photos[slot] = { ...(photos[slot] ?? {}), ...value };
  }
  const next = {
    source: /idealista\./i.test(cfg.propertyUrl ?? '') ? 'idealista' : 'other',
    listingId: listingId(cfg.propertyUrl) ?? old.listingId ?? null,
    listingUrl: cfg.propertyUrl ?? old.listingUrl ?? null,
    advertiser: old.advertiser ?? null,
    advertiserType: old.advertiserType ?? null,
    listingOnline: old.listingOnline ?? null,
    checked: old.checked ?? null,
    ...patch,
    photos,
  };
  if ('advertiser' in patch || 'listingOnline' in patch) next.checked = today();
  // A listing that has gone offline keeps the advertiser we read while it was up.
  if (patch.listingOnline === false && !patch.advertiser) {
    next.advertiser = old.advertiser ?? null;
    next.advertiserType = old.advertiserType ?? null;
  }
  // Stable key order, slots sorted numerically.
  const sorted = {};
  for (const k of Object.keys(photos).sort((a, b) => Number(a) - Number(b))) sorted[k] = photos[k];
  next.photos = sorted;
  await writeFile(join(folder, CREDITS_FILE), JSON.stringify(next, null, 2) + '\n');
  return next;
}

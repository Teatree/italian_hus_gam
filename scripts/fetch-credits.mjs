// Record who the photos of a house belong to (its credits.json), from the idealista listing.
//
//   node scripts/fetch-credits.mjs src/properties/2026_11/28_11_26   # one house
//   node scripts/fetch-credits.mjs --all                             # every house without an advertiser yet
//   node scripts/fetch-credits.mjs --all --recheck                   # every house, again
//
// It only reads the listing page: the advertiser's name and whether the ad is still online.
// The photo numbers come from config.json's prop_pictures, and fetch-photos.mjs adds the
// exact image URLs when it downloads them. Same visible Chrome as the other idealista scripts.
// See scripts/credits.mjs for the file's layout. The site never reads or ships credits.json.

import { readdir, readFile } from 'node:fs/promises';
import { join, resolve, basename, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchBrowser, openListing, readListing, listingUrlIn } from './idealista.mjs';
import { readCredits, updateCredits } from './credits.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const all = args.includes('--all');
const recheck = args.includes('--recheck');
const headless = args.includes('--headless');
const folderArg = args.find((a) => !a.startsWith('--'));

async function propertyFolders(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const full = join(dir, entry.name);
    const names = await readdir(full);
    if (names.includes('config.json')) out.push(full);
    else out.push(...(await propertyFolders(full)));
  }
  return out.sort();
}

async function main() {
  let folders;
  if (all) folders = await propertyFolders(join(ROOT, 'src', 'properties'));
  else if (folderArg) folders = [resolve(folderArg.replace(/"/g, '').trim())];
  else {
    console.error('Usage: node scripts/fetch-credits.mjs <property-folder> | --all [--recheck]');
    process.exit(1);
  }

  // Which houses need a visit. Listings shared by several folders are read once.
  const todo = [];
  for (const folder of folders) {
    const cfg = JSON.parse(await readFile(join(folder, 'config.json'), 'utf8'));
    const credits = await readCredits(folder);
    await updateCredits(folder, cfg); // listing id + photo numbers, even if we skip the visit
    if (!/idealista\./i.test(cfg.propertyUrl ?? '')) continue;
    if (!recheck && credits?.advertiser) continue;
    if (!recheck && credits?.listingOnline === false) continue;
    todo.push({ folder, cfg });
  }
  console.log(`${todo.length} house(s) to check${todo.length ? '' : ' — nothing to do'}.\n`);
  if (!todo.length) return;

  const { ctx, page } = await launchBrowser({ headless });
  const seen = new Map(); // listing url -> result
  try {
    for (const { folder, cfg } of todo) {
      const url = listingUrlIn(cfg.propertyUrl, 'en');
      let result = seen.get(url);
      if (!result) {
        if (seen.size) await page.waitForTimeout(1500 + Math.floor(Math.random() * 2000));
        const online = await openListing(page, url).catch(() => false);
        const info = online ? await readListing(page) : null;
        result = info?.advertiser
          ? { listingOnline: true, advertiser: info.advertiser, advertiserType: info.advertiserType }
          : { listingOnline: online };
        seen.set(url, result);
      }
      await updateCredits(folder, cfg, result);
      const what = result.advertiser
        ? `${result.advertiser} (${result.advertiserType})`
        : result.listingOnline
          ? 'online, but no advertiser name found'
          : 'listing no longer online';
      console.log(`  ${basename(folder)}  ${what}`);
    }
  } finally {
    await ctx.close();
  }
  console.log('\nDone.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

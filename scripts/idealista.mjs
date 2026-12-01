// Shared idealista helpers for the authoring scripts (autofill, photo fetch, credits).
//
// Opening the browser, getting past DataDome, finding a listing's English, Italian and
// Spanish pages, and reading a listing page all live here, so the scripts read the site the
// same way. The browser part follows WEB-AUTOMATION-GUIDE.md: a visible Chrome with a saved
// profile, and a human solves the slider if it ever appears.

import { mkdir } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
// Persistent Chrome profile so DataDome cookies survive between runs (fewer challenges).
export const PROFILE_DIR = join(ROOT, 'scripts', '.pw-chrome-profile');

// Launch Chrome with the saved profile and the automation signals hidden.
export async function launchBrowser({ headless = false } = {}) {
  await mkdir(PROFILE_DIR, { recursive: true });
  const ctx = await chromium.launchPersistentContext(PROFILE_DIR, {
    headless,
    channel: 'chrome',
    viewport: { width: 1400, height: 1000 },
    ignoreDefaultArgs: ['--enable-automation'],
    args: ['--disable-blink-features=AutomationControlled'],
  });
  await ctx.addInitScript(() => Object.defineProperty(navigator, 'webdriver', { get: () => undefined }));
  const page = ctx.pages()[0] ?? (await ctx.newPage());
  return { ctx, page };
}

// Is the page DataDome's verification (the slider), not real content?
export function isBlocked(page) {
  return page
    .evaluate(
      () =>
        !!document.querySelector('iframe[src*="captcha"], iframe[src*="geo.captcha-delivery"]') ||
        /scorrere verso destra|slide right|protect your access|proteggere il tuo accesso/i.test(
          document.body?.innerText || '',
        ),
    )
    .catch(() => false);
}

// Open a listing page and wait until its content is there. If the slider shows, say so once
// and wait (up to ~3 minutes) for the human to solve it. Returns false when the page never
// showed a listing (blocked for good, or the listing is gone).
export async function openListing(page, url, { log = console.log } = {}) {
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60_000 });
  let prompted = false;
  for (let i = 0; i < 180; i++) {
    const state = await page
      .evaluate(() => ({
        listing: !!document.querySelector('.main-info__title-minor, .details-property'),
        h1: !!document.querySelector('h1'),
      }))
      .catch(() => ({ listing: false, h1: false }));
    if (state.listing) return true;
    if (await isBlocked(page)) {
      if (!prompted) log('  ⚠  Solve the slider verification in the Chrome window to carry on...');
      prompted = true;
    } else if (state.h1 && i > 5) {
      // A real page without listing parts: idealista's "this ad is no longer available".
      return false;
    }
    await page.waitForTimeout(1000);
  }
  return false;
}

// The site's own language per domain: idealista.it is Italian at the root path, .com Spanish,
// .pt Portuguese. Other languages live under a prefix (/en/, /es/, /it/ ...).
const NATIVE = { it: 'it', com: 'es', pt: 'pt' };

// The listing's URL in a given language, e.g. lang 'it' on idealista.it -> no prefix,
// 'es' -> /es/, 'en' -> /en/. Works whatever language the config's propertyUrl is in.
export function listingUrlIn(propertyUrl, lang) {
  const url = new URL(propertyUrl);
  const tld = url.hostname.split('.').pop();
  const rest = url.pathname.replace(/^\/(?:en|es|it|pt|fr|de|ca)(?=\/)/, '');
  const prefix = NATIVE[tld] === lang ? '' : `/${lang}`;
  url.pathname = prefix + rest;
  url.search = '';
  url.hash = '';
  return url.toString();
}

// The numeric listing id, or null.
export function listingId(propertyUrl) {
  return /\/(?:immobile|inmueble|imovel|imóvel|property)\/(\d+)/i.exec(String(propertyUrl))?.[1] ?? null;
}

// Everything the scripts read off a listing page, raw. Parsing into facts happens elsewhere.
export function readListing(page) {
  return page.evaluate(() => {
    const txt = (el) => (el ? el.textContent.replace(/\s+/g, ' ').trim() : null);
    const lines = [...document.querySelectorAll('.details-property li')].map((li) => txt(li)).filter(Boolean);
    const priceText =
      txt(document.querySelector('.info-data-price')) ||
      (document.body.innerText.match(/([\d.,]+)\s*€/) || [])[0] ||
      '';
    // "Professional advertiser <name>" / "Professionista <name>" / "Private seller" ...
    const proLabel = txt(document.querySelector('.professional-name'));
    const advertiser =
      txt(document.querySelector('.advertiser-name')) ||
      txt(document.querySelector('.professional-name .name')) ||
      null;
    return {
      lang: document.documentElement.lang || '',
      title: txt(document.querySelector('h1')),
      location: txt(document.querySelector('.main-info__title-minor')),
      priceText,
      lines,
      advertiser,
      advertiserType: proLabel ? 'professional' : advertiser ? 'unknown' : 'private',
    };
  });
}

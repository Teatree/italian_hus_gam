// Shared idealista helpers for the authoring scripts (autofill, photo fetch, credits).
//
// Opening the browser, getting past DataDome, finding a listing's English, Italian and
// Spanish pages, and reading a listing page all live here, so the scripts read the site the
// same way. The browser part follows WEB-AUTOMATION-GUIDE.md: a visible Chrome with a saved
// profile, and a human solves the slider or the "Verify you are human" box if one appears.

import { spawn, execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { createServer } from 'node:net';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
// Persistent Chrome profile so DataDome cookies survive between runs (fewer challenges).
export const PROFILE_DIR = join(ROOT, 'scripts', '.pw-chrome-profile');

// Start the installed Chrome ourselves and attach to it over CDP. Since December 2026 idealista
// also sits behind Cloudflare's "Verify you are human" check (Turnstile), and Turnstile fails a
// Chrome that Playwright launched: the box ticks, then the check starts over, forever. A Chrome
// started as a normal program, with only a debugging port added, passes it, usually on its own
// with no click (tested 2026-12-24 on Chrome 159). The clearance cookie lands in the saved
// profile, so later runs mostly skip the check.
const CHROME_PATHS = [
  process.env.GMC_CHROME,
  join(process.env.LOCALAPPDATA ?? '', 'Google/Chrome/Application/chrome.exe'),
  join(process.env.PROGRAMFILES ?? 'C:/Program Files', 'Google/Chrome/Application/chrome.exe'),
  join(process.env['PROGRAMFILES(X86)'] ?? 'C:/Program Files (x86)', 'Google/Chrome/Application/chrome.exe'),
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
];

function chromeFromRegistry() {
  for (const hive of ['HKCU', 'HKLM']) {
    try {
      const out = execFileSync('reg', ['query', `${hive}\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\chrome.exe`, '/ve'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
      const path = /REG_SZ\s+(.+)/.exec(out)?.[1]?.trim();
      if (path && existsSync(path)) return path;
    } catch {
      // not there
    }
  }
  return null;
}

export function findChrome() {
  const found = CHROME_PATHS.find((p) => p && existsSync(p)) ?? (process.platform === 'win32' ? chromeFromRegistry() : null);
  if (!found) throw new Error('Could not find Google Chrome. Install it, or set GMC_CHROME to the full path of chrome.exe.');
  return found;
}

function freePort() {
  return new Promise((done, fail) => {
    const srv = createServer();
    srv.unref();
    srv.on('error', fail);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => done(port));
    });
  });
}

// Launch Chrome with the saved profile. Returns { ctx, page }; ctx.close() closes Chrome.
export async function launchBrowser({ headless = false } = {}) {
  await mkdir(PROFILE_DIR, { recursive: true });
  const port = await freePort();
  const chrome = spawn(
    findChrome(),
    [
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${PROFILE_DIR}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--window-size=1400,1000',
      ...(headless ? ['--headless=new'] : []),
      'about:blank',
    ],
    { stdio: 'ignore' },
  );
  let exited = false;
  chrome.on('exit', () => (exited = true));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // Playwright is attached only while there is no Cloudflare check on screen: with it attached,
  // Turnstile never passes (tested 2026-12-24, it served the check again and again for 3 minutes).
  // So the scripts get a stand-in `page` that always points at the page of the current
  // connection, and keeps their page.on(...) listeners across reconnects.
  let browser = null;
  let current = null;
  const listeners = [];
  async function attach() {
    for (let i = 0; i < 40 && !browser; i++) {
      if (exited) break;
      browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`).catch(() => null);
      if (!browser) await sleep(500);
    }
    if (!browser) {
      chrome.kill();
      throw new Error(
        'Chrome did not start for automation. Is a Chrome window from an earlier run still open? ' +
          'Close it (it uses scripts/.pw-chrome-profile) and run again.',
      );
    }
    const ctx = browser.contexts()[0];
    current = ctx.pages().find((p) => !p.url().startsWith('chrome')) ?? ctx.pages()[0] ?? (await ctx.newPage());
    for (const [event, fn] of listeners) current.on(event, fn);
  }
  async function detach() {
    const b = browser;
    browser = null;
    current = null;
    await b?.close().catch(() => {}); // only disconnects: Chrome and its tabs stay
  }
  // The tab's title straight from Chrome's debugging port, with no Playwright attached.
  async function tabTitle() {
    try {
      const tabs = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      const tab = tabs.find((t) => t.type === 'page' && /^https?:/.test(t.url));
      return tab ? tab.title : null;
    } catch {
      return null;
    }
  }

  // Let go of Chrome, wait (up to 3 minutes) for Cloudflare's check to go away, attach again.
  async function passCloudflare(log = console.log) {
    log(
      '  ⚠  idealista is showing Cloudflare\'s "Verify you are human" check.\n' +
        '     It often passes by itself in a few seconds; if a box shows, tick it in the Chrome window.',
    );
    await detach();
    let passed = false;
    for (let i = 0; i < 180 && !passed; i++) {
      await sleep(1000);
      const title = await tabTitle();
      passed = title !== null && !CF_TITLE.test(title);
    }
    await sleep(1500); // let the real page finish loading before Playwright looks at it
    await attach();
    if (!passed) throw new Error('Cloudflare\'s "Verify you are human" check did not pass within 3 minutes. Run it again; if it keeps happening, open idealista once in this Chrome window by hand.');
    return true;
  }

  await attach();

  const page = new Proxy(
    {},
    {
      get(_, key) {
        if (key === 'passCloudflare') return passCloudflare;
        if (key === 'on') {
          return (event, fn) => {
            listeners.push([event, fn]);
            current.on(event, fn);
            return page;
          };
        }
        const value = current[key];
        return typeof value === 'function' ? value.bind(current) : value;
      },
    },
  );
  const ctx = {
    cookies: (...a) => browser.contexts()[0].cookies(...a),
    clearCookies: (...a) => browser.contexts()[0].clearCookies(...a),
    // Close Chrome properly, so the profile (and its clearance cookies) is saved.
    async close() {
      try {
        if (!browser) await attach();
        const cdp = await browser.newBrowserCDPSession();
        await cdp.send('Browser.close');
      } catch {
        // already gone
      }
      for (let i = 0; i < 20 && !exited; i++) await sleep(250);
      if (!exited) chrome.kill();
    },
  };
  return { ctx, page };
}

const CF_TITLE = /^(just a moment|un momento|un instant|einen moment|um momento|attendere)/i;

// Is the page a bot check instead of real content? DataDome's slider, or Cloudflare's
// "Performing security verification" / "Verify you are human" page.
async function checkKind(page) {
  if (page.frames().some((f) => /challenges\.cloudflare\.com/.test(f.url()))) return 'cloudflare';
  return page
    .evaluate((cfTitle) => {
      const text = document.body?.innerText || '';
      if (new RegExp(cfTitle, 'i').test(document.title) || document.querySelector('iframe[src*="challenges.cloudflare.com"]') ||
        /performing security verification|verify you are human|verifica (di essere|che sei) (un essere umano|umano)|verificación de seguridad|verifica que eres un ser humano/i.test(text)) {
        return 'cloudflare';
      }
      if (document.querySelector('iframe[src*="captcha"], iframe[src*="geo.captcha-delivery"]') ||
        /scorrere verso destra|slide right|protect your access|proteggere il tuo accesso/i.test(text)) {
        return 'datadome';
      }
      return null;
    }, CF_TITLE.source)
    .catch(() => null);
}

// True while a bot check is in the way. A Cloudflare check is handled here and then: Playwright
// lets go of Chrome until it has passed (see launchBrowser), so this returns false afterwards
// unless it is still there. DataDome's slider is solved by the human with Playwright attached.
export async function isBlocked(page, log) {
  let kind = await checkKind(page);
  if (kind === 'cloudflare' && page.passCloudflare) {
    await page.passCloudflare(log);
    kind = await checkKind(page);
  }
  return kind !== null;
}

// Said once, the first time a check shows.
export const CHECK_PROMPT =
  '  ⚠  idealista is showing a bot check (a slider, or a "Verify you are human" box).\n' +
  '     Solve it in the Chrome window; the script carries on by itself.';

// Open a listing page and wait until its content is there. If a bot check shows, say so once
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
    if (await isBlocked(page, log)) {
      if (!prompted) log(CHECK_PROMPT);
      prompted = true;
    } else if (state.h1 && i > 5 && !(await page.evaluate(() => !!document.querySelector('.main-info__title-minor, .details-property')).catch(() => false))) {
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

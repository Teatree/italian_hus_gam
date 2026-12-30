#!/usr/bin/env node
// Casa Bot: plays today's Guess My Casa house and posts its result to Bluesky.
//
//   node bot/casa-bot.mjs check                 sign-in, AI server and site checks, posts nothing
//   node bot/casa-bot.mjs post --dry-run        build today's post into bot/out/ without posting
//   node bot/casa-bot.mjs post                  post today's house (once per day, see below)
//   node bot/casa-bot.mjs post --day 01_12_26   a given day instead of today (add --force to repost)
//   node bot/casa-bot.mjs post --photo 2         post photo 2 instead of the automatic choice
//   node bot/casa-bot.mjs post --pull            git pull first (the daily timer does this)
//   add --no-notify to skip the Telegram message
//   node bot/casa-bot.mjs dashboard             the stats page, on http://<server>:8790/
//
// Settings live in bot/.env (copy bot/.env.example). The systemd timer from bot/install.sh
// runs `post` every day at 10:05 Kyiv time, right after the game's reset.
//
// What `post` does, in order:
//  1. works out today's house (the game's 10:00 Kyiv day) and stops if it already posted it,
//     if there is no house today, if less than 2 hours of the day are left, or if it already
//     posted this same house under another date (a reused house; --force posts it anyway);
//  2. checks the live site really has that house (so an unpushed house is never advertised);
//  3. plays a few believable games on it (it knows the price) and asks the model on the AI
//     server to pick one and write a line above it. The model never sees the price, and its
//     line is checked for anything money-like before use;
//  4. posts that line, the usual share text (red and green squares, no price) and the day's
//     link, with the first photo that has no Tassos in it (config.json's "tassos" slots and
//     credits.json's swapped ones are never used), then remembers the post in bot/state.json;
//  5. tells the owner on Telegram, through OpenClaw on the same server, what happened:
//     posted (with the link and the photo), skipped (and why) or failed (bot/lib/notify.mjs).

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { countryOf, earlierPost, english, houseId, isLive, isLiveWithRetry, loadHouse, pickPhoto, puzzleDay } from './lib/house.mjs';
import { notify } from './lib/notify.mjs';
import { candidateRuns, describeRun, shareLines } from './lib/run.mjs';
import { chooseAndCaption, stockCaption } from './lib/caption.mjs';
import { createPost, postStats, postWebUrl, profile, signIn, uploadImage } from './lib/bluesky.mjs';
import { classify, printAiServerHelp } from '../scripts/ai-server-help.mjs';

const BOT = dirname(fileURLToPath(import.meta.url));
const REPO = join(BOT, '..');
const STATE = join(BOT, 'state.json');
const OUT = join(BOT, 'out');

// ── Settings ──────────────────────────────────────────────────────────────────────────────
async function loadEnv() {
  const file = join(BOT, '.env');
  if (existsSync(file)) {
    for (const line of (await readFile(file, 'utf8')).split(/\r?\n/)) {
      const m = /^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/.exec(line);
      if (m && !line.trim().startsWith('#') && process.env[m[1]] === undefined) {
        process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
      }
    }
  }
  const e = process.env;
  return {
    handle: e.BSKY_HANDLE || '',
    password: e.BSKY_APP_PASSWORD || '',
    service: e.BSKY_SERVICE || 'https://bsky.social',
    site: e.SITE_URL || 'https://guessmy.casa/',
    ollama: e.OLLAMA_URL || 'http://127.0.0.1:11434',
    model: e.OLLAMA_MODEL || 'hf.co/JonathanColetti/Qwen3.8-27B-Uncensored-GGUF:Q4_K_M',
    analytics:
      e.ANALYTICS_URL ||
      'https://script.google.com/macros/s/AKfycbxUdBfTKaNfAJD2tgT51Mr9UMc4eKzvWEvOIcQEyL1lcuaTmx6C1TRh2wyhg_HmdkfL/exec',
    ref: e.REF || 'casabot',
    port: Number(e.DASHBOARD_PORT || 8790),
    tags: (e.HASHTAGS ?? 'GuessMyCasa').split(/[\s,]+/).filter(Boolean),
  };
}

async function loadState() {
  try {
    return JSON.parse(await readFile(STATE, 'utf8'));
  } catch {
    return { posts: [], skips: [] };
  }
}
const saveState = (s) => writeFile(STATE, JSON.stringify(s, null, 2) + '\n');

const graphemes = (s) => [...new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(s)].length;

// ── Building a post ───────────────────────────────────────────────────────────────────────
async function buildPost(cfg, house, photoN, { log }) {
  const country = countryOf(house.cfg);
  const clue = english(house.cfg.facts?.[0]);
  const runs = candidateRuns(house.cfg.soldPrice, house.slug).map((r) => ({ ...r, description: describeRun(r) }));
  const choice = await chooseAndCaption({
    ollamaUrl: cfg.ollama,
    model: cfg.model,
    clue,
    country: country.name,
    runs,
    seedText: house.slug,
  });
  if (choice.note) log(`  note: ${choice.note}`);
  if (choice.failure) {
    log('  The post still goes out, with a stock line instead of the AI one.');
    printAiServerHelp(choice.failure, { url: cfg.ollama, model: cfg.model, onServer: true }, log);
  }
  const run = runs[choice.pick];

  const shownLink = `${cfg.site.replace(/\/?$/, '/')}?day=${house.slug}`;
  const trackedLink = `${shownLink}&ref=${encodeURIComponent(cfg.ref)}`;
  const tagLine = cfg.tags.map((t) => `#${t}`).join(' ');
  const compose = (caption, withTags) =>
    [caption, '', ...shareLines(run, country.flag), shownLink, ...(withTags && tagLine ? ['', tagLine] : [])].join('\n');
  let text = compose(choice.caption, true);
  if (graphemes(text) > 300) text = compose(choice.caption, false);
  if (graphemes(text) > 300) text = compose(stockCaption(house.slug), false);

  return {
    text,
    links: [{ shown: shownLink, uri: trackedLink }],
    tags: cfg.tags,
    caption: choice.caption,
    captionSource: choice.source,
    worthPosting: choice.post,
    run: { won: run.won, tries: run.tries, closestPercentOff: run.closestPercentOff, description: run.description },
    alt: `House for sale in ${country.name}. Photo ${photoN} of 6. First clue: ${clue}`,
  };
}

// The photo as a JPEG under Bluesky's 1 MB image limit (an animated photo gives its first frame).
async function photoJpeg(path) {
  for (const [width, quality] of [[1600, 82], [1400, 74], [1200, 66]]) {
    const { data, info } = await sharp(path, { pages: 1 })
      .rotate()
      .resize({ width, withoutEnlargement: true })
      .jpeg({ quality, mozjpeg: true })
      .toBuffer({ resolveWithObject: true });
    if (data.length < 950_000) return { bytes: data, width: info.width, height: info.height };
  }
  throw new Error('the photo would not fit under 1 MB');
}

// ── post ──────────────────────────────────────────────────────────────────────────────────
// Every way a run can end goes through `end`, so each one is logged, remembered in
// state.lastRun (shown on the stats page) and, when it matters, sent to the owner on Telegram.
async function cmdPost(args) {
  const cfg = await loadEnv();
  const dryRun = args.includes('--dry-run');
  const force = args.includes('--force');
  const quiet = dryRun || args.includes('--no-notify');
  const dayArg = args.includes('--day') ? args[args.indexOf('--day') + 1] : null;
  const photoArg = args.includes('--photo') ? args[args.indexOf('--photo') + 1] : null;
  const log = (s) => console.log(s);

  const { slug: today, hoursLeft } = puzzleDay();
  const slug = dayArg ?? today;
  log(`Casa Bot · ${slug}${dryRun ? ' · dry run' : ''}`);
  const state = await loadState();

  // retry: a skip the catch-up run should try again (the house isn't live yet).
  async function end(outcome, detail, { tell = true, media = null, retry = false } = {}) {
    log(`  ${detail}`);
    // A catch-up run that ends the same way as the earlier one doesn't message again.
    if (state.lastRun?.slug === slug && state.lastRun.outcome === outcome && state.lastRun.detail === detail) tell = false;
    if (!dryRun) {
      state.lastRun = { at: new Date().toISOString(), slug, outcome, detail, ...(retry ? { retry } : {}) };
      await saveState(state);
    }
    if (tell && !quiet) {
      const head = { posted: '🏠 Casa Bot posted', skipped: '⏭️ Casa Bot skipped today', failed: '⚠️ Casa Bot failed' }[outcome];
      await notify(`${head} (${slug})\n${detail}`, { media, log });
    }
  }

  // The daily timer passes --pull: get the newest houses first. A failed pull is reported but
  // the run goes on with what is here (the live-site check still guards against unpushed houses).
  let pullNote = '';
  if (args.includes('--pull')) {
    try {
      const out = execFileSync('git', ['-C', REPO, 'pull', '--ff-only'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
      log(`  git pull: ${out.trim().split('\n').pop()}`);
    } catch (e) {
      pullNote = `\n(git pull failed: ${String(e.stderr || e.message).trim().split('\n').pop()})`;
      log(`  git pull failed: ${String(e.stderr || e.message).trim()}`);
    }
  }

  if (!force && state.posts.some((p) => p.slug === slug)) return end('skipped', 'Already posted this house. Nothing to do.', { tell: false });
  // The catch-up timer runs this again later in the day. It only carries on when the earlier run
  // could not finish (site unreachable, house not live yet, an error); a decided skip stays quiet.
  const earlier = state.lastRun;
  if (!force && !dayArg && earlier?.slug === slug && earlier.outcome === 'skipped' && !earlier.retry) {
    return log(`  Already decided today: ${earlier.detail}`);
  }
  if (!dayArg && !force && hoursLeft < 2) return end('skipped', `Only ${hoursLeft}h of this puzzle day left.${pullNote}`);

  const house = await loadHouse(REPO, slug);
  if (!house) return end('skipped', `No house in the repo for this day.${pullNote}`);
  // A reused house: its folder was copied from another date, and followers have seen it already.
  const before = force ? null : await earlierPost(REPO, house, state.posts);
  if (before) {
    return end('skipped', `This house was already posted before, on ${before.slug.replace(/_/g, '.')}, so it is not posted again.\n${before.url}${pullNote}`);
  }
  let photo;
  try {
    photo = pickPhoto(house, photoArg);
  } catch (e) {
    return end('failed', e.message);
  }
  if (!photo) return end('skipped', 'Every photo of this house has Tassos in it, so there is nothing to post.');

  if (!args.includes('--skip-live-check')) {
    let live;
    try {
      live = await isLiveWithRetry(cfg.site, slug, { log });
    } catch (e) {
      return end('failed', `Could not reach ${cfg.site} for 5 minutes (${e.cause?.code ?? e.message}), so nothing was posted. It tries again at 12:05 and 15:05 Kyiv time.${pullNote}`);
    }
    if (!live) return end('skipped', `${slug} is not on ${cfg.site} yet (not pushed?), so nothing was posted. It looks again at 12:05 and 15:05.${pullNote}`, { retry: true });
  }

  const post = await buildPost(cfg, house, photo.n, { log });
  const lastSkipped = state.skips.at(-1)?.slug;
  if (!post.worthPosting && !force && lastSkipped !== puzzleDay(new Date(Date.now() - 86_400_000)).slug) {
    if (!dryRun) state.skips.push({ slug, at: new Date().toISOString(), reason: 'model said no' });
    return end('skipped', 'The AI thought today\'s house gives it nothing to say (it never skips two days running).');
  }

  const img = await photoJpeg(photo.path);
  log(`\n----- post (${graphemes(post.text)}/300 characters, caption by ${post.captionSource}) -----\n${post.text}\n-----`);
  log(`  run: ${post.run.description}`);
  log(`  image: ${photo.why}, ${img.width}x${img.height}, ${Math.round(img.bytes.length / 1024)} KB · alt: ${post.alt}`);
  await mkdir(OUT, { recursive: true });
  const jpg = join(OUT, `${slug}.jpg`);
  await writeFile(jpg, img.bytes);

  if (dryRun) {
    await writeFile(join(OUT, `${slug}.txt`), post.text + '\n');
    return log(`\n  dry run: wrote bot/out/${slug}.txt and .jpg. Nothing was posted.`);
  }

  if (!cfg.handle || !cfg.password) throw new Error('BSKY_HANDLE and BSKY_APP_PASSWORD must be set in bot/.env');
  const session = await signIn(cfg.service, cfg.handle, cfg.password);
  const blob = await uploadImage(session, img.bytes);
  const res = await createPost(session, {
    text: post.text,
    links: post.links,
    tags: post.tags,
    image: { blob, alt: post.alt, aspectRatio: { width: img.width, height: img.height } },
  });
  const url = postWebUrl(session.handle, res.uri);
  // A repost (--force) replaces the earlier record of the same day.
  state.posts = state.posts.filter((p) => p.slug !== slug);
  state.posts.push({
    slug,
    houseId: houseId(house.cfg),
    uri: res.uri,
    url,
    postedAt: new Date().toISOString(),
    photo: Number(photo.n),
    text: post.text,
    caption: post.caption,
    captionSource: post.captionSource,
    run: post.run,
  });
  log(`\n  posted: ${url}`);
  await end('posted', `${post.caption}\n${post.run.description}, ${photo.why}\n${url}${pullNote}`, { media: jpg });
}

// ── check ─────────────────────────────────────────────────────────────────────────────────
async function cmdCheck() {
  const cfg = await loadEnv();
  const line = (ok, what, more = '') => console.log(`${ok ? '  ok  ' : '  !!  '}${what}${more ? `  (${more})` : ''}`);
  const { slug, hoursLeft } = puzzleDay();
  line(true, `today's puzzle day is ${slug}`, `${hoursLeft}h left`);
  const house = await loadHouse(REPO, slug);
  line(!!house, house ? `house found: ${english(house.cfg.facts?.[0])}` : 'no house in the repo for today');
  try {
    line(await isLive(cfg.site, slug), `${slug} on the live site`, cfg.site);
  } catch (e) {
    line(false, 'live site check', e.message);
  }
  try {
    const r = await fetch(`${cfg.ollama}/api/tags`, { signal: AbortSignal.timeout(8000) });
    const tags = await r.json();
    const has = (tags.models ?? []).some((m) => m.name === cfg.model);
    line(has, `AI server at ${cfg.ollama}`, has ? `model ${cfg.model}` : `model ${cfg.model} NOT installed`);
    if (!has) printAiServerHelp('no-model', { url: cfg.ollama, model: cfg.model, onServer: true });
  } catch (e) {
    const err = await classify({ error: e, url: cfg.ollama });
    line(false, `AI server at ${cfg.ollama}`, err.message);
    printAiServerHelp(err.kind, { url: cfg.ollama, model: cfg.model, onServer: true });
  }
  if (!cfg.handle || !cfg.password) return line(false, 'Bluesky sign-in', 'set BSKY_HANDLE and BSKY_APP_PASSWORD in bot/.env');
  try {
    const s = await signIn(cfg.service, cfg.handle, cfg.password);
    line(true, `Bluesky sign-in as @${s.handle}`);
  } catch (e) {
    line(false, 'Bluesky sign-in', e.message);
  }
}

// ── dashboard ─────────────────────────────────────────────────────────────────────────────
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

let cache = { at: 0, html: '' };

// The ?ref= codes the game's links carry, in words. casabot = Casa Bot's own Bluesky posts;
// s-... = a player's share through that button (src/game/share.ts).
const SOURCE_NAMES = {
  casabot: 'Casa Bot on Bluesky',
  'casabot-threads': 'Casa Bot on Threads',
  'casabot-ig': 'Casa Bot on Instagram',
  's-copy': 'Players: Copy result',
  's-dc': 'Players: Discord',
  's-tg': 'Players: Telegram',
  's-wa': 'Players: WhatsApp',
  's-x': 'Players: X',
  's-bsky': 'Players: Bluesky',
  's-threads': 'Players: Threads',
  's-more': 'Players: phone share menu',
  '(none)': 'No source (typed in, bookmarks, search, old links)',
};

// When the daily timer fires next, from systemd itself (epoch ms), and whether it is on. If
// systemd can't say (the page is run by hand somewhere else), the next 10:05 Kyiv time is used.
function nextPost() {
  try {
    const out = execFileSync('systemctl', ['--user', 'show', 'casa-bot.timer', '--property=NextElapseUSecRealtime', '--value', '--timestamp=unix'], { encoding: 'utf8' }).trim();
    const active = execFileSync('systemctl', ['--user', 'is-active', 'casa-bot.timer'], { encoding: 'utf8' }).trim() === 'active';
    const sec = Number(out.replace(/^@/, ''));
    if (sec > 0) return { at: sec * 1000, active, from: 'timer' };
  } catch {
    // not under systemd
  }
  // Fallback: the next 10:05 in Kyiv.
  const now = Date.now();
  for (let h = 0; h < 49; h++) {
    const t = new Date(Math.ceil(now / 3_600_000) * 3_600_000 + h * 3_600_000 + 5 * 60_000);
    const hourKyiv = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Kyiv', hour: '2-digit', hour12: false }).format(t)) % 24;
    if (hourKyiv === 10 && t.getTime() > now) return { at: t.getTime(), active: null, from: 'schedule' };
  }
  return null;
}

async function dashboardHtml(cfg) {
  if (Date.now() - cache.at < 5 * 60_000 && cache.html) return cache.html;
  const state = await loadState();
  const posts = [...state.posts].reverse();
  let stats = {};
  let prof = null;
  let clicks = null;
  const notes = [];
  try {
    stats = await postStats(posts.map((p) => p.uri));
  } catch (e) {
    notes.push(`Post counts unavailable: ${e.message}`);
  }
  if (cfg.handle) {
    try {
      prof = await profile(cfg.handle);
    } catch (e) {
      notes.push(`Profile unavailable: ${e.message}`);
    }
  }
  try {
    const r = await fetch(`${cfg.analytics}?action=clicks&ref=${encodeURIComponent(cfg.ref)}`, { signal: AbortSignal.timeout(15000) });
    const j = await r.json();
    if (j.ok) clicks = j;
    else notes.push('Clicks unavailable: the analytics web app has not been updated yet (scripts/apps-script/Code.gs).');
  } catch {
    notes.push('Clicks unavailable: the analytics web app has not been updated yet (scripts/apps-script/Code.gs).');
  }

  let sources = null;
  try {
    const r = await fetch(`${cfg.analytics}?action=sources`, { signal: AbortSignal.timeout(20000) });
    const j = await r.json();
    if (j.ok) sources = j.sources;
  } catch {
    // older sheet script
  }
  if (!sources) notes.push('Where players come from: needs the newest sheet script (scripts/apps-script/Code.gs, deploy a new version).');

  const last = state.lastRun;
  if (last) {
    const when = new Date(last.at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
    notes.unshift(`Last run: ${when}, ${last.outcome} (${last.slug}). ${last.detail.split('\n')[0]}`);
  } else {
    notes.unshift('Last run: none yet. The timer runs at 10:05 Kyiv time.');
  }
  const sum = (k) => posts.reduce((n, p) => n + (stats[p.uri]?.[k] ?? 0), 0);
  const tiles = [
    ['Followers', prof?.followers ?? '–'],
    ['Posts', posts.length],
    ['Likes', sum('likes')],
    ['Reposts', sum('reposts')],
    ['Replies', sum('replies')],
    ['Clicks to the game', clicks?.total ?? '–'],
  ];
  const next = nextPost();
  const lastPost = posts[0];
  const kyiv = (ms) => new Date(ms).toLocaleString('en-GB', { timeZone: 'Europe/Kyiv', weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const networks = [
    {
      name: 'Bluesky',
      who: cfg.handle ? `<a href="https://bsky.app/profile/${esc(cfg.handle)}" target="_blank" rel="noopener">@${esc(cfg.handle)}</a>` : 'no account set',
      next,
      last: lastPost ? `last post ${esc(kyiv(Date.parse(lastPost.postedAt)))}` : 'no post yet',
      funnel: sources?.[cfg.ref] ?? null,
    },
  ];
  const networkCards = networks
    .map((n) => {
      const off = n.next?.active === false;
      const status = off ? '<span class="off">timer is OFF</span>' : '<span class="on">on</span>';
      const count = n.next && !off
        ? `<b class="count" data-at="${n.next.at}">…</b><span class="at">next post ${esc(kyiv(n.next.at))} Kyiv time</span>`
        : '<b class="count">–</b><span class="at">no post scheduled</span>';
      const f = n.funnel;
      const funnel = f ? `<div class="net__funnel">Brought <b>${f.visits}</b> visits · <b>${f.started}</b> started a game · <b>${f.finished}</b> finished · <b>${f.won}</b> won · <b>${f.shared}</b> shared it on</div>` : '';
      return `<div class="net"><div class="net__head"><b>${n.name}</b> ${status}</div><div class="net__who">${n.who} · ${n.last}</div>${count}${funnel}</div>`;
    })
    .join('');
  const rows = posts
    .map((p) => {
      const s = stats[p.uri] ?? {};
      const c = clicks?.byDay?.[p.slug];
      return `<article class="post">
  <img src="/img/${esc(p.slug)}?photo=${esc(p.photo ?? '')}" alt="" loading="lazy">
  <div class="body">
    <div class="top"><b>${esc(p.slug.replace(/_/g, '.'))}</b><span>${esc(new Date(p.postedAt).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }))}</span></div>
    <p>${esc(p.caption)}</p>
    <p class="run">${esc(p.run?.description ?? '')}</p>
    <div class="nums"><span>♥ ${s.likes ?? 0}</span><span>⟲ ${s.reposts ?? 0}</span><span>💬 ${s.replies ?? 0}</span><span>❝ ${s.quotes ?? 0}</span><span>↗ ${c ?? '–'} clicks</span></div>
    <a href="${esc(p.url)}" target="_blank" rel="noopener">Open on Bluesky</a>
  </div>
</article>`;
    })
    .join('\n');
  const sourceRows = sources
    ? Object.entries(sources)
        .sort((a, b) => b[1].visits - a[1].visits)
        .map(([ref, v]) => `<tr><td>${esc(SOURCE_NAMES[ref] ?? ref)}</td><td>${v.visits}</td><td>${v.started}</td><td>${v.finished}</td><td>${v.won}</td><td>${v.shared}</td></tr>`)
        .join('')
    : '';
  const sourcesTable = sourceRows
    ? `<h2>Where players come from</h2><div class="scroll"><table><thead><tr><th>Source</th><th>Visits</th><th>Started</th><th>Finished</th><th>Won</th><th>Shared</th></tr></thead><tbody>${sourceRows}</tbody></table></div><p class="note">Counted from the game's own analytics since tracking began; "shared" means they pressed a share button after their game.</p>`
    : '';
  const skips = state.skips.length
    ? `<p class="note">Skipped days: ${state.skips.map((s) => esc(s.slug)).join(', ')}</p>`
    : '';

  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Casa Bot</title><meta http-equiv="refresh" content="600">
<style>
:root{--bg:#121A26;--surface:#1B2433;--raised:#232E40;--line:#2E3A50;--text:#F1E9DC;--muted:#A9B1BE;--accent:#E8875A}
@media (prefers-color-scheme: light){:root{--bg:#FAF3E6;--surface:#FFFDF8;--raised:#F0E4CF;--line:#E3D3B9;--text:#2B2118;--muted:#6E5A49;--accent:#B44E28}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font:15px/1.45 system-ui,-apple-system,Segoe UI,sans-serif}
main{max-width:760px;margin:0 auto;padding:24px 16px 60px}h1{margin:0 0 4px;font-size:26px}.sub{color:var(--muted);margin:0 0 20px}
.sub a{color:var(--accent)}.tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(110px,1fr));gap:10px;margin-bottom:24px}
.tile{background:var(--surface);border:1px solid var(--line);border-radius:14px;padding:12px}.tile b{display:block;font-size:24px}.tile span{color:var(--muted);font-size:12px;text-transform:uppercase;letter-spacing:.08em}
.post{display:flex;gap:14px;background:var(--surface);border:1px solid var(--line);border-radius:16px;padding:12px;margin-bottom:12px}
.post img{width:120px;height:90px;object-fit:cover;border-radius:10px;flex:none;background:var(--raised)}.body{min-width:0;flex:1}
.top{display:flex;justify-content:space-between;gap:8px;color:var(--muted);font-size:13px}.top b{color:var(--text)}
.post p{margin:6px 0}.run{color:var(--muted);font-size:13px}.nums{display:flex;flex-wrap:wrap;gap:12px;font-size:14px;margin:6px 0}
.post a{color:var(--accent);font-weight:700;text-decoration:none;font-size:14px}.note{color:var(--muted);font-size:13px}
@media (max-width:520px){.post img{width:84px;height:63px}}
.nets{display:grid;gap:10px;margin-bottom:14px}.net{background:var(--surface);border:1px solid var(--line);border-radius:16px;padding:14px 16px;display:grid;grid-template-columns:1fr auto;gap:2px 16px;align-items:center}
.net__head{font-size:17px}.net__head .on{color:#6FCF97;font-size:12px;font-weight:700;margin-left:6px}.net__head .off{color:#E5484D;font-size:12px;font-weight:700;margin-left:6px}
.net__who{grid-column:1;color:var(--muted);font-size:13px}.net__who a{color:var(--accent);text-decoration:none}
.net .count{grid-column:2;grid-row:1;font-size:30px;font-variant-numeric:tabular-nums;color:var(--accent);text-align:right}
.net .at{grid-column:2;grid-row:2;color:var(--muted);font-size:12px;text-align:right}
.net__funnel{grid-column:1/-1;margin-top:8px;padding-top:8px;border-top:1px solid var(--line);font-size:13px;color:var(--muted)}.net__funnel b{color:var(--text)}
h2{font-size:18px;margin:26px 0 8px}.scroll{overflow-x:auto}table{border-collapse:collapse;width:100%;font-size:14px}th,td{text-align:right;padding:7px 8px;border-bottom:1px solid var(--line);white-space:nowrap}th{color:var(--muted);font-size:12px;font-weight:600}th:first-child,td:first-child{text-align:left;white-space:normal}
@media (max-width:520px){.net{grid-template-columns:1fr}.net .count,.net .at{grid-column:1;grid-row:auto;text-align:left}}
</style></head><body><main>
<h1>Casa Bot</h1>
<p class="sub">${cfg.handle ? `<a href="https://bsky.app/profile/${esc(cfg.handle)}" target="_blank" rel="noopener">@${esc(cfg.handle)}</a> · ` : ''}updated ${esc(new Date().toLocaleString('en-GB', { timeStyle: 'short', dateStyle: 'medium' }))}, refreshes every 10 minutes</p>
<section class="nets">${networkCards}</section>
<section class="tiles">${tiles.map(([k, v]) => `<div class="tile"><b>${esc(v)}</b><span>${esc(k)}</span></div>`).join('')}</section>
${notes.map((n) => `<p class="note">${esc(n)}</p>`).join('')}
${rows || '<p class="note">No posts yet. The first one goes out at 10:05 Kyiv time.</p>'}
${sourcesTable}
${skips}
</main>
<script>
{
  const tick = () => {
    for (const el of document.querySelectorAll('.count[data-at]')) {
      const left = Math.max(0, Number(el.dataset.at) - Date.now());
      const s = Math.floor(left / 1000);
      const p = (n) => String(n).padStart(2, '0');
      el.textContent = left === 0 ? 'posting now' : \`\${p(Math.floor(s / 3600))}:\${p(Math.floor((s % 3600) / 60))}:\${p(s % 60)}\`;
    }
  };
  tick();
  setInterval(tick, 1000);
}
</script></body></html>`;
  cache = { at: Date.now(), html };
  return html;
}

async function cmdDashboard(args) {
  const cfg = await loadEnv();
  const port = args.includes('--port') ? Number(args[args.indexOf('--port') + 1]) : cfg.port;
  createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://x');
      const img = /^\/img\/(\d\d_\d\d_\d\d)$/.exec(url.pathname);
      if (img) {
        const house = await loadHouse(REPO, img[1]);
        const posted = (await loadState()).posts.find((p) => p.slug === img[1]);
        const jpg = join(OUT, `${img[1]}.jpg`);
        // The photo that was posted: its slot number, else the JPEG kept from the post.
        const file = (posted?.photo && house?.photos[String(posted.photo)]) || (existsSync(jpg) ? jpg : null);
        if (!file) {
          res.writeHead(404).end();
          return;
        }
        const buf = await sharp(file, { pages: 1 }).resize({ width: 360 }).jpeg({ quality: 70 }).toBuffer();
        res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'no-cache' }).end(buf);
        return;
      }
      if (url.pathname !== '/') {
        res.writeHead(404).end('not found');
        return;
      }
      if (url.searchParams.has('refresh')) cache.at = 0;
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(await dashboardHtml(cfg));
    } catch (e) {
      res.writeHead(500, { 'Content-Type': 'text/plain' }).end(String(e?.stack || e));
    }
  }).listen(port, '0.0.0.0', () => console.log(`Casa Bot dashboard on http://0.0.0.0:${port}/`));
}

// ── main ──────────────────────────────────────────────────────────────────────────────────
const [cmd, ...args] = process.argv.slice(2);
const commands = { post: cmdPost, check: cmdCheck, dashboard: cmdDashboard };
if (!commands[cmd]) {
  console.log('Usage: node bot/casa-bot.mjs check | post [--dry-run] [--day DD_MM_YY] [--force] | dashboard [--port N]');
  process.exit(cmd ? 1 : 0);
}
commands[cmd](args).catch(async (e) => {
  console.error(`Casa Bot failed: ${e.message}`);
  if (cmd === 'post' && !args.includes('--dry-run') && !args.includes('--no-notify')) {
    await notify(`⚠️ Casa Bot failed\n${e.message}\nDetails: journalctl --user -u casa-bot -n 50`).catch(() => {});
  }
  process.exit(1);
});

// Put Tassos into some of a house's photos with Codex, then let the owner pick which to keep.
//
//   node scripts/add-tassos.mjs src/properties/2026_12/08_12_26            # make + pick
//   node scripts/add-tassos.mjs src/properties/2026_12/08_12_26 --only 2   # just photo 2
//   node scripts/add-tassos.mjs src/properties/2026_12/08_12_26 --pick     # open the picker again
//   node scripts/add-tassos.mjs src/properties/2026_12/08_12_26 --dry-run  # show what would be sent
//
// The usual way is 3_add-tassos.bat in the house folder, right after 2_run-fetch.bat.
//
// 1. Which photos: config.json's  "tassos": [1, 2, 3]  (photo slots, like prop_pictures).
// 2. The prompt: the house's own tassos-prompt.txt. If the house has none yet, it is created
//    from scripts/tassos/default-prompt.txt, so you can edit it per house and run again.
// 3. Tassos: TASSOS.png at the repo root (GMC_TASSOS_REF overrides).
// 4. For each photo, Codex edits a copy of it (one picture each; see scripts/tassos/codex.mjs).
//    The result is resized to the photo's own size and kept as a candidate.
// 5. A page opens in your browser: each original next to its Tassos version, with "Swap".
//    Swap puts the Tassos version in as photo-N.png; "Undo" puts the original back.
//    Run convert-images.bat afterwards, as after fetching photos.
//
// Candidates, the originals of swapped photos and a log of each run are kept OUTSIDE the
// house folder, in scripts/.tassos/<house>/ (gitignored): anything named photo-* in a house
// folder, or any .png under src/properties, would end up in the site or get converted.

import { readFile, writeFile, mkdir, readdir, copyFile, unlink } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { createServer as netServer } from 'node:net';
import { spawn } from 'node:child_process';
import { join, dirname, resolve, basename, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { updateCredits, readCredits } from './credits.mjs';
import { serializeConfig } from './translate.mjs';
import { codexVersion, explainFailure, findCodex, loginStatus, runImageEdit, wrapPrompt, CODEX_MODEL, CODEX_EFFORT } from './tassos/codex.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_PROMPT = join(ROOT, 'scripts', 'tassos', 'default-prompt.txt');
const REFERENCE = process.env.GMC_TASSOS_REF || join(ROOT, 'TASSOS.png');
const WORK_ROOT = join(ROOT, 'scripts', '.tassos');
const PROMPT_FILE = 'tassos-prompt.txt';
// How many photos Codex works on at once.
const AT_ONCE = 3;

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const pickOnly = args.includes('--pick');
const onlyArg = args.includes('--only') ? args[args.indexOf('--only') + 1] : null;
const folderArg = args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--only');

function fail(msg) {
  console.error(`\n✖ ${msg}`);
  process.exit(1);
}

const PHOTO_RE = (n) => new RegExp(`^photo-${n}\\.(png|webp|jpe?g|avif)$`, 'i');

async function photoFile(folder, n) {
  const name = (await readdir(folder)).find((f) => PHOTO_RE(n).test(f));
  return name ? join(folder, name) : null;
}

async function loadState(work) {
  try {
    return JSON.parse(await readFile(join(work, 'state.json'), 'utf8'));
  } catch {
    return { slots: {} };
  }
}
const saveState = (work, s) => writeFile(join(work, 'state.json'), JSON.stringify(s, null, 2) + '\n');

// ── Generating ────────────────────────────────────────────────────────────────────────────
async function generate(folder, slug, cfg, slots, work, state) {
  if (!existsSync(REFERENCE)) fail(`The Tassos reference picture is missing: ${REFERENCE}\n  Put TASSOS.png in the repo root (or set GMC_TASSOS_REF).`);

  const promptPath = join(folder, PROMPT_FILE);
  if (!existsSync(promptPath)) {
    await copyFile(DEFAULT_PROMPT, promptPath);
    console.log(`  Made ${slug}/${PROMPT_FILE} from the default prompt. Edit it to change what Tassos does in this house.`);
  }
  const ownPrompt = await readFile(promptPath, 'utf8');
  if (!ownPrompt.trim()) fail(`${slug}/${PROMPT_FILE} is empty.`);

  const codex = findCodex();
  if (!codex && !dryRun) fail('The Codex command was not found. Install it with  npm i -g @openai/codex  and sign in with  codex login .');
  const version = codex ? codexVersion(codex) : 'not installed';
  if (codex && !dryRun) {
    const login = loginStatus(codex);
    if (!/ChatGPT/i.test(login)) {
      fail(`Codex is not signed in with ChatGPT (it says: "${login}").\n  The image tool needs a ChatGPT Plus or Pro sign-in. Run:  codex login`);
    }
  }
  console.log(`  ${version}${CODEX_MODEL ? `, model ${CODEX_MODEL}` : ', model from your Codex settings'} (${CODEX_EFFORT} effort) · reference ${basename(REFERENCE)}`);
  console.log('  Every photo gets its own new Codex session (nothing carried over, nothing saved).');
  console.log(`  Each picture takes a few minutes and uses your Codex allowance (images cost several times a text reply).\n`);

  const jobs = [];
  for (const n of slots) {
    const src = await photoFile(folder, n);
    if (!src) {
      console.log(`  photo-${n}: no photo-${n} in the folder, skipped`);
      continue;
    }
    const meta = await sharp(src).metadata();
    if ((meta.pages ?? 1) > 1) {
      console.log(`  photo-${n}: it's an animated photo, skipped`);
      continue;
    }
    jobs.push({ n, src, width: meta.width, height: meta.height });
  }
  if (!jobs.length) fail('No photo to work on.');

  // A clean work folder per photo, holding exactly what is sent.
  const runId = new Date().toISOString().replace(/[:.]/g, '-');
  const tasks = jobs.map((job) => async () => {
    const dir = join(work, 'runs', `${runId}-photo-${job.n}`);
    await mkdir(dir, { recursive: true });
    const refCopy = join(dir, 'tassos-reference.png');
    const listing = join(dir, `listing-photo-${job.n}.png`);
    await copyFile(REFERENCE, refCopy);
    await sharp(job.src).png().toFile(listing);
    const prompt = wrapPrompt(ownPrompt);
    await writeFile(join(dir, 'prompt.txt'), prompt);
    if (dryRun) {
      console.log(`  photo-${job.n}: would send ${basename(refCopy)} + ${basename(listing)} with ${dir}\\prompt.txt`);
      return;
    }
    console.log(`  photo-${job.n}: Codex is working on it...`);
    const r = await runImageEdit({ codex, workDir: dir, referenceAbs: refCopy, listingAbs: listing, prompt, log: console.log });
    await writeFile(join(dir, 'result.json'), JSON.stringify({ ...r, version, model: CODEX_MODEL || 'default', effort: CODEX_EFFORT }, null, 2));
    if (!r.ok) {
      console.log(`  photo-${job.n}: FAILED after ${r.seconds}s (exit code ${r.exitCode}, session ${r.threadId ?? 'none'})`);
      if (r.message) console.log(`      Codex said: ${r.message.split('\n').join('\n      ')}`);
      for (const f of new Set(r.failures)) console.log(`      ${f}`);
      console.log(`      ${explainFailure(r)}`);
      return;
    }
    // Back to the photo's own size and shape, so it drops in like a fetched photo.
    const candidate = join(work, `candidate-${job.n}.png`);
    const out = await sharp(r.png).metadata();
    await sharp(r.png).resize(job.width, job.height, { fit: 'cover', position: 'centre' }).png().toFile(candidate);
    state.slots[job.n] = {
      candidate: basename(candidate),
      made: new Date().toISOString(),
      seconds: r.seconds,
      codex: version,
      model: CODEX_MODEL || 'default',
      effort: CODEX_EFFORT,
      session: r.threadId,
      generated: r.png,
      generatedSize: `${out.width}x${out.height}`,
      swapped: state.slots[job.n]?.swapped ?? false,
      original: state.slots[job.n]?.original ?? null,
    };
    await saveState(work, state);
    console.log(`  photo-${job.n}: done in ${r.seconds}s, session ${r.threadId} (Codex made ${out.width}x${out.height}, fitted to ${job.width}x${job.height})`);
  });

  for (let i = 0; i < tasks.length; i += AT_ONCE) await Promise.all(tasks.slice(i, i + AT_ONCE).map((t) => t()));
}

// ── Swapping ──────────────────────────────────────────────────────────────────────────────
async function swapIn(folder, cfg, work, state, n) {
  const slot = state.slots[n];
  if (!slot?.candidate) throw new Error(`no Tassos version for photo ${n}`);
  const current = await photoFile(folder, n);
  // Keep the original once, the first time this slot is swapped.
  if (current && !slot.original) {
    const keep = `original-${n}${extname(current)}`;
    await copyFile(current, join(work, keep));
    slot.original = keep;
  }
  if (current) await unlink(current);
  await copyFile(join(work, slot.candidate), join(folder, `photo-${n}.png`));
  slot.swapped = true;
  await saveState(work, state);
  await updateCredits(folder, cfg, { photos: { [n]: { tassos: { added: new Date().toISOString().slice(0, 10), codex: slot.codex } } } });
}

async function undo(folder, cfg, work, state, n) {
  const slot = state.slots[n];
  if (!slot?.original) throw new Error(`no original kept for photo ${n}`);
  const current = await photoFile(folder, n);
  if (current) await unlink(current);
  await copyFile(join(work, slot.original), join(folder, `photo-${n}${extname(slot.original)}`));
  slot.swapped = false;
  await saveState(work, state);
  const credits = await readCredits(folder);
  if (credits?.photos?.[n]?.tassos) {
    delete credits.photos[n].tassos;
    await writeFile(join(folder, 'credits.json'), JSON.stringify(credits, null, 2) + '\n');
  }
}

// ── The picker page ───────────────────────────────────────────────────────────────────────
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function pageHtml(slug, slots, state) {
  const cards = slots
    .map((n) => {
      const s = state.slots[n];
      if (!s?.candidate) {
        return `<section class="card"><h2>Photo ${n}</h2><p class="muted">No Tassos version (it failed or was skipped). Run the .bat again with --only ${n}.</p></section>`;
      }
      return `<section class="card" id="slot-${n}">
  <div class="head"><h2>Photo ${n}</h2><span class="state">${s.swapped ? 'Tassos is in' : 'Original in use'}</span></div>
  <div class="pair">
    <figure><img src="/img/original/${n}?v=${Date.parse(s.made)}" alt="Photo ${n} as it is now in the house" loading="lazy"><figcaption>In the house now</figcaption></figure>
    <figure><img src="/img/candidate/${n}?v=${Date.parse(s.made)}" alt="Photo ${n} with Tassos" loading="lazy"><figcaption>With Tassos</figcaption></figure>
  </div>
  <div class="acts">
    <button class="swap" data-n="${n}" ${s.swapped ? 'hidden' : ''}>Swap</button>
    <button class="undo" data-n="${n}" ${s.swapped && s.original ? '' : 'hidden'}>Undo, put the original back</button>
  </div>
</section>`;
    })
    .join('\n');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Tassos · ${esc(slug)}</title>
<style>
:root{color-scheme:dark;--bg:#121A26;--surface:#1B2433;--raised:#232E40;--line:#2E3A50;--text:#F1E9DC;--muted:#A9B1BE;--accent:#E8875A;--ok:#6FCF97}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font:15px/1.5 system-ui,Segoe UI,sans-serif}
main{max-width:1200px;margin:0 auto;padding:24px 16px 80px}h1{margin:0 0 4px;font-size:26px}.muted{color:var(--muted)}
.card{background:var(--surface);border:1px solid var(--line);border-radius:16px;padding:16px;margin-top:18px}
.head{display:flex;justify-content:space-between;align-items:baseline;gap:12px}.head h2{margin:0;font-size:20px}.state{color:var(--muted);font-weight:700}
.pair{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:12px}@media(max-width:760px){.pair{grid-template-columns:1fr}}
figure{margin:0}figure img{width:100%;display:block;border-radius:10px;background:var(--raised);cursor:zoom-in}figcaption{color:var(--muted);font-size:13px;margin-top:4px}
.acts{display:flex;gap:10px;margin-top:12px}button{font:700 15px system-ui;border:0;border-radius:999px;padding:12px 22px;cursor:pointer}
.swap{background:var(--accent);color:#1A120C}.undo{background:var(--raised);color:var(--text)}.finish{background:var(--ok);color:#0D2016}
button[hidden]{display:none}.bar{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap}
.big{position:fixed;inset:0;background:rgba(0,0,0,.9);display:none;align-items:center;justify-content:center;cursor:zoom-out;z-index:9}.big img{max-width:96vw;max-height:94vh}
</style></head><body><main>
<div class="bar"><div><h1>Tassos for ${esc(slug)}</h1><p class="muted">Swap puts the Tassos version in as photo-N.png. Undo puts the original back. Nothing changes until you press a button.</p></div>
<button class="finish" id="finish">Done</button></div>
${cards}
<p class="muted" id="bye" hidden>Done. You can close this tab. Next: run convert-images.bat to turn the swapped photos into webp.</p>
</main><div class="big" id="big"><img alt=""></div>
<script>
{
  const post = (url) => fetch(url, { method: 'POST' }).then(async (r) => { if (!r.ok) throw new Error(await r.text()); return r.json(); });
  const refresh = (n, swapped, canUndo) => {
    const card = document.getElementById('slot-' + n);
    card.querySelector('.swap').hidden = swapped;
    card.querySelector('.undo').hidden = !(swapped && canUndo);
    card.querySelector('.state').textContent = swapped ? 'Tassos is in' : 'Original in use';
    const img = card.querySelector('img');
    img.src = '/img/original/' + n + '?t=' + Date.now();
  };
  document.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (b && (b.classList.contains('swap') || b.classList.contains('undo'))) {
      b.disabled = true;
      try {
        const r = await post('/' + (b.classList.contains('swap') ? 'swap' : 'undo') + '/' + b.dataset.n);
        refresh(b.dataset.n, r.swapped, r.canUndo);
      } catch (err) { alert(err.message); }
      b.disabled = false;
      return;
    }
    if (b && b.id === 'finish') {
      await post('/finish').catch(() => {});
      document.querySelectorAll('.card').forEach((c) => (c.style.opacity = 0.5));
      document.getElementById('bye').hidden = false;
      b.disabled = true;
      return;
    }
    const img = e.target.closest('figure img');
    const big = document.getElementById('big');
    if (img) { big.querySelector('img').src = img.src; big.style.display = 'flex'; }
    else if (e.target.closest('#big')) big.style.display = 'none';
  });
}
</script></body></html>`;
}

function freePort() {
  return new Promise((res, rej) => {
    const s = netServer();
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => res(port));
    });
    s.on('error', rej);
  });
}

async function picker(folder, slug, cfg, slots, work, state) {
  const shown = slots.filter((n) => state.slots[n]);
  if (!shown.length) {
    console.log('\n  Nothing to pick: no Tassos version was made.');
    return;
  }
  const port = await freePort();
  let finish;
  const finished = new Promise((r) => (finish = r));
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://x');
      let m;
      if (req.method === 'GET' && url.pathname === '/') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(pageHtml(slug, slots, state));
        return;
      }
      if (req.method === 'GET' && (m = /^\/img\/(original|candidate)\/(\d+)$/.exec(url.pathname))) {
        const n = m[2];
        const file = m[1] === 'candidate' ? join(work, state.slots[n]?.candidate ?? '') : await photoFile(folder, n);
        if (!file || !existsSync(file)) {
          res.writeHead(404).end();
          return;
        }
        const jpg = await sharp(file, { pages: 1 }).jpeg({ quality: 88 }).toBuffer();
        res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'no-store' }).end(jpg);
        return;
      }
      if (req.method === 'POST' && (m = /^\/(swap|undo)\/(\d+)$/.exec(url.pathname))) {
        const n = m[2];
        if (m[1] === 'swap') await swapIn(folder, cfg, work, state, n);
        else await undo(folder, cfg, work, state, n);
        const s = state.slots[n];
        console.log(`  photo-${n}: ${s.swapped ? 'swapped, Tassos is in' : 'original put back'}`);
        res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ swapped: s.swapped, canUndo: !!s.original }));
        return;
      }
      if (req.method === 'POST' && url.pathname === '/finish') {
        res.writeHead(200, { 'Content-Type': 'application/json' }).end('{}');
        finish();
        return;
      }
      res.writeHead(404).end();
    } catch (e) {
      res.writeHead(500, { 'Content-Type': 'text/plain' }).end(e.message);
    }
  });
  await new Promise((r) => server.listen(port, '127.0.0.1', r));
  const url = `http://127.0.0.1:${port}/`;
  console.log(`\n  Pick in your browser: ${url}`);
  console.log('  (If it did not open, paste that address into a browser.) Press Done there when finished.');
  if (!process.env.GMC_NO_BROWSER) spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore' }).unref();
  await finished;
  server.close();
  const swapped = shown.filter((n) => state.slots[n].swapped);
  console.log(`\n  Done. ${swapped.length ? `Tassos is in photo ${swapped.join(', ')}.` : 'No photo was swapped.'}`);
  if (swapped.length) console.log('  Next: run convert-images.bat (from the repo root) to turn photo-N.png into webp.');
}

// ── main ──────────────────────────────────────────────────────────────────────────────────
async function main() {
  if (!folderArg) fail('Usage: node scripts/add-tassos.mjs <property-folder> [--only 1,3] [--pick] [--dry-run]');
  const folder = resolve(folderArg.replace(/"/g, '').trim());
  const slug = basename(folder);
  let cfg;
  try {
    cfg = JSON.parse(await readFile(join(folder, 'config.json'), 'utf8'));
  } catch (e) {
    fail(`Could not read ${slug}/config.json (${e.message}).`);
  }

  // Which photos: --only wins, then config.json's "tassos".
  let slots = onlyArg ? onlyArg.split(/[,\s]+/) : Array.isArray(cfg.tassos) ? cfg.tassos.map(String) : null;
  if (!slots) {
    cfg.tassos = [];
    await writeFile(join(folder, 'config.json'), serializeConfig(cfg));
    fail(
      `${slug}/config.json does not say which photos get Tassos. I added an empty  "tassos": []  line:\n` +
        '  put the photo numbers in it, e.g.  "tassos": [1, 3] , save, and run this again.',
    );
  }
  slots = [...new Set(slots.map((s) => s.trim()).filter((s) => /^[1-9]$/.test(s)))];
  if (!slots.length) fail(`${slug}: "tassos" is empty. Put the photo numbers in it, e.g.  "tassos": [1, 3] .`);

  const work = join(WORK_ROOT, slug);
  await mkdir(work, { recursive: true });
  const state = await loadState(work);
  console.log(`${slug}: Tassos for photo ${slots.join(', ')}${dryRun ? '  (dry run, nothing is sent)' : ''}\n`);

  if (!pickOnly) await generate(folder, slug, cfg, slots, work, state);
  if (dryRun) {
    console.log('\n  Dry run: the prompts are in scripts/.tassos/' + slug + '/runs/. Nothing was sent to Codex.');
    return;
  }
  // Show every photo that has a Tassos version, not only the ones made this time.
  const all = [...new Set([...slots, ...Object.keys(state.slots)])].sort((a, b) => a - b);
  await picker(folder, slug, cfg, all, work, state);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});


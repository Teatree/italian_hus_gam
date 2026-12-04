// Running one Codex image edit and getting the picture back.
//
// Codex has a built-in image tool (`image_gen.imagegen`, the gpt-image-2 model) that a ChatGPT
// sign-in can use; an API key or the Free plan doesn't get it. `codex exec` runs one turn with
// no human in the loop. Two things about it shape this file (researched on codex-cli 0.148.0):
//  - the picture never appears in the --json output. Codex itself saves every generated image
//    to  %USERPROFILE%\.codex\generated_images\<thread id>\<call id>.png  and the thread id is in
//    the first JSON line ("thread.started"), so that folder is where we look;
//  - a failed image call does not fail the run (exit code 0). The only sure sign of failure is
//    that no PNG appeared; the model's last message (-o) usually says why.
//
// What goes to OpenAI: the prompt text, the Tassos reference picture and the one listing photo.
// Nothing else from the repo: Codex runs inside an empty work folder outside it.

import { spawn, spawnSync, execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readdir, stat, readFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { homedir } from 'node:os';

export const CODEX_HOME = process.env.CODEX_HOME || join(homedir(), '.codex');
export const GENERATED = join(CODEX_HOME, 'generated_images');

// The picture is always gpt-image-2; the chat model is what looks at the room and writes the
// scene for it, so a better one gives better scenes. codex-cli 0.148 knows, best first:
// gpt-5.6-sol (frontier), gpt-5.6-terra (balanced), gpt-5.6-luna (fast). Started on luna at low
// effort; moved one step up to terra at medium (2026-12-04) because some scenes were weak.
// The model in your Codex settings (gpt-6-astra) needs a newer CLI.
// GMC_CODEX_MODEL ("" = your settings) and GMC_CODEX_EFFORT override.
export const CODEX_MODEL = process.env.GMC_CODEX_MODEL ?? 'gpt-5.6-terra';
export const CODEX_EFFORT = process.env.GMC_CODEX_EFFORT || 'medium';
const TIMEOUT_MS = 12 * 60_000;

// codex.js next to the `codex` command, so Node runs it directly (no .cmd shim, no shell
// quoting). GMC_CODEX_JS overrides.
export function findCodex() {
  if (process.env.GMC_CODEX_JS) return { cmd: process.execPath, pre: [process.env.GMC_CODEX_JS] };
  try {
    const where = execFileSync('where', ['codex'], { encoding: 'utf8' }).split(/\r?\n/).filter(Boolean);
    for (const p of where) {
      const js = join(dirname(p), 'node_modules', '@openai', 'codex', 'bin', 'codex.js');
      if (existsSync(js)) return { cmd: process.execPath, pre: [js] };
    }
  } catch {
    // not on PATH
  }
  return null;
}

export function codexVersion(codex) {
  try {
    return execFileSync(codex.cmd, [...codex.pre, '--version'], { encoding: 'utf8' }).trim();
  } catch {
    return 'unknown';
  }
}

// "Logged in using ChatGPT" is the only sign-in that has the image tool.
// (Codex prints this on stderr, so both streams are read.)
export function loginStatus(codex) {
  const r = spawnSync(codex.cmd, [...codex.pre, 'login', 'status'], { encoding: 'utf8', windowsHide: true });
  return `${r.stdout ?? ''}${r.stderr ?? ''}`.trim() || String(r.error?.message ?? '');
}

async function newestPng(dir) {
  try {
    const files = (await readdir(dir)).filter((f) => f.toLowerCase().endsWith('.png'));
    let best = null;
    for (const f of files) {
      const s = await stat(join(dir, f));
      if (!best || s.mtimeMs > best.mtime) best = { path: join(dir, f), mtime: s.mtimeMs };
    }
    return best?.path ?? null;
  } catch {
    return null;
  }
}

// Every PNG under generated_images, for the before/after fallback.
async function allGenerated() {
  const out = new Map();
  try {
    for (const thread of await readdir(GENERATED)) {
      const dir = join(GENERATED, thread);
      try {
        for (const f of await readdir(dir)) if (f.toLowerCase().endsWith('.png')) out.set(join(dir, f), true);
      } catch {
        // not a folder
      }
    }
  } catch {
    // no images generated yet on this machine
  }
  return out;
}

// The instructions around the owner's prompt: call the tool once, with both pictures, in the
// order the owner's prompt names them, and touch nothing else.
//
// The pictures reach the tool as the two images attached to the message (--image), through
// num_last_images_to_include, NOT as file paths: with paths the tool reads the files through
// Codex's Windows sandbox, which failed from a .bat window ("windows sandbox failed: setup
// refresh had errors", 2026-12-04). Attached images skip the disk entirely. They are only
// downscaled above 2048 px, and our pictures are about 1500 px wide.
export function wrapPrompt(ownPrompt) {
  return [
    'Call the image_gen.imagegen tool exactly once.',
    'Pass num_last_images_to_include = 2, so it uses the two pictures attached to this message, and do not pass referenced_image_paths.',
    'The first attached picture (1) is the reference image of the character Tassos, the second (2) is the real estate listing photo to edit.',
    'The result must be picture (2), edited: same room, same framing, same aspect ratio.',
    '',
    // Like ChatGPT does: the chat model looks at both pictures and writes its own concrete prompt.
    // Passing the brief word for word got refused ("sexual-content classification", 2026-12-04):
    // words like "private" and "walked in on him", next to a shirtless man in a bedroom, read as
    // intimate to the image filter although nothing of the kind is meant.
    'Before calling the tool, look at both pictures and write the tool\'s prompt yourself, following the brief below:',
    '- First decide one concrete, ordinary-but-odd thing Tassos is doing in THIS room with what is really in it, and describe it plainly (where he stands, his pose, his hands, his face, where he looks).',
    '- Describe him neutrally as "the middle-aged man from the first picture, in the same dark shorts, bare-chested exactly as in the reference". Never call the scene private, intimate, revealing or suggestive, and do not use the words "private", "undressed" or "walked in on".',
    '- In a bedroom or bathroom he stands or kneels beside the furniture doing a mundane task (inspecting, measuring, fixing, tidying, eating); he is never in, on or under the bed, bath or shower.',
    '- Keep every other rule of the brief: likeness, expression, real physics, matching light and shadows, nothing else in the room changed, same framing, text and watermarks kept.',
    'Do not run shell commands or Python, do not copy, move or open files, do not retry or make a second picture.',
    'When the tool has finished, reply with only the saved file path from its output, or "FAILED: <the reason>".',
    '',
    '--- brief ---',
    ownPrompt.trim(),
  ].join('\n');
}

// Codex sometimes wraps the server's error JSON inside its own message: show just the words.
function plain(message) {
  try {
    const j = JSON.parse(message);
    return j.error?.message || j.message || message;
  } catch {
    return message;
  }
}

// Run one edit. Resolves to { ok, png, threadId, message, exitCode, seconds, stderrTail }.
export async function runImageEdit({ codex, workDir, referenceAbs, listingAbs, prompt, log = () => {} }) {
  const before = await allGenerated();
  const lastMessage = join(workDir, 'last-message.txt');
  const args = [
    ...codex.pre,
    'exec',
    '--json',
    '--ephemeral',
    '--skip-git-repo-check',
    '--color', 'never',
    '-C', workDir,
    '-s', 'workspace-write',
    '-c', `model_reasoning_effort="${CODEX_EFFORT}"`,
    ...(CODEX_MODEL ? ['-m', CODEX_MODEL] : []),
    '-o', lastMessage,
    // One --image with both, comma-separated: the flag is greedy, and the prompt goes on stdin.
    '--image', `${referenceAbs},${listingAbs}`,
  ];
  const started = Date.now();
  let threadId = null;
  const failures = [];
  let stderr = '';

  const exitCode = await new Promise((resolve) => {
    const child = spawn(codex.cmd, args, { cwd: workDir, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    const timer = setTimeout(() => {
      failures.push(`no answer after ${TIMEOUT_MS / 60000} minutes`);
      child.kill();
    }, TIMEOUT_MS);
    let buf = '';
    child.stdout.on('data', (d) => {
      buf += d;
      let nl;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (!line.startsWith('{')) continue;
        try {
          const ev = JSON.parse(line);
          if (ev.type === 'thread.started' && ev.thread_id) threadId = ev.thread_id;
          if (ev.type === 'turn.failed') failures.push(plain(ev.error?.message || 'turn failed'));
          if (ev.type === 'error' && ev.message) failures.push(plain(ev.message));
          if (ev.type === 'item.completed' && ev.item?.type === 'error' && ev.item.message) log(`    codex: ${ev.item.message}`);
        } catch {
          // not an event line
        }
      }
    });
    child.stderr.on('data', (d) => {
      stderr = (stderr + d).slice(-4000);
    });
    child.on('error', (e) => {
      failures.push(e.message);
      clearTimeout(timer);
      resolve(-1);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve(code ?? -1);
    });
    child.stdin.end(prompt);
  });

  let png = threadId ? await newestPng(join(GENERATED, threadId)) : null;
  if (!png) {
    // Fallback: whatever PNG appeared anywhere in generated_images during this run.
    const after = await allGenerated();
    const fresh = [...after.keys()].filter((p) => !before.has(p));
    if (fresh.length === 1) png = fresh[0];
  }
  const message = existsSync(lastMessage) ? (await readFile(lastMessage, 'utf8')).trim() : '';
  return {
    ok: !!png,
    png,
    threadId,
    message,
    failures,
    exitCode,
    seconds: Math.round((Date.now() - started) / 1000),
    stderrTail: stderr.trim().split(/\r?\n/).slice(-6).join('\n'),
  };
}

// What to tell the owner when no picture came back.
export function explainFailure(result) {
  const text = [result.message, ...result.failures, result.stderrTail].join('\n');
  if (/usage limit|rate limit|limit_id|You've hit/i.test(text)) {
    return 'Your Codex usage limit is used up for now. Check https://chatgpt.com/codex/settings/usage and run this again later.';
  }
  if (/not logged in|401|unauthori[sz]ed|login/i.test(text)) {
    return 'Codex is not signed in. In a terminal run:  codex login   and choose "Sign in with ChatGPT".';
  }
  if (/sandbox failed|unable to read (the )?referenced image/i.test(text)) {
    return 'Codex\'s Windows sandbox could not read the pictures. Run it again; if it keeps failing, run  codex  once in a terminal so it can finish setting up its sandbox.';
  }
  if (/requires a newer version of Codex/i.test(text)) {
    return 'That model needs a newer Codex. Either update it:  npm i -g @openai/codex@latest , or pick an older model by setting GMC_CODEX_MODEL (for example gpt-5.6-luna).';
  }
  if (/model .*(not|unsupported|unknown)|does not exist|not supported/i.test(text)) {
    return 'Codex did not accept the model. Set GMC_CODEX_MODEL to one from  codex debug models  (for example gpt-5.6-luna) and run again.';
  }
  if (/can't generate|cannot generate|unable to generate|no image tool|OPENAI_API_KEY/i.test(text)) {
    return 'Codex has no image tool on this sign-in. It needs a ChatGPT Plus or Pro sign-in (not an API key): run  codex login .';
  }
  if (/safety|policy|refus|not allowed|moderation/i.test(text)) {
    return 'The image service refused this picture. Tassos is shirtless in the reference, so bedrooms and bathrooms trip its filter most easily: give him a plainly ordinary task for this room in tassos-prompt.txt (not in or on the bed), or pick another photo. Retrying sometimes works too.';
  }
  return 'No picture came back. The details above (Codex\'s last message, exit code) say why; running it again often works.';
}

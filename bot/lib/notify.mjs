// Telegram messages to the owner after every run, through OpenClaw on the same server.
//
// OpenClaw's gateway already has a Telegram bot paired with the owner, so Casa Bot borrows its
// command line instead of keeping a bot token of its own:
//   openclaw message send --channel telegram --target <chat id> --message <text> [--media <file>]
// Settings in bot/.env:
//   NOTIFY_TELEGRAM=<chat id>     the owner's Telegram chat id (empty or unset = no messages)
//   OPENCLAW_NODE, OPENCLAW_JS    how to run OpenClaw (defaults: the paths its own service uses)
// A message that can't be sent is logged and otherwise ignored: a notification must never stop
// or fail a post.

import { spawn } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';

function openclawCommand() {
  const node = process.env.OPENCLAW_NODE || join(homedir(), '.local/opt/node-v24.22.1/bin/node');
  const js = process.env.OPENCLAW_JS || join(homedir(), '.npm-global/lib/node_modules/openclaw/dist/index.js');
  if (!existsSync(js)) return null;
  return { cmd: existsSync(node) ? node : process.execPath, pre: [js] };
}

// OpenClaw only attaches files from its own folders ("Local media path is not under an allowed
// directory"), so the picture is copied into its agent workspace first.
const MEDIA_DIR = process.env.OPENCLAW_MEDIA_DIR || join(homedir(), '.openclaw', 'workspace', 'casa-bot');

export async function notify(text, { media = null, log = console.log } = {}) {
  const target = process.env.NOTIFY_TELEGRAM;
  if (!target) return false;
  const oc = openclawCommand();
  if (!oc) {
    log('  (no Telegram message: OpenClaw was not found; set OPENCLAW_JS in bot/.env)');
    return false;
  }
  let attach = null;
  if (media && existsSync(media)) {
    try {
      mkdirSync(MEDIA_DIR, { recursive: true });
      attach = join(MEDIA_DIR, basename(media));
      copyFileSync(media, attach);
    } catch {
      attach = null;
    }
  }
  if (attach && (await send(oc, target, text, attach, log))) return true;
  // Text only: no picture, or the picture was refused.
  return send(oc, target, text, null, log);
}

function send(oc, target, text, media, log) {
  const args = [...oc.pre, 'message', 'send', '--channel', 'telegram', '--target', target, '--message', text];
  if (media) args.push('--media', media);
  return new Promise((resolve) => {
    const child = spawn(oc.cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    let err = '';
    child.stderr.on('data', (d) => (err = (err + d).slice(-600)));
    const timer = setTimeout(() => child.kill(), 60_000);
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) log('  Telegram message sent.');
      else log(`  (Telegram message failed, exit ${code}: ${err.trim().split('\n').pop()})`);
      resolve(code === 0);
    });
    child.on('error', (e) => {
      clearTimeout(timer);
      log(`  (Telegram message failed: ${e.message})`);
      resolve(false);
    });
  });
}

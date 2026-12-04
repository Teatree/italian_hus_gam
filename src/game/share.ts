import type { Guess, Verdict } from '../types';
import { DEFAULT_SHARE_FLAG } from '../admin';
import { strings, type Lang, currentLang } from '../i18n';

const WRONG = '🟥';
const WIN = '🟩';
const UNUSED = '⬜';

export function buildEmojiGrid(guesses: Guess[], maxTries: number): string {
  const cells: string[] = [];
  for (let i = 0; i < maxTries; i++) {
    const g = guesses[i];
    if (!g) cells.push(UNUSED);
    else if (g.direction === 'correct') cells.push(WIN);
    else cells.push(WRONG);
  }
  return cells.join(' ');
}

// ── Where a result can go ───────────────────────────────────────────────────────────────────
// Each target gets the text in the shape that place handles best. The verdict is the one part
// that needs care: it is an opinion of the price, so it must be hidden from whoever reads the
// share before playing. Discord and Telegram hide text between ||…|| (a spoiler you tap to
// read), so those two carry it. The plain "Copy result" carries it the same way (the owner's
// choice: most copies get pasted into Discord). The other platforms can't hide text, so they
// leave it out.
export type ShareTarget = 'copy' | 'discord' | 'telegram' | 'whatsapp' | 'x' | 'bluesky' | 'threads' | 'native';

export interface ShareTargetInfo {
  // The name shown to players ("Share on X").
  name: string;
  // How the text leaves the page: copied to the clipboard, opened in the platform's own
  // compose screen, or handed to the phone's share sheet.
  via: 'clipboard' | 'link' | 'sheet';
  // Whether the platform can hide the verdict behind a spoiler.
  spoiler: boolean;
  // Added to the shared link as ?ref=, so visits it brings are counted per app
  // (src/game/ref.ts; the analytics sheet groups them, scripts/apps-script/Code.gs).
  ref: string;
}

export const SHARE_TARGETS: Record<ShareTarget, ShareTargetInfo> = {
  copy: { name: '', via: 'clipboard', spoiler: true, ref: 's-copy' },
  discord: { name: 'Discord', via: 'clipboard', spoiler: true, ref: 's-dc' },
  telegram: { name: 'Telegram', via: 'link', spoiler: true, ref: 's-tg' },
  whatsapp: { name: 'WhatsApp', via: 'link', spoiler: false, ref: 's-wa' },
  x: { name: 'X', via: 'link', spoiler: false, ref: 's-x' },
  bluesky: { name: 'Bluesky', via: 'link', spoiler: false, ref: 's-bsky' },
  threads: { name: 'Threads', via: 'link', spoiler: false, ref: 's-threads' },
  native: { name: '', via: 'sheet', spoiler: false, ref: 's-more' },
};

export interface ShareInput {
  title: string;
  guesses: Guess[];
  maxTries: number;
  url: string;
  closestPercentOff: number;
  flag?: string;
  verdict?: Verdict | null;
  lang?: Lang;
}

// The lines of a share, without the link:
//   Guess My Casa 🇮🇹
//   🇮🇹 🟥 🟥 🟩 ⬜ ⬜ ⬜
//   🎯 I was 4% off
//   🧾 My verdict: ||STEAL 🤑||     (only where the platform can hide it)
function shareLines(input: ShareInput, withVerdict: boolean): string[] {
  const t = strings(input.lang ?? currentLang());
  const flag = input.flag ?? DEFAULT_SHARE_FLAG;
  const won = input.guesses.some((g) => g.direction === 'correct');
  let result: string;
  if (!won) result = t.shareLoss;
  else if (input.closestPercentOff === 0) result = t.shareExact;
  else result = t.shareOff(input.closestPercentOff);

  const lines = [`${input.title} ${flag}`, `${flag} ${buildEmojiGrid(input.guesses, input.maxTries)}`, result];
  if (withVerdict && input.verdict) {
    const word = { steal: t.shareSteal, fair: t.shareFair, ripoff: t.shareRipoff }[input.verdict];
    lines.push(`🧾 ${t.shareVerdict} ||${word}||`);
  }
  return lines;
}

// The full text for a target, link included.
export function buildShareText(input: ShareInput, target: ShareTarget = 'copy'): string {
  const info = SHARE_TARGETS[target];
  return [...shareLines(input, info.spoiler), input.url].join('\n');
}

// The address that opens a platform's compose screen with the share filled in, for the
// targets that have one. Telegram takes the link apart from the text and shows it first.
export function shareLink(input: ShareInput, target: ShareTarget): string | null {
  const text = encodeURIComponent(buildShareText(input, target));
  switch (target) {
    case 'telegram': {
      const body = encodeURIComponent(shareLines(input, true).join('\n'));
      return `https://t.me/share/url?url=${encodeURIComponent(input.url)}&text=${body}`;
    }
    case 'whatsapp':
      return `https://wa.me/?text=${text}`;
    case 'x':
      return `https://x.com/intent/post?text=${text}`;
    case 'bluesky':
      return `https://bsky.app/intent/compose?text=${text}`;
    case 'threads':
      return `https://www.threads.com/intent/post?text=${text}`;
    default:
      return null;
  }
}

export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through to the legacy path
  }
  try {
    const el = document.createElement('textarea');
    el.value = text;
    el.style.position = 'fixed';
    el.style.opacity = '0';
    document.body.appendChild(el);
    el.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(el);
    return ok;
  } catch {
    return false;
  }
}

import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { formatCount, formatEuro } from '../game/format';
import { SHARE_TARGETS, type ShareTarget } from '../game/share';
import { VERDICT_ORDER, percentages, type Tally } from '../game/verdicts';
import { useI18n } from '../i18n';
import { prefersReducedMotion } from '../lib/motion';
import type { Verdict } from '../types';
import {
  BlueskyIcon,
  CheckIcon,
  CopyIcon,
  DiscordIcon,
  MoreIcon,
  ScaleIcon,
  TagIcon,
  TelegramIcon,
  ThreadsIcon,
  WarningIcon,
  WhatsAppIcon,
  XIcon,
} from './Icons';
import { Countdown } from './Countdown';

// What the verdict poll knows about the other players' votes.
//  loading: asked, no answer yet · ready: the split as the page loaded it · none: unavailable
export type TallyState = { state: 'loading' } | { state: 'ready'; tally: Tally } | { state: 'none' };

interface ResultCardProps {
  outcome: 'win' | 'exact' | 'loss';
  soldPrice: number;
  // The line under the price ("You were 3% off · solved on try 4").
  summary: string;
  propertyUrl: string;
  // True when the game ended a moment ago in this session: the card rises, the title stamps
  // in and the price counts up. False for a finished game restored from storage — it simply
  // appears in its final state, with no entrance and no count-up.
  live: boolean;
  // The price verdict poll, on houses that ask for it (null = this house doesn't).
  poll: {
    verdict: Verdict | null;
    // The player has picked a verdict at least once: the split is shown from then on.
    seen: boolean;
    tally: TallyState;
    onToggle: (verdict: Verdict) => void;
  } | null;
  // Which share button shows "Copied!" right now (null = none).
  copied: ShareTarget | null;
  onShare: (target: ShareTarget) => void;
  // Epoch ms of the next reset; null on a past-day link, where the countdown is left out.
  nextResetMs: number | null;
}

// Counts from €0 up to `to` over `ms` (easeOutCubic), starting `delay` ms from now, in €1,000
// steps, and lands exactly on the price. Returns the value to show.
function useCountUp(to: number, enabled: boolean, ms = 900, delay = 200): number {
  const [value, setValue] = useState(enabled ? 0 : to);
  useEffect(() => {
    if (!enabled) return;
    let raf = 0;
    const t0 = performance.now() + delay;
    const step = (now: number) => {
      const t = Math.min(1, Math.max(0, (now - t0) / ms));
      const eased = 1 - Math.pow(1 - t, 3);
      if (t < 1) {
        setValue(Math.round((to * eased) / 1000) * 1000);
        raf = requestAnimationFrame(step);
      } else {
        setValue(to);
      }
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [to, enabled, ms, delay]);
  return value;
}

const VERDICT_ICON: Record<Verdict, ReactNode> = {
  steal: <TagIcon size={20} />,
  fair: <ScaleIcon size={20} />,
  ripoff: <WarningIcon size={20} />,
};

// ── Steal, fair or rip-off? ─────────────────────────────────────────────────────────────────
// Three toggles. Picking one is optional and can be changed or cleared at any time. The first
// pick reveals how everyone else voted, as a fill behind each option plus its percentage, and
// the split stays on show from then on. It is the split as it stood when the page loaded, so
// the player's own taps don't move it until a reload — except when nobody had voted yet: then
// the player's vote is the whole split, and it follows their taps.
function VerdictPoll({ verdict, seen, tally, onToggle }: NonNullable<ResultCardProps['poll']>) {
  const { t } = useI18n();
  const qId = useId();
  const label: Record<Verdict, string> = { steal: t.steal, fair: t.fair, ripoff: t.ripoff };

  let shown: Record<Verdict, number> | null = null;
  let caption = '';
  if (seen && tally.state === 'ready') {
    const total = tally.tally.steal + tally.tally.fair + tally.tally.ripoff;
    if (total === 0) {
      // Nobody before them: their own vote is the split.
      const own: Tally = { steal: 0, fair: 0, ripoff: 0 };
      if (verdict) own[verdict] = 1;
      shown = percentages(own);
      caption = verdict ? t.firstVote : '';
    } else {
      shown = percentages(tally.tally);
      caption = total === 1 ? t.oneVote : t.votes(formatCount(total));
    }
  }
  const top = shown ? Math.max(...VERDICT_ORDER.map((v) => shown![v])) : 0;

  return (
    <div className={`poll${shown ? ' has-split' : ''}`} role="group" aria-labelledby={qId}>
      <div className="poll__head">
        <span className="poll__q" id={qId}>
          {t.verdictQuestion}
        </span>
        <span className="poll__count" aria-live="polite">
          {caption}
        </span>
      </div>
      <div className="poll__opts">
        {VERDICT_ORDER.map((v) => {
          const pct = shown?.[v] ?? 0;
          const cls = [
            'poll__opt',
            verdict === v && 'is-chosen',
            shown && pct === top && top > 0 && 'is-top',
          ]
            .filter(Boolean)
            .join(' ');
          return (
            <button
              key={v}
              className={cls}
              type="button"
              aria-pressed={verdict === v}
              aria-label={shown ? `${label[v]}, ${t.verdictPct(pct)}` : label[v]}
              style={{ '--pct': `${pct}%` } as CSSProperties}
              onClick={() => onToggle(v)}
            >
              <span className="poll__fill" aria-hidden="true" />
              <span className="poll__top" aria-hidden="true">
                {VERDICT_ICON[v]}
                <span className="poll__label">{label[v]}</span>
              </span>
              <span className="poll__pct" aria-hidden="true">
                {shown ? `${pct}%` : ''}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

// ── Share ───────────────────────────────────────────────────────────────────────────────────
const SHARE_ICON: Partial<Record<ShareTarget, ReactNode>> = {
  discord: <DiscordIcon />,
  telegram: <TelegramIcon />,
  whatsapp: <WhatsAppIcon />,
  x: <XIcon size={18} />,
  bluesky: <BlueskyIcon />,
  threads: <ThreadsIcon />,
  native: <MoreIcon />,
};

// The phone's own share sheet (for Instagram, Messenger and the rest) only where it exists.
const canNativeShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';
const ROW: ShareTarget[] = ['discord', 'telegram', 'whatsapp', 'x', 'bluesky', 'threads', ...(canNativeShare ? (['native'] as ShareTarget[]) : [])];

function ShareBar({ copied, onShare }: { copied: ShareTarget | null; onShare: (target: ShareTarget) => void }) {
  const { t } = useI18n();
  return (
    <div className="sharebar">
      <button
        className={`result__share${copied === 'copy' ? ' is-copied' : ''}`}
        type="button"
        onClick={() => onShare('copy')}
      >
        <CopyIcon />
        <CheckIcon className="i-check" size={20} />
        <span>{copied === 'copy' ? t.copied : t.copyResult}</span>
      </button>
      <div className="sharebar__row" style={{ '--n': ROW.length } as CSSProperties}>
        {ROW.map((target) => {
          const info = SHARE_TARGETS[target];
          const name =
            target === 'native'
              ? t.moreOptions
              : info.via === 'clipboard'
                ? t.copyFor(info.name)
                : t.shareOn(info.name);
          return (
            <button
              key={target}
              className={`share-btn share-btn--${target}${copied === target ? ' is-copied' : ''}`}
              type="button"
              aria-label={name}
              title={name}
              onClick={() => onShare(target)}
            >
              {copied === target ? <CheckIcon size={20} /> : SHARE_ICON[target]}
            </button>
          );
        })}
      </div>
    </div>
  );
}

// The result card takes the price field's place when the game ends. This is the first place
// the price ever appears on the page: it is not rendered, in any form, before the game is over.
export function ResultCard({
  outcome,
  soldPrice,
  summary,
  propertyUrl,
  live,
  poll,
  copied,
  onShare,
  nextResetMs,
}: ResultCardProps) {
  const { t } = useI18n();
  // Decided once, when the card appears.
  const [animate] = useState(() => live && !prefersReducedMotion());
  const shown = useCountUp(soldPrice, animate);
  const ref = useRef<HTMLElement>(null);
  const title = { win: t.titleWin, exact: t.titleExact, loss: t.titleLoss }[outcome];

  // Once the card has entered, make sure the share buttons are on screen.
  useEffect(() => {
    if (!live) return;
    const id = window.setTimeout(() => {
      ref.current
        ?.querySelector('.sharebar')
        ?.scrollIntoView({ block: 'nearest', behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
    }, 120);
    return () => window.clearTimeout(id);
  }, [live]);

  return (
    <section
      ref={ref}
      className={`result is-${outcome}${animate ? ' is-entering' : ''}`}
      aria-live="polite"
      data-testid="result"
    >
      <h2 className="result__title" data-testid="result-banner">
        {title}
      </h2>
      <span className="result__label">{t.askingPrice}</span>
      {/* The counting figure is for the eyes only; assistive tech gets the final price once. */}
      <span className="result__price" aria-hidden="true">
        {formatEuro(shown)}
      </span>
      <span className="sr-only">{formatEuro(soldPrice)}</span>
      <span className="result__line">{summary}</span>
      {poll && <VerdictPoll {...poll} />}
      <ShareBar copied={copied} onShare={onShare} />
      <div className="result__row">
        <a href={propertyUrl} target="_blank" rel="noopener noreferrer">
          {t.viewListing}
        </a>
        {nextResetMs !== null && (
          <span>
            {t.nextCasa}
            <Countdown targetMs={nextResetMs} />
          </span>
        )}
      </div>
    </section>
  );
}

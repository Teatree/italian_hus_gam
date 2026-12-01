import { useEffect, useId, useRef } from 'react';
import { FAR_THRESHOLD, MAX_TRIES, RESET_HOUR, TOLERANCE } from '../admin';
import { LANGS, LANG_NAMES, useI18n } from '../i18n';
import { Sheet } from './Sheet';

const pct = (fraction: number) => Math.round(fraction * 100);
const resetTime = `${String(RESET_HOUR).padStart(2, '0')}:00`;

// ── How to play ─────────────────────────────────────────────────────────────────────────────
// The rules in five lines, and the language switch. The numbers come from src/admin.ts, so the
// sheet can't drift from what the game actually does.
export function HelpSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const titleId = useId();
  const langId = useId();
  const { t, lang, setLang } = useI18n();
  const rules: { badge: string; text: string }[] = [
    { badge: '€', text: t.rule1 },
    { badge: String(MAX_TRIES), text: t.rule2(MAX_TRIES, pct(TOLERANCE)) },
    { badge: '↑↓', text: t.rule3(pct(FAR_THRESHOLD)) },
    { badge: '+1', text: t.rule4 },
    { badge: String(RESET_HOUR), text: t.rule5(resetTime) },
  ];

  return (
    <Sheet open={open} onDismiss={onClose} labelledBy={titleId}>
      <h2 id={titleId}>{t.howToPlay}</h2>
      <ul className="rules">
        {rules.map((rule) => (
          <li key={rule.badge}>
            <span className="rules__badge" aria-hidden="true">
              {rule.badge}
            </span>
            {rule.text}
          </li>
        ))}
      </ul>
      <div className="langs" role="group" aria-labelledby={langId}>
        <span className="langs__label" id={langId}>
          {t.language}
        </span>
        <div className="langs__opts">
          {LANGS.map((code) => (
            <button
              key={code}
              className={`langs__opt${code === lang ? ' is-on' : ''}`}
              type="button"
              lang={code}
              aria-pressed={code === lang}
              onClick={() => setLang(code)}
            >
              {LANG_NAMES[code]}
            </button>
          ))}
        </div>
      </div>
      <button className="btn-primary" type="button" onClick={onClose}>
        {t.letsPlay}
      </button>
    </Sheet>
  );
}

// ── Copy fallback ───────────────────────────────────────────────────────────────────────────
// Opens when the browser refuses to copy (no clipboard API, an insecure page, permission
// denied): the share text in a read-only box, already selected, so it can be copied by hand.
export function CopySheet({ text, onClose }: { text: string | null; onClose: () => void }) {
  const titleId = useId();
  const { t } = useI18n();
  const boxRef = useRef<HTMLTextAreaElement>(null);
  // Keep the text on screen while the sheet slides away.
  const lastText = useRef('');
  if (text !== null) lastText.current = text;

  useEffect(() => {
    if (text === null) return;
    // After the sheet's own focus move, so the selection sticks.
    const id = window.setTimeout(() => {
      boxRef.current?.focus({ preventScroll: true });
      boxRef.current?.select();
    }, 120);
    return () => window.clearTimeout(id);
  }, [text]);

  return (
    <Sheet open={text !== null} onDismiss={onClose} labelledBy={titleId}>
      <div>
        <h2 id={titleId}>{t.copyTitle}</h2>
        <p className="sheet__sub">{t.copySub}</p>
      </div>
      <textarea
        ref={boxRef}
        className="copy-box"
        readOnly
        value={lastText.current}
        aria-label={t.yourResult}
        onFocus={(e) => e.currentTarget.select()}
      />
      <button className="btn-primary" type="button" onClick={onClose}>
        {t.done}
      </button>
    </Sheet>
  );
}

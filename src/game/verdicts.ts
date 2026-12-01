import { analyticsUrl } from '../analytics';
import type { Verdict } from '../types';

// ── What other players think of the price ───────────────────────────────────────────────────
// Every change of a player's verdict is sent as a `Verdicts` row (gameId, puzzleDate, voteId,
// verdict — empty when they clear it). The Apps Script web app that stores the rows also
// answers GET ?action=verdicts&day=<slug> with the current split, counting each voteId's
// latest row once (scripts/apps-script/Code.gs). The page asks once, when the result card
// appears, and never again: a player's own taps don't move the numbers until a reload.

export interface Tally {
  steal: number;
  fair: number;
  ripoff: number;
}

export const VERDICT_ORDER: Verdict[] = ['steal', 'fair', 'ripoff'];

// Resolves to the split, or null when it can't be had (no endpoint configured, offline, the
// web app not yet updated to answer the read, or a slow answer). Never throws.
export async function fetchTally(slug: string, timeoutMs = 6000): Promise<Tally | null> {
  const base = analyticsUrl();
  if (!base) return null;
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const url = `${base}${base.includes('?') ? '&' : '?'}action=verdicts&day=${encodeURIComponent(slug)}`;
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) return null;
    const data = (await res.json()) as Partial<Tally> & { ok?: boolean };
    if (!data || data.ok !== true) return null;
    const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0);
    return { steal: n(data.steal), fair: n(data.fair), ripoff: n(data.ripoff) };
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

// Whole percentages that always add up to 100 (largest remainder), or all zero with no votes.
export function percentages(tally: Tally): Record<Verdict, number> {
  const total = tally.steal + tally.fair + tally.ripoff;
  if (total === 0) return { steal: 0, fair: 0, ripoff: 0 };
  const raw = VERDICT_ORDER.map((v) => ({ v, exact: (tally[v] * 100) / total }));
  const out = Object.fromEntries(raw.map((r) => [r.v, Math.floor(r.exact)])) as Record<Verdict, number>;
  let left = 100 - VERDICT_ORDER.reduce((sum, v) => sum + out[v], 0);
  for (const r of [...raw].sort((a, b) => (b.exact % 1) - (a.exact % 1))) {
    if (left <= 0) break;
    out[r.v] += 1;
    left -= 1;
  }
  return out;
}

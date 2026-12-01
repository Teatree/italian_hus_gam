// Casa Bot's own "game": a believable run of guesses on today's house, and the share text it
// produces. The bot knows the price, so it can play like a person would: a first guess off
// by a fair bit, then closing in arrow by arrow. Several runs are made and the model picks the
// one worth posting.

import { FAR_THRESHOLD, MAX_TRIES, TOLERANCE } from './house.mjs';

// KEEP IN SYNC with evaluateGuess in src/game/logic.ts.
export function evaluateGuess(guess, price) {
  const delta = guess - price;
  if (Math.abs(delta) <= price * TOLERANCE) return 'correct';
  const far = Math.abs(delta) > price * FAR_THRESHOLD;
  if (delta < 0) return far ? 'up-far' : 'up';
  return far ? 'down-far' : 'down';
}

const percentOff = (guess, price) => Math.round((Math.abs(guess - price) / price) * 100);

// Round like a person types a price: to 10k under a million, 50k above.
function humanRound(v) {
  const step = v >= 1_000_000 ? 50_000 : 10_000;
  return Math.max(step, Math.round(v / step) * step);
}

// One run. `skill` 0..1: how quickly the player homes in.
function playOnce(price, skill, rand) {
  const guesses = [];
  let low = 0;
  let high = Infinity;
  // First guess: anywhere from about half to about double the price.
  let guess = humanRound(price * Math.exp((rand() * 2 - 1) * 0.75));
  for (let i = 0; i < MAX_TRIES; i++) {
    if (guesses.some((g) => g.value === guess)) guess = humanRound(guess * (1 + (rand() - 0.5) * 0.1)) + 10_000;
    const direction = evaluateGuess(guess, price);
    guesses.push({ value: guess, direction });
    if (direction === 'correct') break;
    if (direction.startsWith('up')) low = Math.max(low, guess);
    else high = Math.min(high, guess);
    // Next guess: between the bounds, pulled toward the truth by skill, with noise.
    const target = price * (1 + (rand() - 0.5) * 0.5 * (1 - skill));
    let next;
    if (high === Infinity) next = Math.max(guess * (direction === 'up-far' ? 1.7 : 1.25), target * 0.9);
    else if (low === 0) next = Math.min(guess * (direction === 'down-far' ? 0.6 : 0.8), target * 1.1);
    else next = (low + high) / 2 * (1 - skill) + target * skill;
    guess = humanRound(next);
  }
  const won = guesses.some((g) => g.direction === 'correct');
  return {
    guesses,
    won,
    tries: guesses.length,
    closestPercentOff: Math.min(...guesses.map((g) => percentOff(g.value, price))),
  };
}

// A small seeded random, so a dry run and the real post can show the same runs.
function seeded(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) % 1_000_000) / 1_000_000;
  };
}

// A handful of different-looking runs: a quick win, a middling one, a nail-biter, a loss.
// A first-try win is left out: from a bot it looks like cheating, and it leaves readers
// nothing to beat.
export function candidateRuns(price, seedText) {
  let seed = 0;
  for (const ch of seedText) seed = (seed * 31 + ch.charCodeAt(0)) >>> 0;
  const rand = seeded(seed);
  const runs = [];
  for (let i = 0; i < 120; i++) runs.push(playOnce(price, 0.1 + rand() * 0.8, rand));
  const byKey = new Map();
  for (const r of runs) {
    // A bot that lands within a whisper of the price looks like it peeked: keep those out.
    if (r.won && r.closestPercentOff < 2) continue;
    const key = r.won ? `win${r.tries}` : 'loss';
    if (!byKey.has(key)) byKey.set(key, r);
  }
  const order = ['win2', 'win3', 'win4', 'win5', 'win6', 'loss'];
  return order.filter((k) => byKey.has(k)).map((k) => byKey.get(k));
}

const GRID = { wrong: '🟥', win: '🟩', unused: '⬜' };

// KEEP IN SYNC with buildShareText in src/game/share.ts (English, no verdict, no link line).
export function shareLines(run, flag, title = 'Guess My Casa') {
  const cells = [];
  for (let i = 0; i < MAX_TRIES; i++) {
    const g = run.guesses[i];
    cells.push(!g ? GRID.unused : g.direction === 'correct' ? GRID.win : GRID.wrong);
  }
  let result;
  if (!run.won) result = 'Look how much I suck!';
  else if (run.closestPercentOff === 0) result = '🎯 RIGHT ON THE MONEY! (0% off)';
  else result = `🎯 I was ${run.closestPercentOff}% off`;
  return [`${title} ${flag}`, `${flag} ${cells.join(' ')}`, result];
}

// How a run reads to the model (no prices, just the shape of the game).
export function describeRun(run) {
  if (!run.won) return `lost: used all ${MAX_TRIES} tries, closest guess ${run.closestPercentOff}% off`;
  return `won on try ${run.tries} of ${MAX_TRIES}, ${run.closestPercentOff}% off`;
}

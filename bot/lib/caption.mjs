// The model on the AI server picks today's run and writes Casa Bot's line above the share.
//
// It only ever sees the house's first clue, its country and how each run went. It never sees
// the price, and its answer is checked before anything is posted: a caption with a currency
// sign, a big number or a word like "million" is thrown away and a stock line is used instead.

const SYSTEM = `You write the short line Casa Bot posts on Bluesky for Guess My Casa, a free daily game where people guess the asking price of a real house for sale (mostly in Italy). Casa Bot plays the game every morning and posts its result, to tempt people into playing.

You get today's first clue, the country, and a few possible results of Casa Bot's game. Choose the result that makes the best post and write one line to go above it. Prefer results a reader could beat (a win on try 3 to 5, or a loss): a bot that wins instantly every day is boring. Vary your choice from day to day.

Rules for the line:
- At most 140 characters. English. Casual, a bit cheeky, never mean. At most one emoji. No em dashes.
- Talk about the house or Casa Bot's game, then nudge the reader to try. No hashtags, no links.
- Never mention a price, an amount of money, or any number other than a try count.
- Do not invent facts: no lakes, seas, regions, views or features unless the clue says so. The town name is all you know.

Also decide whether today's house is worth posting at all ("post": false only if the clue gives nothing to work with).

Answer with JSON only: {"post": true, "pick": <index of the chosen result>, "caption": "..."}`;

const STOCK = [
  'Casa Bot had a go at today’s house. Can you beat it?',
  'Today’s casa, played by a bot that should know better. Your turn.',
  'Casa Bot squinted at the photos and guessed. Think you can do better?',
  'New casa, fresh guesses. Casa Bot’s score is below. Beat it.',
];

// No currency, no 4+ digit numbers, no "k"/"M" amounts, no money words, nothing too long.
export function captionIsSafe(text) {
  if (!text || text.length > 160) return false;
  if (/[€$£]/.test(text)) return false;
  if (/\d[\d.,\s]{3,}/.test(text)) return false;
  if (/\d+\s*(k|m|mln|mil|bn)\b/i.test(text)) return false;
  if (/\b(million|thousand|grand|euros?|mila|milioni|mil|millones|euro)\b/i.test(text)) return false;
  if (/https?:|www\.|#/.test(text)) return false;
  return true;
}

export function stockCaption(seedText) {
  let h = 0;
  for (const ch of seedText) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return STOCK[h % STOCK.length];
}

import { classify } from '../../scripts/ai-server-help.mjs';

// -> { post, pick, caption, source: 'model' | 'stock', note, failure }
// `failure` is set when the AI server itself let us down (see scripts/ai-server-help.mjs).
export async function chooseAndCaption({ ollamaUrl, model, clue, country, runs, seedText }) {
  const fallback = (note) => ({ post: true, pick: Math.min(1, runs.length - 1), caption: stockCaption(seedText), source: 'stock', note, failure: null });
  const user = JSON.stringify({
    firstClue: clue,
    country,
    results: runs.map((r, i) => ({ index: i, result: r.description })),
  });
  try {
    const res = await fetch(`${ollamaUrl}/api/chat`, {
      method: 'POST',
      // Five minutes: a cold start of the 27B model on a busy GPU took more than three.
      signal: AbortSignal.timeout(300_000),
      body: JSON.stringify({
        model,
        stream: false,
        think: false,
        options: { temperature: 0.8 },
        format: {
          type: 'object',
          properties: { post: { type: 'boolean' }, pick: { type: 'integer' }, caption: { type: 'string' } },
          required: ['post', 'pick', 'caption'],
        },
        messages: [
          { role: 'system', content: SYSTEM },
          { role: 'user', content: user },
        ],
      }),
    });
    if (!res.ok) {
      const err = await classify({ res, url: ollamaUrl });
      return { ...fallback(err.message), failure: err.kind };
    }
    const out = JSON.parse((await res.json()).message?.content ?? '{}');
    const pick = Number.isInteger(out.pick) && out.pick >= 0 && out.pick < runs.length ? out.pick : 0;
    const caption = String(out.caption ?? '')
      .trim()
      .replace(/^["“]|["”]$/g, '')
      // No em or en dashes as punctuation: they read as machine-written.
      .replace(/\s*[—–]\s*/g, ', ');
    if (!captionIsSafe(caption)) return { ...fallback(`model caption rejected: ${JSON.stringify(caption)}`), pick };
    return { post: out.post !== false, pick, caption, source: 'model', note: '', failure: null };
  } catch (e) {
    if (e instanceof SyntaxError) return { ...fallback('the model did not answer with JSON'), failure: 'bad-output' };
    const err = await classify({ error: e, url: ollamaUrl });
    return { ...fallback(err.message), failure: err.kind };
  }
}

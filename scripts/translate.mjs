// Turns a house's English clues into Italian and Spanish, for translate-hints.mjs and
// autofill-config.mjs.
//
// Two layers:
//  1. Fixed phrasings for the clues the autofill writes ("301 m² of living space", "Built in
//     1985", "1h 20m to Venice by Car" ...). They use idealista's own wording in each language
//     ("301 m² commerciali", "Costruito nel 1985", "301 m² construidos", "Construido en 1985"),
//     so every house reads the same way, and need no model.
//  2. Everything else (the clues you write yourself, jokes included) goes to a language model
//     on the local AI server, through Ollama. One request per house, all its clues together,
//     so the model sees the context.
//
// The model and server can be changed with environment variables:
//   GMC_OLLAMA_URL         default http://192.168.137.54:11434
//   GMC_TRANSLATE_MODEL    default hf.co/JonathanColetti/Qwen3.8-27B-Uncensored-GGUF:Q4_K_M
// If the server can't be reached, the fixed phrasings are still applied and the rest is left
// untranslated (in English) for the next run.

import { AiServerError, classify } from './ai-server-help.mjs';

export const OLLAMA_URL = process.env.GMC_OLLAMA_URL || 'http://192.168.137.54:11434';
export const TRANSLATE_MODEL =
  process.env.GMC_TRANSLATE_MODEL || 'hf.co/JonathanColetti/Qwen3.8-27B-Uncensored-GGUF:Q4_K_M';

export const TARGETS = ['it', 'es'];

// Well-known places whose name changes between languages. Anything not listed keeps its own
// name, which is right for almost every town.
const PLACE_NAMES = {
  Milan: { it: 'Milano', es: 'Milán' },
  Venice: { it: 'Venezia', es: 'Venecia' },
  Naples: { it: 'Napoli', es: 'Nápoles' },
  Rome: { it: 'Roma', es: 'Roma' },
  Florence: { it: 'Firenze', es: 'Florencia' },
  Turin: { it: 'Torino', es: 'Turín' },
  Genoa: { it: 'Genova', es: 'Génova' },
  Padua: { it: 'Padova', es: 'Padua' },
  Mantua: { it: 'Mantova', es: 'Mantua' },
  Syracuse: { it: 'Siracusa', es: 'Siracusa' },
  Leghorn: { it: 'Livorno', es: 'Livorno' },
  Sevilla: { it: 'Siviglia', es: 'Sevilla' },
  Seville: { it: 'Siviglia', es: 'Sevilla' },
  Zaragoza: { it: 'Saragozza', es: 'Zaragoza' },
  Barcelona: { it: 'Barcellona', es: 'Barcelona' },
  Lisbon: { it: 'Lisbona', es: 'Lisboa' },
  Athens: { it: 'Atene', es: 'Atenas' },
  Thessaloniki: { it: 'Salonicco', es: 'Tesalónica' },
};

export function placeIn(name, lang) {
  return name
    .split(/(,\s*)/)
    .map((part) => PLACE_NAMES[part.trim()]?.[lang] ?? part)
    .join('');
}

// "1,200" (English grouping) -> "1.200" (Italian and Spanish).
const num = (n) => String(n).replace(/,/g, '.');

// English words that mean a location clue is a sentence, not just a place name.
const NOT_A_NAME = /\b(the|area|lake|hills?|near|centre|center|coast|side|of|and|by|view|old|town|city)\b/i;

// Each rule: English pattern -> { it, es }. Exported so the autofill writes the same words.
const RULES = [
  {
    re: /^Located in (.+)$/i,
    ok: (m) => !NOT_A_NAME.test(m[1]),
    it: (m) => `Si trova ${ad(m[1])} ${placeIn(m[1], 'it')}`,
    es: (m) => `Se encuentra en ${placeIn(m[1], 'es')}`,
  },
  {
    re: /^Located near (.+)$/i,
    ok: (m) => !NOT_A_NAME.test(m[1]),
    it: (m) => `Vicino ${ad(m[1])} ${placeIn(m[1], 'it')}`,
    es: (m) => `Cerca de ${placeIn(m[1], 'es')}`,
  },
  { re: /^([\d.,]+) m² of living space$/i, it: (m) => `${num(m[1])} m² commerciali`, es: (m) => `${num(m[1])} m² construidos` },
  { re: /^Built in (\d{4})$/i, it: (m) => `Costruito nel ${m[1]}`, es: (m) => `Construido en ${m[1]}` },
  {
    re: /^(\d+) floors?$/i,
    it: (m) => `${m[1]} ${m[1] === '1' ? 'piano' : 'piani'}`,
    es: (m) => `${m[1]} ${m[1] === '1' ? 'planta' : 'plantas'}`,
  },
  { re: /^Land plot of ([\d.,]+) m²$/i, it: (m) => `Terreno di ${num(m[1])} m²`, es: (m) => `Parcela de ${num(m[1])} m²` },
  { re: /^Private Garden$/i, it: () => 'Giardino privato', es: () => 'Jardín privado' },
  { re: /^Swimming Pool$/i, it: () => 'Piscina', es: () => 'Piscina' },
  {
    re: /^(\d+) rooms? (\d+) baths?$/i,
    it: (m) => `${m[1]} ${m[1] === '1' ? 'locale' : 'locali'}, ${m[2]} ${m[2] === '1' ? 'bagno' : 'bagni'}`,
    es: (m) => `${m[1]} ${m[1] === '1' ? 'habitación' : 'habitaciones'}, ${m[2]} ${m[2] === '1' ? 'baño' : 'baños'}`,
  },
  {
    re: /^(\d+) rooms?$/i,
    it: (m) => `${m[1]} ${m[1] === '1' ? 'locale' : 'locali'}`,
    es: (m) => `${m[1]} ${m[1] === '1' ? 'habitación' : 'habitaciones'}`,
  },
  {
    // "1h 20m to Venice by Car", "35m to Novara by Car", "2h to Rome by Car"
    re: /^(?:(\d+)h\s*)?(?:(\d+)m\s+)?to (.+) by Car$/i,
    ok: (m) => !!(m[1] || m[2]),
    it: (m) => `A ${duration(m)} da ${placeIn(m[3], 'it')} in auto`,
    es: (m) => `A ${duration(m)} de ${placeIn(m[3], 'es')} en coche`,
  },
];

// Italian 'a' becomes 'ad' before a word starting with A (ad Arona, ad Alassio).
function ad(name) {
  return /^a/i.test(name.trim()) ? 'ad' : 'a';
}

function duration(m) {
  const h = m[1] ? `${m[1]} h` : '';
  const min = m[2] ? `${m[2]} min` : '';
  return [h, min].filter(Boolean).join(' ');
}

// The fixed translation of an English clue, or null when no rule covers it.
export function templateTranslate(text, lang) {
  for (const rule of RULES) {
    const m = rule.re.exec(text.trim());
    if (m && (!rule.ok || rule.ok(m))) return rule[lang](m);
  }
  return null;
}

const SYSTEM = `You translate the clues of a house-price guessing game from English into Italian ("it") and Spanish ("es", as spoken in Spain).

Each clue is a short line shown under a photo of a house for sale. Rules:
- Keep it short and natural, like a property listing or a friend's comment. Never longer than the English.
- Keep numbers, units (m², km) and the names of towns exactly as written.
- Many clues are jokes or wordplay written by the game's owner ("In da mountains", "3rd floor without a life" = no lift). Keep the joke and the casual tone; pick a local equivalent when a literal translation would not be funny.
- "35m" means 35 minutes.
- Never add facts, prices or opinions that are not in the English.
- Use the same wording for these when they appear: "living space" = "commerciali" (it) / "construidos" (es); "Private Garden" = "Giardino privato" / "Jardín privado".

Answer with JSON only: {"it": [...], "es": [...]}, one entry per input clue, in the same order.`;

// Ask the model for every clue in `texts` at once. Returns { it: [], es: [] } or throws.
export async function modelTranslate(texts, { timeoutMs = 240_000 } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    let res;
    try {
      res = await fetch(`${OLLAMA_URL}/api/chat`, {
      method: 'POST',
      signal: ctrl.signal,
      body: JSON.stringify({
        model: TRANSLATE_MODEL,
        stream: false,
        think: false,
        options: { temperature: 0.2 },
        format: {
          type: 'object',
          properties: {
            it: { type: 'array', items: { type: 'string' } },
            es: { type: 'array', items: { type: 'string' } },
          },
          required: ['it', 'es'],
        },
        messages: [
          { role: 'system', content: SYSTEM },
          { role: 'user', content: JSON.stringify(texts) },
        ],
      }),
      });
    } catch (error) {
      throw await classify({ error, url: OLLAMA_URL });
    }
    if (!res.ok) throw await classify({ res, url: OLLAMA_URL });
    let out;
    try {
      out = JSON.parse((await res.json()).message?.content ?? '{}');
    } catch {
      throw new AiServerError('bad-output', 'the model did not answer with JSON');
    }
    for (const lang of TARGETS) {
      if (!Array.isArray(out[lang]) || out[lang].length !== texts.length) {
        throw new AiServerError(
          'bad-output',
          `the model returned ${out[lang]?.length ?? 0} ${lang} lines for ${texts.length} clues`,
        );
      }
      out[lang] = out[lang].map((s) => String(s).trim());
    }
    return out;
  } finally {
    clearTimeout(timer);
  }
}

// A clue as an object: "Private Garden" -> { en: "Private Garden" }.
export function asObject(fact) {
  return typeof fact === 'string' ? { en: fact } : { ...fact };
}

const PLACEHOLDER = /<INSERT HINT HERE>/i;

// Fill in every missing Italian/Spanish line of a facts array. Returns
// { facts, filled: n, fromModel: n, pending: n, error } and never throws: if the model can't
// be reached the fixed phrasings are still applied and the rest stays to do.
export async function translateFacts(facts, { force = false, useModel = true } = {}) {
  const out = facts.map(asObject);
  let filled = 0;
  const needModel = []; // [index, lang]
  out.forEach((f, i) => {
    if (!f.en || PLACEHOLDER.test(f.en)) return; // nothing to translate yet
    for (const lang of TARGETS) {
      if (f[lang] && !force) continue;
      const fixed = templateTranslate(f.en, lang);
      if (fixed) {
        f[lang] = fixed;
        filled++;
      } else {
        needModel.push([i, lang]);
      }
    }
  });

  let fromModel = 0;
  let error = null;
  let errorKind = null; // see AiServerError in ai-server-help.mjs
  const indexes = [...new Set(needModel.map(([i]) => i))];
  if (indexes.length && useModel) {
    try {
      const result = await modelTranslate(indexes.map((i) => out[i].en));
      indexes.forEach((i, k) => {
        for (const lang of TARGETS) {
          if (needModel.some(([j, l]) => j === i && l === lang) && result[lang][k]) {
            out[i][lang] = result[lang][k];
            fromModel++;
          }
        }
      });
    } catch (e) {
      error = e.message;
      errorKind = e.kind ?? 'http';
    }
  }
  const pending = out.reduce(
    (n, f) => n + (f.en && !PLACEHOLDER.test(f.en) ? TARGETS.filter((l) => !f[l]).length : 0),
    0,
  );
  // Keep a fixed key order: en, it, es.
  const facts2 = out.map((f) => {
    if (!f.it && !f.es) return f.en; // still English only: leave it as plain text
    const o = { en: f.en };
    if (f.it) o.it = f.it;
    if (f.es) o.es = f.es;
    return o;
  });
  return { facts: facts2, filled: filled + fromModel, fromModel, pending, error, errorKind };
}

// Config files are written 2-space, with coordinates inline and each translated clue on one
// line, so a config stays easy to read and edit by hand.
export function serializeConfig(cfg) {
  let s = JSON.stringify(cfg, null, 2);
  s = s.replace(/"coordinates": \[\s*([-\d.]+),\s*([-\d.]+)\s*\]/, '"coordinates": [$1, $2]');
  s = s.replace(/\{\n\s+"en": ("(?:[^"\\]|\\.)*")(?:,\n\s+"it": ("(?:[^"\\]|\\.)*"))?(?:,\n\s+"es": ("(?:[^"\\]|\\.)*"))?\n\s+\}/g, (_, en, it, es) => {
    const parts = [`"en": ${en}`];
    if (it) parts.push(`"it": ${it}`);
    if (es) parts.push(`"es": ${es}`);
    return `{ ${parts.join(', ')} }`;
  });
  return s + '\n';
}

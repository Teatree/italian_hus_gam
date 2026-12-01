// idealista's own words for a listing's characteristics, in Italian and Spanish.
//
// The autofill builds its English clues from numbers ("301 m² of living space"). For Italian
// and Spanish it reads the same listing in that language and lifts the matching line as
// idealista wrote it ("301 m² commerciali", "Costruito nel 1985", "Parcela de 1.200 m²"),
// so the clue reads like the listing. Anything not found here falls back to the fixed
// phrasings and the model in translate.mjs.

const PATTERNS = {
  it: {
    living: /^([\d.,]+\s*m²\s+commerciali)/i,
    rooms: /^(\d+)\s+local[ei]\b/i,
    baths: /^(\d+)\s+bagn[oi]\b/i,
    built: /^(costruito nel\s+\d{4})/i,
    floors: /^(\d+\s+pian[oi])\b/i,
    plot: /^(terreno di\s+[\d.,]+\s*m²)/i,
    garden: /^(.*giardino.*)$/i,
    pool: /^(.*piscina.*)$/i,
  },
  es: {
    living: /^([\d.,]+\s*m²\s+construidos)/i,
    rooms: /^(\d+)\s+habitaci(?:ón|on|ones)\b/i,
    baths: /^(\d+)\s+baños?\b/i,
    built: /^(construido en\s+\d{4})/i,
    floors: /^(\d+\s+plantas?)\b/i,
    plot: /^(parcela de\s+[\d.,]+\s*m²)/i,
    garden: /^(.*jard[ií]n.*)$/i,
    pool: /^(.*piscina.*)$/i,
  },
};

const ROOM_WORDS = {
  it: (r, b) => [r && `${r} ${r === '1' ? 'locale' : 'locali'}`, b && `${b} ${b === '1' ? 'bagno' : 'bagni'}`],
  es: (r, b) => [r && `${r} ${r === '1' ? 'habitación' : 'habitaciones'}`, b && `${b} ${b === '1' ? 'baño' : 'baños'}`],
};

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

// The lines of a listing page (readListing in idealista.mjs) -> what each clue kind says.
export function parseListingWords(listing, lang) {
  const p = PATTERNS[lang];
  if (!listing || !p) return null;
  const words = { location: listing.location || null };
  const find = (re, short = false) => {
    for (const line of listing.lines) {
      if (short && line.length > 32) continue;
      const m = re.exec(line);
      if (m) return m;
    }
    return null;
  };
  words.living = find(p.living)?.[1] ?? null;
  words.built = find(p.built)?.[1] ?? null;
  words.floors = find(p.floors)?.[1] ?? null;
  words.plot = find(p.plot)?.[1] ?? null;
  words.garden = find(p.garden, true)?.[1] ?? null;
  words.pool = find(p.pool, true)?.[1] ?? null;
  words.rooms = find(p.rooms)?.[1] ?? null;
  words.baths = find(p.baths)?.[1] ?? null;
  for (const k of ['living', 'built', 'floors', 'plot', 'garden', 'pool']) if (words[k]) words[k] = cap(words[k].trim());
  return words;
}

// An English clue written by the autofill -> the same clue in idealista's words, or null.
export function siteWords(enFact, lang, words) {
  if (!words) return null;
  const t = enFact.trim();
  if (/^Located in /i.test(t) && words.location) {
    return lang === 'it'
      ? `Si trova ${/^a/i.test(words.location) ? 'ad' : 'a'} ${words.location}`
      : `Se encuentra en ${words.location}`;
  }
  if (/ m² of living space$/i.test(t)) return words.living;
  if (/^Built in \d{4}$/i.test(t)) return words.built;
  if (/^\d+ floors?$/i.test(t)) return words.floors;
  if (/^Land plot of /i.test(t)) return words.plot;
  if (/^Private Garden$/i.test(t)) return words.garden;
  if (/^Swimming Pool$/i.test(t)) return words.pool;
  const rooms = /^(\d+) rooms?(?: (\d+) baths?)?$/i.exec(t);
  if (rooms && (words.rooms || words.baths)) {
    const parts = ROOM_WORDS[lang](words.rooms, rooms[2] ? words.baths : null).filter(Boolean);
    return parts.length ? parts.join(', ') : null;
  }
  return null;
}

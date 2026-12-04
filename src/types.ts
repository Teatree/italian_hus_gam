import type { LocalizedText } from './i18n';

// The data authored by hand in each property's config.json.
export interface PropertyData {
  // Where the map is centered, as [lat, lng] — paste straight from Google Maps.
  // A pin is drawn at this exact spot.
  coordinates: [number, number];
  // Reasonable zoom so the player can tell roughly where they are (defaults to 12).
  mapZoom?: number;
  // Facts shown to the player, in reveal order (one more revealed per wrong guess). Each is
  // plain English text or { en, it, es } (see LocalizedText in src/i18n); a language that is
  // missing falls back to English. scripts/translate-hints.mjs fills in the translations.
  facts: LocalizedText[];
  // The correct answer (EUR). Never shown as a fact — only revealed at the end.
  soldPrice: number;
  // Listing URL shown as a "link to property" link on the win/lose screen.
  propertyUrl: string;
  // Maps each local photo slot to the idealista "foto" number to pull it from, e.g.
  // { "1": 12, "2": 7 } → photo-1 from .../foto/12/, photo-2 from .../foto/7/. Used only by
  // scripts/fetch-photos.mjs (the run-fetch.bat) at authoring time; ignored by the app.
  prop_pictures?: Record<string, number>;
  // Which photo slots get the Tassos character added by scripts/add-tassos.mjs (3_add-tassos.bat),
  // e.g. [1, 3]. Authoring only, ignored by the app.
  tassos?: number[];
  // ── Per-date theming (for covertly swapping in a non-Italian property) ──────────────────
  // Names the house's country as '<country>_icon.png', e.g. 'finland_icon.png'. It drives the
  // flag chip ("Talo Nº 12 · Suomi"), the accent colour, the shutters and the confetti — see
  // src/theme/country.ts. Defaults to DEFAULT_TITLE_ICON ('italy_icon.png') when omitted.
  titleIcon?: string;
  // The "bonus link" behind the flag chip and the footer. Defaults to DEFAULT_TITLE_ICON_URL
  // when omitted; set it to "" for a house with no bonus link.
  titleIconUrl?: string;
  // The flag emoji used in the share text (single unicode emoji, e.g. '🇫🇮').
  // Defaults to the flag of the house's country (from titleIcon) when omitted.
  shareFlag?: string;
  // Opt-in: the result card asks whether the price is a steal, fair or a rip-off, and shows
  // what other players said once the player has picked. The vote joins the share text (where
  // the platform can hide it) and analytics.
  priceVerdict?: boolean;
  // Optional place name. Nothing on the page shows it any more (it was on the old verdict
  // sheet); kept so older configs stay valid.
  place?: LocalizedText;
}

// A fully resolved property: the config.json data plus the slug (folder name) and the
// resolved image URLs collected from the folder.
export interface PropertyConfig extends PropertyData {
  slug: string;
  images: string[];
}

// Arrow shown next to a guess. The arrow points toward where the real price is:
//  up   = price is higher than your guess (you guessed too low)
//  down = price is lower than your guess (you guessed too high)
//  *-far = the guess misses by more than FAR_THRESHOLD × price — shown as a double arrow
export type GuessDirection = 'up' | 'down' | 'up-far' | 'down-far' | 'correct';

export interface Guess {
  value: number;
  direction: GuessDirection;
}

export type GameStatus = 'playing' | 'won' | 'lost';

// The player's opinion of the price, on houses that opt in via `priceVerdict`. Optional and
// a toggle: tapping the chosen one again clears it.
export type Verdict = 'steal' | 'fair' | 'ripoff';

export interface SavedGame {
  slug: string;
  guesses: Guess[];
  status: GameStatus;
  verdict?: Verdict;
  // Set the first time the player picks a verdict: from then on the other players' split is
  // always shown, even if they clear their own pick.
  verdictSeen?: boolean;
  // A random id for this player's vote on this house, so a changed vote replaces their
  // earlier one in the count instead of adding to it.
  voteId?: string;
}

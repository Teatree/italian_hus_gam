import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { ADS_ENABLED, APP_TITLE, FAR_THRESHOLD, MAX_TRIES, TOLERANCE } from './admin';
import { track, randomId } from './analytics';
import type { Guess, GameStatus, PropertyConfig, Verdict } from './types';
import { evaluateGuess, percentOff, revealedCount } from './game/logic';
import { SHARE_TARGETS, buildShareText, copyToClipboard, shareLink, type ShareInput, type ShareTarget } from './game/share';
import { fetchTally } from './game/verdicts';
import { houseId } from './properties';
import { localized, useI18n } from './i18n';
import { dayUrl } from './game/dayLink';
import { formatEuro } from './game/format';
import { loadGame, saveGame } from './game/storage';
import { fireConfetti, startRain } from './fx/celebrate';
import { prefersReducedMotion, useReducedMotion } from './lib/motion';
import { COUNTRY, type CountryCode } from './theme/country';
import { useSeason } from './theme/season';
import { AdSlot } from './components/Ads';
import { CluesPanel } from './components/CluesPanel';
import { GuessForm } from './components/GuessForm';
import { Photo } from './components/Photo';
import { ResultCard, type TallyState } from './components/ResultCard';
import { CopySheet } from './components/Sheets';
import { Toast } from './components/Toast';
import { TryCircles, directionWords } from './components/TryCircles';
import { Zoom } from './components/Zoom';

interface GameProps {
  property: PropertyConfig;
  // The country this house is dressed as (confetti colours).
  country: CountryCode;
  // Epoch ms of the next daily reset.
  nextResetMs: number;
  // True when a shared link opened an earlier day's house rather than today's.
  isPastDay: boolean;
  // An app-level overlay (the how-to-play sheet) is open: hold the carousel.
  paused: boolean;
}

// ── Timings of the end-of-game choreography (ms after the guess that ends the game) ─────────
const FORM_LEAVE_MS = 180; // the price field lifts and fades out, then the result card rises
const UNUSED_FADE_MS = 2000; // after a win, the tries that were never needed go quiet
const AUTOPLAY_START_MS = 4000; // the photo carousel starts advancing by itself
const AUTOPLAY_EVERY_MS = 5000; // one photo every 5 seconds
const COPIED_MS = 2500; // how long "Copied!" and the toast stay up
const GUESS_ANIM_MS = 1400; // how long a circle keeps its "just guessed" animation classes
const FIRST_PHOTO_WAIT_MS = 4000; // the longest the map and the next photo wait for the first photo

// Leaflet is the heaviest code on the page and the map sits under everything else, so it is
// a separate file, fetched after the first photo instead of ahead of it.
const MapView = lazy(() => import('./components/MapView').then((m) => ({ default: m.MapView })));
// What stands in for the map until then: its frame, empty, at the same size.
const mapPlaceholder = (
  <div className="map">
    <div className="map__frame" />
  </div>
);

// A saved verdict is only trusted if it is one of the three real votes (older saves may hold
// a legacy "skipped" marker).
function validVerdict(v: unknown): Verdict | null {
  return v === 'steal' || v === 'fair' || v === 'ripoff' ? v : null;
}

// One house's game: all gameplay state lives here. The rules themselves are the pure helpers in
// src/game/logic.ts; this component decides what is on screen and choreographs the motion.
//
// Two things to know when changing it:
//  • The price never reaches the page before the game is over. It is only handed to the result
//    card and the share builder, which exist only once `isOver`.
//  • Anything celebratory (confetti, rain, the result card's entrance, the count-up, the
//    shutter cascade) is started by the guess that ends the game, in handleSubmit — never by a
//    render or an effect on `status`. So a finished game restored from storage just appears in
//    its final state, and nothing replays on a reload.
export function Game({ property, country, nextResetMs, isPastDay, paused }: GameProps) {
  const season = useSeason();
  const reducedMotion = useReducedMotion();
  const { t, lang } = useI18n();
  const soldPrice = property.soldPrice;
  const images = property.images;
  // Exactly one clue per try, whatever the config holds, in the page language.
  const clues = useMemo(
    () => Array.from({ length: MAX_TRIES }, (_, i) => localized(property.facts[i], lang)),
    [property.facts, lang],
  );

  // ── Saved progress ─────────────────────────────────────────────────────────────────────
  // Read once, before the first render, so a returning player's game is already in place on
  // first paint (nothing animates into it). <Game> is keyed by slug, so this runs per house.
  const [saved] = useState(() => loadGame(property.slug));
  const [guesses, setGuesses] = useState<Guess[]>(() => saved?.guesses ?? []);
  const [status, setStatus] = useState<GameStatus>(() =>
    saved?.status === 'won' || saved?.status === 'lost' ? saved.status : 'playing',
  );
  // The player's price verdict for this house (houses that opt in via `priceVerdict`). It is
  // optional and can be changed or cleared at any time; it is saved with the game.
  const [verdict, setVerdict] = useState<Verdict | null>(() => validVerdict(saved?.verdict));
  // Once they have picked one, the other players' split stays on show (even if they clear it).
  // Older saves that hold a vote count as seen.
  const [verdictSeen, setVerdictSeen] = useState(
    () => saved?.verdictSeen === true || validVerdict(saved?.verdict) !== null,
  );
  // One id per player per house, so a changed vote replaces their earlier one in the count.
  const voteId = useRef<string>(saved?.voteId ?? randomId('v_'));
  // The other players' split, asked for once when the result card first shows.
  const [tally, setTally] = useState<TallyState>({ state: 'loading' });
  // Which try's photo and clue the player is looking at; null = follow the latest revealed one.
  const [selected, setSelected] = useState<number | null>(null);

  const isPlaying = status === 'playing';
  const isOver = !isPlaying; // 'won' or 'lost' — the game has finished
  const [restoredOver] = useState(isOver);

  // ── Live motion state (see the timings above) ──────────────────────────────────────────
  // True once the game has ended in this session, as opposed to being restored finished.
  const [endedLive, setEndedLive] = useState(false);
  const [formLeaving, setFormLeaving] = useState(false);
  const [showResult, setShowResult] = useState(restoredOver);
  const [unusedReady, setUnusedReady] = useState(true);
  const [autoplay, setAutoplay] = useState(restoredOver);
  // The try whose guess just landed (arrow pop, label rise, next circle's bounce).
  const [justGuessed, setJustGuessed] = useState<number | null>(null);
  // Bumped whenever a wrong guess unlocks a new photo and clue.
  const [newClueTick, setNewClueTick] = useState(0);
  // The Clues panel starts open on every screen (on a PC it sits beside the photo, app.css).
  // The player can still fold it; that choice is deliberately not saved.
  const [cluesOpen, setCluesOpen] = useState(true);
  const [zoomOpen, setZoomOpen] = useState(false);
  // The share text, when the browser refused to copy it (opens the copy-fallback sheet).
  const [fallbackText, setFallbackText] = useState<string | null>(null);
  // The share button showing "Copied!" right now.
  const [copied, setCopied] = useState<ShareTarget | null>(null);
  const [toast, setToast] = useState({ tick: 0, message: '' });
  // Spoken (never shown) feedback after a wrong guess.
  const [announcement, setAnnouncement] = useState('');

  const inputRef = useRef<HTMLInputElement>(null);
  const photoFrameRef = useRef<HTMLDivElement>(null);

  // Every timer the choreography starts, so they can all be dropped if the game unmounts.
  const timers = useRef<number[]>([]);
  const stopRain = useRef<(() => void) | null>(null);
  const copiedTimer = useRef(0);
  function later(fn: () => void, ms: number) {
    timers.current.push(window.setTimeout(fn, ms));
  }
  useEffect(
    () => () => {
      timers.current.forEach((t) => window.clearTimeout(t));
      window.clearTimeout(copiedTimer.current);
      stopRain.current?.();
    },
    [],
  );

  // ── Analytics state (per attempt) ──────────────────────────────────────────────────────
  // One id per puzzle attempt; pairs the Guesses rows with their Results row. Because <Game>
  // is keyed by slug it remounts per puzzle, so this re-inits naturally each new puzzle.
  const [gameId] = useState(() => randomId('g_'));
  const gameStartRef = useRef<number>(Date.now()); // for totalTimeMs
  const lastGuessRef = useRef<number>(Date.now()); // for per-try timeOnTryMs
  // The finished-game row is held here and flushed once — on share, page-hide, or unmount —
  // so we can record whether the player shared without emitting two rows per game.
  const pendingResultRef = useRef<Record<string, unknown> | null>(null);
  const resultSentRef = useRef(false);

  function flushResult() {
    if (resultSentRef.current || !pendingResultRef.current) return;
    resultSentRef.current = true;
    track('Results', pendingResultRef.current);
  }

  // Flush the pending Results row when the player leaves (covers close, reload, navigate) or
  // when this game unmounts (e.g. the puzzle rolls over). keepalive on the POST lets it land.
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === 'hidden') flushResult();
    };
    window.addEventListener('pagehide', flushResult);
    document.addEventListener('visibilitychange', onHide);
    return () => {
      window.removeEventListener('pagehide', flushResult);
      document.removeEventListener('visibilitychange', onHide);
      flushResult();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── What is on screen ──────────────────────────────────────────────────────────────────
  const wrongCount = guesses.filter((g) => g.direction !== 'correct').length;
  // Photos/clues unlocked: one more per wrong guess while playing, everything once it's over.
  const revealed = isOver ? MAX_TRIES : revealedCount(wrongCount, MAX_TRIES);
  const latestIndex = Math.min(wrongCount, MAX_TRIES - 1);
  const winIndex = guesses.findIndex((g) => g.direction === 'correct');
  // The try being played — or, once over, the try the game ended on.
  const currentIndex = isPlaying ? guesses.length : winIndex >= 0 ? winIndex : MAX_TRIES - 1;
  const viewedIndex = selected ?? latestIndex;
  const photoIndex = Math.max(0, Math.min(viewedIndex, images.length - 1));

  // A guess that hit the price exactly (€0 / 0% off) — "right on the money".
  const isExact = guesses.some((g) => g.value === soldPrice);
  const closestPercentOff = guesses.length
    ? Math.min(...guesses.map((g) => percentOff(g.value, soldPrice)))
    : 0;

  // ── End-game carousel ──────────────────────────────────────────────────────────────────
  // Once the game is over the photo becomes a carousel: it keeps showing the photo the player
  // finished on, then advances one to the right every 5 seconds, wrapping 6 → 1. The interval
  // is rebuilt whenever the photo on screen changes, so any manual navigation (arrows, swipe,
  // try circles, clue tiles) starts a fresh 5-second window instead of stopping the cycle.
  // It holds still while the zoom or a sheet is open, while the tab is hidden, and it never
  // runs for players who asked for reduced motion.
  const overlayOpen = paused || zoomOpen || fallbackText !== null;
  useEffect(() => {
    if (!autoplay || overlayOpen || reducedMotion) return;
    const id = window.setInterval(() => {
      if (!document.hidden) setSelected((viewedIndex + 1) % MAX_TRIES);
    }, AUTOPLAY_EVERY_MS);
    return () => window.clearInterval(id);
  }, [autoplay, overlayOpen, reducedMotion, viewedIndex]);

  // The photo the page opens on comes first. Until it is in (or has failed), nothing else is
  // downloaded: not the next photo, not the map. The timer is only a safety net, so a photo
  // that hangs can't hold the rest of the page back for good.
  const [firstPhotoIn, setFirstPhotoIn] = useState(false);
  useEffect(() => {
    const id = window.setTimeout(() => setFirstPhotoIn(true), FIRST_PHOTO_WAIT_MS);
    return () => window.clearTimeout(id);
  }, []);

  // Fetch what will be needed next before it is asked for: the following photo while playing,
  // the whole set once the carousel can show any of them. The crossfade still waits for the
  // image to decode, so a slow connection only ever delays a fade, never shows half a photo.
  useEffect(() => {
    if (!firstPhotoIn) return;
    const ahead = isOver ? images : images.slice(latestIndex + 1, latestIndex + 2);
    ahead.forEach((src) => {
      new Image().src = src;
    });
  }, [firstPhotoIn, isOver, latestIndex, images]);

  // Bring the photo (and the clue pill above it) back on screen if it has scrolled out of
  // view, leaving 8px of air — below the past-day banner when that is pinned to the top.
  function revealPhoto() {
    const frame = photoFrameRef.current;
    if (!frame) return;
    const banner = document.querySelector('.pastday')?.getBoundingClientRect().height ?? 0;
    const top = frame.getBoundingClientRect().top - 28; // the pill sits 28px above the frame
    const limit = banner + 8;
    if (top < limit) {
      window.scrollTo({
        top: window.scrollY + top - limit,
        behavior: prefersReducedMotion() ? 'auto' : 'smooth',
      });
    }
  }

  // Look at a particular try's photo and clue (a try circle or a clue tile was tapped).
  function selectTry(index: number) {
    setSelected(index);
    revealPhoto();
  }

  // Manual carousel step (±1 from the arrows, a swipe or the arrow keys), wrapping both ways.
  function stepPhoto(delta: number) {
    setSelected((viewedIndex + delta + MAX_TRIES) % MAX_TRIES);
  }

  function handleSubmit(value: number) {
    if (!isPlaying) return;
    const direction = evaluateGuess(value, soldPrice, TOLERANCE, FAR_THRESHOLD);
    const nextGuesses = [...guesses, { value, direction }];

    let nextStatus: GameStatus = 'playing';
    if (direction === 'correct') nextStatus = 'won';
    else if (nextGuesses.length >= MAX_TRIES) nextStatus = 'lost';

    setGuesses(nextGuesses);
    setStatus(nextStatus);
    setSelected(null); // jump back to the latest photo after guessing
    saveGame({ slug: property.slug, guesses: nextGuesses, status: nextStatus });

    // ── Motion ─────────────────────────────────────────────────────────────────────────
    const tryIndex = nextGuesses.length - 1;
    setJustGuessed(tryIndex);
    later(() => setJustGuessed((cur) => (cur === tryIndex ? null : cur)), GUESS_ANIM_MS);

    if (nextStatus === 'playing') {
      setNewClueTick((t) => t + 1);
      setAnnouncement(t.announce(formatEuro(value), directionWords(direction), nextGuesses.length + 1, MAX_TRIES));
      revealPhoto();
    } else {
      setAnnouncement('');
      inputRef.current?.blur(); // closes the mobile keyboard before the card rises
      setEndedLive(true);
      setFormLeaving(true);
      later(() => setShowResult(true), prefersReducedMotion() ? 0 : FORM_LEAVE_MS);
      if (nextStatus === 'won') {
        fireConfetti(value === soldPrice, country, season);
        if (nextGuesses.length < MAX_TRIES) {
          setUnusedReady(false);
          later(() => setUnusedReady(true), UNUSED_FADE_MS);
        }
      } else {
        stopRain.current = startRain(season);
      }
      later(() => setAutoplay(true), AUTOPLAY_START_MS);
    }

    // ── Analytics ──────────────────────────────────────────────────────────────────────
    const now = Date.now();
    const timeOnTryMs = now - lastGuessRef.current;
    lastGuessRef.current = now;

    track('Guesses', {
      gameId,
      puzzleDate: property.slug,
      tryNumber: nextGuesses.length,
      guessValue: value,
      direction,
      percentOff: percentOff(value, soldPrice),
      euroOff: Math.abs(value - soldPrice),
      timeOnTryMs,
      soldPrice,
      // 'playing' = still in the game after this guess; 'won'/'lost' = this guess ended it.
      win_status: nextStatus,
      houseId: houseId(property),
    });

    if (nextStatus !== 'playing') {
      pendingResultRef.current = {
        gameId,
        puzzleDate: property.slug,
        outcome: nextStatus,
        triesUsed: nextGuesses.length,
        exact: nextGuesses.some((g) => g.value === soldPrice),
        closestPercentOff: Math.min(...nextGuesses.map((g) => percentOff(g.value, soldPrice))),
        closestEuroOff: Math.min(...nextGuesses.map((g) => Math.abs(g.value - soldPrice))),
        totalTimeMs: now - gameStartRef.current,
        shared: false,
        verdict: '',
        // Where the first share went (copy, discord, telegram, whatsapp, x, bluesky, threads, native).
        shareTarget: '',
        houseId: houseId(property),
      };
    }
  }

  // ── The price verdict ──────────────────────────────────────────────────────────────────
  // The other players' split is asked for once, when the result card is first on screen: on
  // mount for a restored finished game, when the game ends for a live one.
  const pollOn = property.priceVerdict === true;
  const asked = useRef(false);
  useEffect(() => {
    if (!pollOn || !showResult || asked.current) return;
    asked.current = true;
    void fetchTally(property.slug).then((result) =>
      setTally(result ? { state: 'ready', tally: result } : { state: 'none' }),
    );
  }, [pollOn, showResult, property.slug]);

  // Tapping a verdict picks it; tapping the picked one again clears it. Each change is saved
  // with the game and sent as a Verdicts row (the count keeps each voteId's latest row).
  function toggleVerdict(v: Verdict) {
    const next = verdict === v ? null : v;
    setVerdict(next);
    setVerdictSeen(true);
    saveGame({
      slug: property.slug,
      guesses,
      status,
      ...(next ? { verdict: next } : {}),
      verdictSeen: true,
      voteId: voteId.current,
    });
    if (pendingResultRef.current) pendingResultRef.current.verdict = next ?? '';
    track('Verdicts', {
      gameId,
      puzzleDate: property.slug,
      voteId: voteId.current,
      verdict: next ?? '',
      houseId: houseId(property),
    });
  }

  // ── Sharing ────────────────────────────────────────────────────────────────────────────
  // One handler for every share button. Inside the tap it marks the Results row shared (with
  // where it went and the verdict, if any) and flushes it, then hands the text on while the
  // browser still sees a user gesture: to the clipboard, to the platform's compose screen, or
  // to the phone's share sheet. Each target gets the text in its own shape (src/game/share.ts):
  // the verdict only travels where it can hide behind a spoiler.
  function handleShare(target: ShareTarget) {
    if (pendingResultRef.current) {
      pendingResultRef.current.shared = true;
      if (!pendingResultRef.current.shareTarget) pendingResultRef.current.shareTarget = target;
      pendingResultRef.current.verdict = verdict ?? '';
    }
    flushResult();

    const input: ShareInput = {
      title: APP_TITLE,
      guesses,
      maxTries: MAX_TRIES,
      url: dayUrl(property.slug, SHARE_TARGETS[target].ref),
      closestPercentOff,
      flag: property.shareFlag ?? COUNTRY[country].emoji,
      verdict,
      lang,
    };
    const info = SHARE_TARGETS[target];

    if (info.via === 'link') {
      const href = shareLink(input, target);
      if (href) window.open(href, '_blank', 'noopener,noreferrer');
      return;
    }
    const text = buildShareText(input, target);
    if (info.via === 'sheet') {
      navigator.share?.({ text }).catch(() => {});
      return;
    }
    void copyToClipboard(text).then((ok) => {
      if (!ok) {
        setFallbackText(text);
        return;
      }
      setCopied(target);
      setToast((prev) => ({
        tick: prev.tick + 1,
        message: target === 'copy' ? t.toastCopied : t.toastCopiedFor(info.name),
      }));
      // Sharing again inside the window restarts it; toasts never stack.
      window.clearTimeout(copiedTimer.current);
      copiedTimer.current = window.setTimeout(() => setCopied(null), COPIED_MS);
    });
  }

  // ── Result card content ────────────────────────────────────────────────────────────────
  const outcome = status === 'won' ? (isExact ? 'exact' : 'win') : 'loss';
  let summary = '';
  if (isOver) {
    if (outcome === 'exact') {
      summary = t.summaryExact(winIndex + 1);
    } else if (outcome === 'win') {
      summary = t.summaryWin(percentOff(guesses[winIndex].value, soldPrice), winIndex + 1);
    } else {
      const closest = guesses.reduce((a, b) =>
        Math.abs(b.value - soldPrice) < Math.abs(a.value - soldPrice) ? b : a,
      );
      summary = t.summaryLoss(formatEuro(closest.value), percentOff(closest.value, soldPrice));
    }
  }

  return (
    <main className="game">
      <Photo
        images={images}
        country={country}
        index={photoIndex}
        clue={clues[viewedIndex] ?? ''}
        newClueTick={newClueTick}
        isOver={isOver}
        onStep={stepPhoto}
        onZoom={() => setZoomOpen(true)}
        onFirstPhoto={() => setFirstPhotoIn(true)}
        frameRef={photoFrameRef}
      />

      <TryCircles
        guesses={guesses}
        maxTries={MAX_TRIES}
        isOver={isOver}
        viewedIndex={viewedIndex}
        currentIndex={currentIndex}
        unusedReady={unusedReady}
        justGuessed={justGuessed}
        onSelect={selectTry}
      />

      {showResult ? (
        <ResultCard
          outcome={outcome}
          soldPrice={soldPrice}
          summary={summary}
          propertyUrl={property.propertyUrl}
          live={endedLive}
          poll={pollOn ? { verdict, seen: verdictSeen, tally, onToggle: toggleVerdict } : null}
          copied={copied}
          onShare={handleShare}
          // The countdown is about today's puzzle, so it would only muddy a past day's page.
          nextResetMs={isPastDay ? null : nextResetMs}
        />
      ) : (
        <GuessForm
          guesses={guesses}
          maxTries={MAX_TRIES}
          leaving={formLeaving}
          onSubmit={handleSubmit}
          inputRef={inputRef}
        />
      )}

      <CluesPanel
        clues={clues}
        revealed={revealed}
        viewedIndex={viewedIndex}
        isPlaying={isPlaying}
        cascade={endedLive}
        open={cluesOpen}
        onToggle={() => setCluesOpen((o) => !o)}
        onSelect={selectTry}
      />

      {/* The empty frame has the map's exact size, so the page never moves when it arrives. */}
      <Suspense fallback={mapPlaceholder}>
        {firstPhotoIn ? (
          <MapView lat={property.coordinates[0]} lng={property.coordinates[1]} zoom={property.mapZoom ?? 12} />
        ) : (
          mapPlaceholder
        )}
      </Suspense>

      {ADS_ENABLED && <AdSlot />}

      {/* Screen-reader feedback after a wrong guess, e.g. "€300,000 is far too low. Try 2 of 6." */}
      <p className="sr-only" role="status" aria-live="polite">
        {announcement}
      </p>

      <Zoom
        open={zoomOpen}
        onClose={() => setZoomOpen(false)}
        images={images}
        country={country}
        index={photoIndex}
        clue={clues[viewedIndex] ?? ''}
        revealed={revealed}
        onStep={stepPhoto}
        originRef={photoFrameRef}
      />

      <CopySheet text={fallbackText} onClose={() => setFallbackText(null)} />
      <Toast tick={toast.tick} message={toast.message} />
    </main>
  );
}

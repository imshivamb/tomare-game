/**
 * First-time hints (no text tutorials): a hand moving the lever one notch until the first input,
 * a bouncing arrow over the stop mark and a pulsing BRAKE zone on the strip on the very first stop. Remembered in localStorage;
 * blocked storage just means the hints show again.
 */
const KEY = 'tomare.hints.v1';

export type HintId = 'lever' | 'mark' | 'intro' | 'brake';

function read(): Record<string, boolean> {
  try {
    const raw = window.localStorage.getItem(KEY);
    const v: unknown = raw ? JSON.parse(raw) : {};
    return typeof v === 'object' && v !== null ? (v as Record<string, boolean>) : {};
  } catch {
    return {};
  }
}

export function hintSeen(id: HintId): boolean {
  return read()[id] === true;
}

export function markHintSeen(id: HintId): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify({ ...read(), [id]: true }));
  } catch {
    // Not persisted: the hint shows again next time.
  }
}

/** Dev toggle (moderators): force the lighting instead of following the clock and the weather. */
export type LightOverride = 'auto' | 'day' | 'rain' | 'night';
const LIGHT_KEY = 'tomare.dev.light';
export const LIGHT_CYCLE: readonly LightOverride[] = ['auto', 'day', 'rain', 'night'];

export function lightOverride(): LightOverride {
  try {
    const v = window.localStorage.getItem(LIGHT_KEY);
    return LIGHT_CYCLE.find((x) => x === v) ?? 'auto';
  } catch {
    return 'auto';
  }
}

export function setLightOverride(v: LightOverride): void {
  try {
    window.localStorage.setItem(LIGHT_KEY, v);
  } catch {
    // Not persisted.
  }
}

/** The splash's "?" asks the game to open the how-to-play card (same origin, one-shot). */
const INTRO_REQUEST = 'tomare.intro.request';

export function requestIntro(): void {
  try {
    window.localStorage.setItem(INTRO_REQUEST, '1');
  } catch {
    // The card just won't open from the splash.
  }
}

export function takeIntroRequest(): boolean {
  try {
    const v = window.localStorage.getItem(INTRO_REQUEST) === '1';
    window.localStorage.removeItem(INTRO_REQUEST);
    return v;
  } catch {
    return false;
  }
}

/** The splash's LEADERBOARD button asks the game to open the leaderboard (one-shot). */
const LB_REQUEST = 'tomare.leaderboard.request';

export function requestLeaderboard(): void {
  try {
    window.localStorage.setItem(LB_REQUEST, '1');
  } catch {
    // The leaderboard just won't open from the splash.
  }
}

export function takeLeaderboardRequest(): boolean {
  try {
    const v = window.localStorage.getItem(LB_REQUEST) === '1';
    window.localStorage.removeItem(LB_REQUEST);
    return v;
  } catch {
    return false;
  }
}

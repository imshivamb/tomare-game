/**
 * First-time hints (no text tutorials): a pulsing "drag down" on the lever until the first notch,
 * a bouncing arrow over the stop mark on the very first approach. Remembered in localStorage;
 * blocked storage just means the hints show again.
 */
const KEY = 'tomare.hints.v1';

export type HintId = 'lever' | 'mark';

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

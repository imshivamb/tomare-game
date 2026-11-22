/**
 * Hand-picked routes for key days: famous stretches instead of the generated route. Overrides win
 * over the generator; every other day stays generated (src/shared/route-gen.ts).
 *
 * A stretch runs from one station to another along the loop (the shorter way, or the way through
 * `via`), so it can be 4 to 7 stops. `condition` forces the day's weather or theme; left out, the
 * stops roll their modifiers like a generated day.
 */
export type OverrideCondition = 'Clear' | 'Rain' | 'Rush hour' | 'Express' | 'Night';
export type RouteOverride = { from: string; to: string; via?: string; condition?: OverrideCondition };

/** Stations a first-time visitor would know: a key-day stretch should include at least two. */
export const ICONIC = new Set([
  'tokyo',
  'akihabara',
  'ueno',
  'ikebukuro',
  'shinjuku',
  'harajuku',
  'shibuya',
  'ebisu',
  'shinagawa',
  'hamamatsucho',
]);

const SHIBUYA_SHINJUKU = { from: 'shibuya', to: 'shinjuku' };
const TOKYO_UENO = { from: 'tokyo', to: 'ueno', via: 'akihabara' };
const HARAJUKU_IKEBUKURO = { from: 'harajuku', to: 'ikebukuro' };
const SHINAGAWA_SHIBUYA = { from: 'shinagawa', to: 'shibuya' };

export const ROUTE_OVERRIDES: Record<string, RouteOverride> = {
  // Dec 1–8: launch and submission, the four famous stretches in rotation (a clear launch day,
  // then a mix; the second time round each stretch comes in a different condition).
  '2026-12-01': { ...SHIBUYA_SHINJUKU, condition: 'Clear' },
  '2026-12-02': { ...TOKYO_UENO, condition: 'Express' },
  '2026-12-03': { ...HARAJUKU_IKEBUKURO, condition: 'Clear' },
  '2026-12-04': { ...SHINAGAWA_SHIBUYA, condition: 'Rush hour' },
  '2026-12-05': { ...SHIBUYA_SHINJUKU, condition: 'Rain' },
  '2026-12-06': { ...TOKYO_UENO, condition: 'Clear' },
  '2026-12-07': { ...HARAJUKU_IKEBUKURO, condition: 'Express' },
  '2026-12-08': { ...SHINAGAWA_SHIBUYA, condition: 'Clear' },
  // Dec 9–16: judging week, famous stretches only, a different condition each day.
  '2026-12-09': { from: 'shinjuku', to: 'shibuya', condition: 'Express' },
  '2026-12-10': { from: 'hamamatsucho', to: 'tokyo', condition: 'Rain' },
  '2026-12-11': { from: 'ikebukuro', to: 'shinjuku', condition: 'Night' },
  '2026-12-12': { from: 'shimbashi', to: 'akihabara', condition: 'Rush hour' },
  '2026-12-13': { from: 'shibuya', to: 'shinagawa', condition: 'Clear' },
  '2026-12-14': { from: 'ueno', to: 'tokyo', via: 'akihabara', condition: 'Clear' },
  '2026-12-15': { from: 'shinagawa', to: 'tokyo', via: 'hamamatsucho', condition: 'Express' },
  '2026-12-16': { from: 'ebisu', to: 'shinjuku', condition: 'Clear' },
};

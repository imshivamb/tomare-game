/**
 * The one place that maps sprite keys to files and holds world-layout numbers.
 * Swap art by regenerating PNGs (npm run art) or pointing a key at a new file; no scene code changes.
 *
 * Stage 1 note: the few flat fills below are copied from art/tokens.json (day theme). They move to
 * src/shared/theme.ts in the art-direction stage; nothing else in the client hard-codes a colour.
 */

export type Theme = 'day' | 'rain' | 'night';

const DIR = 'assets/art/';

export const SPRITES = {
  trainLead: { key: 'train-lead', file: 'train-lead-car.png' },
  trainCar: { key: 'train-car', file: 'train-car.png' },
  stopMark: { key: 'stop-mark', file: 'stop-mark.png' },
} as const;

/** Per-theme tiles, keyed `${base}-${theme}`. */
export const THEMED = {
  sky: 'sky',
  trackbed: 'trackbed',
  platform: 'platform',
  ground: 'ground',
  platformEnd: 'platform-end',
} as const;

export const THEMES: readonly Theme[] = ['day', 'rain', 'night'];

export function themedKey(base: string, theme: Theme): string {
  return `${base}-${theme}`;
}

export function assetUrl(file: string): string {
  return DIR + file;
}

/** Fills outside the generated tiles (above the sky bands, below the near rails). From tokens.json. */
export const FILL = {
  day: { skyTop: 0x7fc3dc, ground: 0x857e6e },
  rain: { skyTop: 0x7d8796, ground: 0x706f72 },
  night: { skyTop: 0x141a33, ground: 0x34333b },
} as const satisfies Record<Theme, { skyTop: number; ground: number }>;

/** World layout in art pixels, matching tools/art (gen.compose / layers.py). */
export const LAYOUT = {
  /** Art pixels per metre: a 160 px car is a 20 m car. */
  pxPerM: 8,
  skyH: 178,
  trackbedY: 178,
  trainY: 170,
  nearY: 196,
  /** Near strip is 74 px tall: down to canvas y 270. */
  bottomY: 270,
  stopMarkY: 182,
  tile: 48,
  carW: 160,
  /** Gap between cars, px. */
  carGap: 2,
  /** Judged door centre on the lead car (ART.md: door centres 22, 62, 102, 142). */
  judgedDoorX: 102,
} as const;

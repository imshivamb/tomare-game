/**
 * The one place that maps sprite keys to files and holds world-layout numbers.
 * Swap art by regenerating PNGs (npm run art) or pointing a key at a new file; no scene code changes.
 *
 * Colours come only from src/shared/theme.ts.
 */

import { color, themed, type ThemeId } from '../shared/theme';

export type Theme = ThemeId;

const DIR = 'assets/art/';

export const SPRITES = {
  trainLead: { key: 'train-lead', file: 'train-lead-car.png' },
  trainCar: { key: 'train-car', file: 'train-car.png' },
  stopMark: { key: 'stop-mark', file: 'stop-mark.png' },
  doorMarker: { key: 'door-marker', file: 'door-marker.png' },
  hintArrow: { key: 'hint-arrow', file: 'hint-arrow.png' },
  strap: { key: 'strap', file: 'strap.png' },
  attendantStand: { key: 'attendant-stand', file: 'attendant-stand.png' },
  attendantPoint: { key: 'attendant-point', file: 'attendant-pointing.png' },
  salaryman: { key: 'p-salaryman', file: 'passenger-salaryman.png' },
  salarymanLean: { key: 'p-salaryman-lean', file: 'passenger-salaryman-lean.png' },
  student: { key: 'p-student', file: 'passenger-student.png' },
  studentLean: { key: 'p-student-lean', file: 'passenger-student-lean.png' },
  grandma: { key: 'p-grandma', file: 'passenger-grandma.png' },
  grandmaLean: { key: 'p-grandma-lean', file: 'passenger-grandma-lean.png' },
  tourist: { key: 'p-tourist', file: 'passenger-tourist.png' },
  touristLean: { key: 'p-tourist-lean', file: 'passenger-tourist-lean.png' },
} as const;

/** Waiting passengers behind the yellow line: stand + lean frame, x offset from the mark (px), sway. */
export const PLATFORM_CREW = [
  { stand: SPRITES.student.key, lean: SPRITES.studentLean.key, dx: -150, wobble: 0.9 },
  { stand: SPRITES.salaryman.key, lean: SPRITES.salarymanLean.key, dx: -112, wobble: 1 },
  { stand: SPRITES.grandma.key, lean: SPRITES.grandmaLean.key, dx: -66, wobble: 1.6 },
  { stand: SPRITES.tourist.key, lean: SPRITES.touristLean.key, dx: -30, wobble: 1.2 },
] as const;

/** Strap pivots in car-local px (top of the window band), skipping windows hidden by doors. */
export const STRAP_X = [10, 31, 50, 71, 90, 111, 130] as const;
export const STRAP_Y = 13;

/** Per-theme tiles, keyed `${base}-${theme}`. */
export const THEMED = {
  sky: 'sky',
  trackbed: 'trackbed',
  platform: 'platform',
  ground: 'ground',
  deep: 'deep',
  platformEnd: 'platform-end',
} as const;

export const THEMES: readonly Theme[] = ['day', 'rain', 'night'];

export function themedKey(base: string, theme: Theme): string {
  return `${base}-${theme}`;
}

export function assetUrl(file: string): string {
  return DIR + file;
}

/** Fills outside the generated tiles (above the sky bands, below the near rails). */
export const FILL: Record<Theme, { skyTop: number; ground: number }> = {
  day: { skyTop: themed('sky-400', 'day'), ground: themed('concrete-500', 'day') },
  rain: { skyTop: themed('sky-400', 'rain'), ground: themed('concrete-500', 'rain') },
  night: { skyTop: themed('sky-400', 'night'), ground: themed('concrete-500', 'night') },
};

/** Effect colours, all from tokens. */
export const FX = {
  dim: color('ink-900'),
  spark: color('lamp-300'),
  sparkHot: color('tactile-400'),
  /** "Your best" ghost tint. */
  bestGhost: color('stamp-indigo'),
  confetti: [
    color('result-gold'),
    color('yamanote-300'),
    color('lamp-300'),
    color('stamp-red'),
    color('paper-100'),
    color('stamp-indigo'),
  ],
} as const;

/** World layout in art pixels, matching tools/art (gen.compose / layers.py). */
export const LAYOUT = {
  /** Art pixels per metre: a 160 px car is a 20 m car. */
  pxPerM: 8,
  /** The sky texture runs from y −skyTop to the horizon at y 178. */
  skyTop: 240,
  skyH: 178,
  /** Second track and wall below the near rails, y 270..470. */
  deepH: 200,
  trackbedY: 178,
  trainY: 170,
  nearY: 196,
  /** Near strip is 74 px tall: down to canvas y 270. */
  bottomY: 270,
  /** Stop mark sprite (15 x 19): top y, and the post foot's x inside the sprite. */
  stopMarkY: 177,
  stopMarkFootX: 7,
  /** The attendant stands this far past the mark (px), facing it, so he doesn't read as the target. */
  attendantDx: 40,
  tile: 48,
  carW: 160,
  /** Gap between cars, px. */
  carGap: 2,
  /** Judged door centre on the lead car (door centres 22, 62, 102, 142). */
  judgedDoorX: 102,
  /** Passengers' feet on the platform. */
  feetY: 204,
  /** Ghost train runs on the next track: this many px higher, behind the real one. */
  ghostDy: -7,
  /** Wheel centres, car-local px, for sparks. */
  wheelX: [21, 31, 129, 139],
  wheelY: 41,
} as const;

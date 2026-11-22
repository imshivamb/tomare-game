/**
 * The one place that maps sprite keys to files and holds world-layout numbers.
 * Swap art by regenerating PNGs (npm run art) or pointing a key at a new file; no scene code changes.
 *
 * Colours come only from src/shared/theme.ts.
 */

import { color, PALETTE, themed, type ThemeId } from '../shared/theme';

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
  salarymanCheer: { key: 'p-salaryman-cheer', file: 'passenger-salaryman-cheer.png' },
  studentCheer: { key: 'p-student-cheer', file: 'passenger-student-cheer.png' },
  grandmaCheer: { key: 'p-grandma-cheer', file: 'passenger-grandma-cheer.png' },
  touristCheer: { key: 'p-tourist-cheer', file: 'passenger-tourist-cheer.png' },
  board: { key: 'station-board', file: 'station-board.png' },
} as const;

/** Eki stamp per station id (48 x 48 PNGs from tools/art). */
export const STAMPS: Record<string, string> = {
  harajuku: 'stamp-harajuku-torii.png',
  yoyogi: 'stamp-yoyogi-ginkgo.png',
  shinjuku: 'stamp-shinjuku-towers.png',
};

/**
 * Station landmarks in the mid layer: one 480 x 190 image per theme (`landmark-${id}-${theme}`),
 * `focusX` is the x in the image that should sit over the stop mark when the train has stopped.
 * Stations without an entry show only the generic city.
 */
export const LANDMARKS: Record<string, { focusX: number }> = {
  harajuku: { focusX: 360 },
  shinjuku: { focusX: 300 },
};

export function landmarkKey(id: string, theme: Theme): string {
  return `landmark-${id}-${theme}`;
}

/** Waiting passengers behind the yellow line: stand + lean frame, x offset from the mark (px), sway. */
export const PLATFORM_CREW = [
  { stand: SPRITES.grandma.key, lean: SPRITES.grandmaLean.key, cheer: SPRITES.grandmaCheer.key, dx: -236, wobble: 1.5 },
  { stand: SPRITES.tourist.key, lean: SPRITES.touristLean.key, cheer: SPRITES.touristCheer.key, dx: -196, wobble: 1.1 },
  { stand: SPRITES.student.key, lean: SPRITES.studentLean.key, cheer: SPRITES.studentCheer.key, dx: -150, wobble: 0.9 },
  { stand: SPRITES.salaryman.key, lean: SPRITES.salarymanLean.key, cheer: SPRITES.salarymanCheer.key, dx: -112, wobble: 1 },
  { stand: SPRITES.grandma.key, lean: SPRITES.grandmaLean.key, cheer: SPRITES.grandmaCheer.key, dx: -66, wobble: 1.6 },
  { stand: SPRITES.tourist.key, lean: SPRITES.touristLean.key, cheer: SPRITES.touristCheer.key, dx: -30, wobble: 1.2 },
  { stand: SPRITES.salaryman.key, lean: SPRITES.salarymanLean.key, cheer: SPRITES.salarymanCheer.key, dx: 64, wobble: 1 },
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
  platformEnd: 'platform-end',
  far: 'far',
  mid: 'mid',
  canopy: 'canopy',
  pillar: 'pillar',
  fg: 'fg',
  pole: 'pole',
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
  rain: color('steel-100'),
  confetti: [
    color('result-gold'),
    color('yamanote-300'),
    color('lamp-300'),
    color('stamp-red'),
    color('paper-100'),
    color('stamp-indigo'),
  ],
} as const;

/** Canvas text colours (Phaser Text takes CSS strings). */
export const TEXT = {
  board: PALETTE['ink-900'],
} as const;

/** Parallax scroll factors from ART.md (world = 1). */
export const PARALLAX = { sky: 0.05, far: 0.05, mid: 0.25, fg: 1.6 } as const;

/** World layout in art pixels, matching tools/art (gen.compose / layers.py). */
export const LAYOUT = {
  /** Art pixels per metre: a 160 px car is a 20 m car. */
  pxPerM: 8,
  /** The sky texture runs from y −skyTop to the horizon at y 178. */
  skyTop: 240,
  skyH: 178,
  trackbedY: 178,
  /** Parallax strips: far skyline y 60..177, mid city y 96..177, landmarks y 0..189. */
  farY: 60,
  farH: 118,
  midY: 96,
  midH: 82,
  /** Canopy (roof + lamp) y 111..125 over the platform; pillars 125..196; the board hangs at 125. */
  canopyY: 111,
  canopyH: 15,
  pillarY: 125,
  boardY: 125,
  boardW: 84,
  /** Platform top + face are 45 px (to y 241); the foreground (near rails, 2nd track, wall) below. */
  faceH: 45,
  fgY: 241,
  fgH: 229,
  /** Catenary pole sprite top. */
  poleY: 60,
  trainY: 170,
  nearY: 196,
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

/**
 * The one place that maps sprite keys to files and holds world-layout numbers.
 * Swap art by regenerating PNGs (npm run art) or pointing a key at a new file; no scene code changes.
 *
 * Colours come only from src/shared/theme.ts.
 */

import { station, type CastId } from '../shared/stations';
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
} as const;

/** Landmarks are drawn so that this x of their 480 px image sits over the stop mark. */
export const LANDMARK_FOCUS_X = 240;

export function landmarkKey(art: string, theme: Theme): string {
  return `landmark-${art}-${theme}`;
}

/** Eki stamp image for a station id (from src/shared/stations.ts). */
export function stampUrl(stationId: string): string | null {
  const st = station(stationId);
  return st ? assetUrl(`stamp-${st.stamp}.png`) : null;
}

/** The cast: stand, lean (hard braking) and cheer frames per passenger type, and how much they wobble. */
export const CAST_IDS: readonly CastId[] = ['salaryman', 'student', 'grandma', 'tourist', 'fashion', 'kimono', 'gamer'];
const WOBBLE: Record<CastId, number> = {
  salaryman: 1, student: 0.9, grandma: 1.6, tourist: 1.2, fashion: 1.1, kimono: 1.3, gamer: 1,
};

export function castSprite(id: CastId): { stand: string; lean: string; cheer: string; wobble: number } {
  return { stand: `p-${id}`, lean: `p-${id}-lean`, cheer: `p-${id}-cheer`, wobble: WOBBLE[id] };
}

export function castFiles(id: CastId): { key: string; file: string }[] {
  return [
    { key: `p-${id}`, file: `passenger-${id}.png` },
    { key: `p-${id}-lean`, file: `passenger-${id}-lean.png` },
    { key: `p-${id}-cheer`, file: `passenger-${id}-cheer.png` },
  ];
}

/** Where the 7 waiting passengers stand, x offset from the mark (px); the station's crowd fills them. */
export const CROWD_DX = [-236, -196, -150, -112, -66, -30, 64] as const;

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
  /** Other players' ghosts (today's best drives). */
  rivalGhost: color('lamp-300'),
  rain: color('steel-100'),
  /** The caution signal: post, head, the lit yellow lamp and the dark one. */
  signalPost: color('steel-500'),
  signalHead: color('ink-900'),
  signalLit: color('led-amber'),
  signalOff: color('ink-700'),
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
  /** Canopy (roof + lamp) y 111..125 over the platform; pillars 125..196; the name board hangs below (src/client/station-board.ts). */
  canopyY: 111,
  canopyH: 15,
  pillarY: 125,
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

/** Station ids on today's route: Boot preloads only their landmarks. Set before Phaser starts. */
export const BOOT: { stations: string[] } = { stations: [] };

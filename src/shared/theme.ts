/**
 * Design tokens, generated from art/tokens.json (plus the sprite palette from tools/art/gen.py).
 * The only place colours are defined: canvas code imports these, CSS reads them as variables
 * via applyCssTokens(). A new colour gets a token here first.
 */

export const PALETTE = {
  'ink-900': '#1b1d2a',
  'ink-700': '#3a3f58',
  'ink-500': '#5f6482',
  'paper-100': '#f4efe4',
  'paper-200': '#e6dcc8',
  'hud-900': '#14161f',
  'led-amber': '#ffb43a',
  'led-green': '#7be07b',
  'yamanote-300': '#9bd15a',
  'yamanote-500': '#6fb03a',
  'yamanote-700': '#477a26',
  'mark-500': '#f07b2c',
  'tactile-400': '#f2c230',
  'steel-100': '#e3e8ee',
  'steel-300': '#b0b9c5',
  'steel-500': '#76818f',
  'glass-500': '#45607d',
  'lamp-300': '#ffe39a',
  'stamp-red': '#c43b3b',
  'stamp-indigo': '#2f4b8f',
  'result-gold': '#e8b23a',
  'result-silver': '#b9c3cc',
  'result-fail': '#d9483b',
} as const;

/** Sprite palette from the art generator (characters, buildings). Not for UI. */
export const SPRITE_PALETTE = {
  'far-100': '#b7cddb',
  'far-200': '#9db7ca',
  'mid-100': '#efd9bd',
  'mid-200': '#e0bd98',
  'mid-300': '#c7d3dc',
  'mid-400': '#d98b6b',
  'mid-500': '#8fa6b8',
  'leaf-300': '#6fae5a',
  'leaf-500': '#4b8a45',
  'glass-100': '#cfe7f5',
  'roof-300': '#7d8b99',
  'roof-500': '#56626f',
  'skin-300': '#f1c7a3',
  'skin-500': '#d9a47f',
  'hair-900': '#2b2430',
  'hair-300': '#c9c6cf',
  'shirt-100': '#f6f4ee',
  'suit-700': '#2e3a5c',
  'suit-500': '#47557d',
  'gakuran-900': '#262a36',
  'cardigan-500': '#8a64a8',
  'tee-400': '#f2c230',
  'shorts-300': '#c9a97a',
  'bag-500': '#8a5a3a',
  'tie-500': '#c8323a',
  'cap-500': '#d9483b',
  'gold-400': '#e8b23a',
  'wood-500': '#5e5246',
  'wood-700': '#463d34',
  'sakura-200': '#f4b6c2',
  'brick-500': '#b5553c',
  'vermilion-500': '#c8473a',
  'pink-300': '#f49ac1',
  'kimono-500': '#3f5fa8',
} as const;

export type ThemeId = 'day' | 'rain' | 'night';
export const THEME_IDS: readonly ThemeId[] = ['day', 'rain', 'night'];

/** Tokens that change with the weather/time theme. Sprites keep their colours. */
export const THEMED = {
  'concrete-100': { day: '#cfc8b8', rain: '#a9a8a6', night: '#5d5a5a' },
  'concrete-300': { day: '#aaa290', rain: '#8f8e8e', night: '#47454b' },
  'concrete-500': { day: '#857e6e', rain: '#706f72', night: '#34333b' },
  'sky-400': { day: '#6ab2cf', rain: '#6b7482', night: '#0c1128' },
  'sky-300': { day: '#7fc3dc', rain: '#7d8796', night: '#141a33' },
  'sky-200': { day: '#a6d8e8', rain: '#959eab', night: '#1f2a4a' },
  'sky-100': { day: '#cfeaf2', rain: '#adb4be', night: '#2e3b63' },
} as const satisfies Record<string, Record<ThemeId, string>>;

export type ColorToken = keyof typeof PALETTE;
export type ThemedToken = keyof typeof THEMED;

/** Phaser wants numbers. */
export function hex(c: string): number {
  return parseInt(c.slice(1), 16);
}
export function color(token: ColorToken): number {
  return hex(PALETTE[token]);
}
export function themed(token: ThemedToken, theme: ThemeId): number {
  return hex(THEMED[token][theme]);
}

/** Result tiers reuse existing tokens: gold, line green, indigo, silver, fail red. */
export const TIER_COLOR = {
  PERFECT: PALETTE['result-gold'],
  GREAT: PALETTE['yamanote-500'],
  GOOD: PALETTE['stamp-indigo'],
  OK: PALETTE['result-silver'],
  MISS: PALETTE['result-fail'],
} as const;

/** Sprite and canvas sizes in art pixels. */
export const SIZES = {
  canvasW: 480,
  canvasH: 270,
  trainCarW: 160,
  trainCarH: 44,
  doorW: 12,
  personW: 9,
  personH: 17,
  stampSize: 48,
  platformY: 196,
  doorCentersX: [22, 62, 102, 142],
} as const;

/** DotGothic16 only, in multiples of 16 so the pixel font stays crisp. */
export const FONT = {
  family: "\"DotGothic16\", \"MS Gothic\", \"Osaka-Mono\", monospace",
  sizes: [16, 32, 48, 64],
} as const;
export type FontSize = 16 | 32 | 48 | 64;

export const SPACE = { 1: 4, 2: 8, 4: 16, 6: 24, 8: 32 } as const;
/** Pixel UI is square; the lever handle and chips may use radius-1, the dial and stamps are round. */
export const RADIUS = { 0: '0px', 1: '2px', full: '50%' } as const;
export const SHADOW = {
  hard: `4px 4px 0 ${PALETTE['ink-900']}`,
  hardSm: `2px 2px 0 ${PALETTE['ink-900']}`,
} as const;

/** Writes every token as a CSS variable on :root (--ink-900, --tier-perfect, --fs-32, ...). */
/** Anything with a CSS style declaration (an HTMLElement); structural so shared code needs no DOM lib. */
export type Styled = { style: { setProperty(name: string, value: string): void } };

export function applyCssTokens(root: Styled, theme: ThemeId = 'day'): void {
  const s = root.style;
  for (const [k, v] of Object.entries(PALETTE)) s.setProperty(`--${k}`, v);
  for (const [k, v] of Object.entries(THEMED)) s.setProperty(`--${k}`, v[theme]);
  for (const [k, v] of Object.entries(TIER_COLOR)) s.setProperty(`--tier-${k.toLowerCase()}`, v);
  for (const f of FONT.sizes) s.setProperty(`--fs-${f}`, `${f}px`);
  for (const [k, v] of Object.entries(SPACE)) s.setProperty(`--space-${k}`, `${v}px`);
  for (const [k, v] of Object.entries(RADIUS)) s.setProperty(`--radius-${k}`, v);
  s.setProperty('--shadow-hard', SHADOW.hard);
  s.setProperty('--shadow-hard-sm', SHADOW.hardSm);
  s.setProperty('--font-pixel', FONT.family);
}

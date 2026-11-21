import { COAST_DRAG_KMHS, KMH } from './params';

/** Lever positions, top to bottom: N, B1–B7, EB. Stored as 0..8 so input logs stay tiny. */
export const NOTCH_LABELS = ['N', 'B1', 'B2', 'B3', 'B4', 'B5', 'B6', 'B7', 'EB'] as const;
export type NotchLabel = (typeof NOTCH_LABELS)[number];
export type Notch = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

export const NOTCH_N: Notch = 0;
export const NOTCH_EB: Notch = 8;

/** Target deceleration per notch in km/h/s: B1 0.6 … B7 4.2 (linear), EB 5.0, N = rolling drag. */
export const NOTCH_DECEL_KMHS: readonly number[] = [
  COAST_DRAG_KMHS,
  0.6,
  1.2,
  1.8,
  2.4,
  3.0,
  3.6,
  4.2,
  5.0,
];

export function notchDecelMps2(notch: Notch): number {
  return (NOTCH_DECEL_KMHS[notch] ?? 0) * KMH;
}

export function clampNotch(n: number): Notch {
  if (n <= 0) return 0;
  if (n >= 8) return 8;
  // Integer notches only; the cast-free switch keeps the literal type.
  switch (n | 0) {
    case 1:
      return 1;
    case 2:
      return 2;
    case 3:
      return 3;
    case 4:
      return 4;
    case 5:
      return 5;
    case 6:
      return 6;
    default:
      return 7;
  }
}

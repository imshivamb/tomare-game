import type { InputLog } from './replay';

/**
 * Stops are data. A stop = a station's geometry + a modifier preset + per-stop gradient and entry speed.
 * The daily generator can later mix any modifier with any station; nothing here is hard-wired to a day.
 */

export type ModifierId = 'normal' | 'rush' | 'wet';

/** Physical conditions the sim reads. */
export type Conditions = {
  /** Train mass relative to normal. Brake decel is divided by it: 1.3 ≈ +30% braking distance. */
  loadFactor: number;
  /** Wheel–rail adhesion limit, km/h/s of brake decel; above it the wheels slip. null = dry rail. */
  gripLimitKmhs: number | null;
  /** ‰, positive = uphill (helps braking), negative = downhill (train speeds up when released). */
  gradientPermil: number;
  /** Speed at the start of the approach, km/h. */
  entrySpeedKmh: number;
};

export type Modifier = {
  id: ModifierId;
  label: string;
  /** Short text for the station board icon. */
  icon: string;
  loadFactor: number;
  gripLimitKmhs: number | null;
};

export const MODIFIERS: Record<ModifierId, Modifier> = {
  normal: { id: 'normal', label: 'Normal service', icon: 'NORMAL', loadFactor: 1, gripLimitKmhs: null },
  rush: { id: 'rush', label: 'Rush hour: heavy train', icon: 'RUSH', loadFactor: 1.3, gripLimitKmhs: null },
  // Between B5 (3.0) and B6 (3.6): B1–B5 hold, B6+ slips.
  wet: { id: 'wet', label: 'Wet rails: B6+ slips', icon: 'WET', loadFactor: 1, gripLimitKmhs: 3.3 },
};

export type StopDef = {
  id: string;
  name: string;
  nameJa: string;
  modifier: ModifierId;
  gradientPermil: number;
  entrySpeedKmh: number;
  /** Seconds of cruising before the ideal drive starts braking. The approach length is derived from it. */
  cruiseS: number;
  /** Platform length, m (rear end to front end, judged at the door). */
  platformLengthM: number;
  /** How far past the mark the judged door may go before it's an overrun, m. Varies the mark position. */
  overrunLimitM: number;
  /**
   * A yellow caution signal before this stop: the train comes in at the slow end of the normal
   * entry speeds (CAUTION_KMH). Scenery and the board only; the sim reads entrySpeedKmh as always.
   */
  caution?: boolean;
};

/** Entry speed behind a caution signal: the slowest normal entry, so the stop drives like any other. */
export const CAUTION_KMH = 36;

/** A stop ready to drive: positions resolved (door starts at 0) and the timetable fixed by the ideal drive. */
export type Stop = StopDef & {
  conditions: Conditions;
  markM: number;
  platformStartM: number;
  platformEndM: number;
  /** Timetabled arrival = the ideal drive's stop time, s after the approach starts. */
  timetableS: number;
  /** The ideal drive (for the pace ghost). */
  idealLog: InputLog;
};

/** Geometry the sim needs to know when an attempt is over. */
export type Track = { markM: number; platformEndM: number };

export function conditionsFor(def: StopDef): Conditions {
  const m = MODIFIERS[def.modifier];
  return {
    loadFactor: m.loadFactor,
    gripLimitKmhs: m.gripLimitKmhs,
    gradientPermil: def.gradientPermil,
    entrySpeedKmh: def.entrySpeedKmh,
  };
}

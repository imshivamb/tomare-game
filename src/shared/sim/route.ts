import { approachFor, idealDrive } from './ideal';
import { conditionsFor, type Stop, type StopDef } from './stop';

/**
 * The Stage 1 run: three consecutive Yamanote stops, one modifier each.
 * Distances, gradients and platform lengths are tuned for play, not copied from the real line.
 */
export const STAGE1_ROUTE: readonly StopDef[] = [
  {
    id: 'harajuku',
    name: 'Harajuku',
    nameJa: '原宿',
    modifier: 'normal',
    gradientPermil: 0,
    entrySpeedKmh: 40,
    cruiseS: 2.5,
    platformLengthM: 100,
    overrunLimitM: 8,
  },
  {
    id: 'yoyogi',
    name: 'Yoyogi',
    nameJa: '代々木',
    modifier: 'rush',
    gradientPermil: 3,
    entrySpeedKmh: 37,
    cruiseS: 2.5,
    platformLengthM: 90,
    overrunLimitM: 12,
  },
  {
    id: 'shinjuku',
    name: 'Shinjuku',
    nameJa: '新宿',
    modifier: 'wet',
    gradientPermil: -8,
    entrySpeedKmh: 40,
    cruiseS: 3,
    platformLengthM: 110,
    overrunLimitM: 5,
  },
];

/** Resolve positions, timetable and ideal drive. Pure and deterministic: same def, same stop. */
export function resolveStop(def: StopDef): Stop {
  const conditions = conditionsFor(def);
  const markM = approachFor(conditions, def.cruiseS);
  const ideal = idealDrive(conditions, markM);
  const platformEndM = markM + def.overrunLimitM;
  return {
    ...def,
    conditions,
    markM,
    platformEndM,
    platformStartM: platformEndM - def.platformLengthM,
    timetableS: Math.round((ideal.final.stopTimeS ?? 0) * 10) / 10,
    idealLog: ideal.log,
  };
}

export function resolveRoute(defs: readonly StopDef[]): Stop[] {
  return defs.map(resolveStop);
}

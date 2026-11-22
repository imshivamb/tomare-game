import type { StopDef } from './sim/stop';
import { YAMANOTE, type Station } from './stations';

/**
 * The daily route: a 5-station stretch of the Yamanote loop, in loop order, the same for everyone,
 * seeded from the UTC date (plus an optional salt a moderator can bump to regenerate a day).
 * Pure and deterministic: integer hashing only, no clock, no Math.random.
 */

export const ROUTE_LENGTH = 5;
/** Day #1. */
export const EPOCH_DAY = '2026-11-09';

export type DayCondition = 'Clear' | 'Rain' | 'Rush hour' | 'Express';

export type DailyRoute = {
  /** UTC day, YYYY-MM-DD. */
  day: string;
  /** Day number since the epoch, #1 = EPOCH_DAY. */
  number: number;
  salt: number;
  stops: StopDef[];
  condition: DayCondition;
  /** "Tomare! #14 · Shibuya → Shinjuku · Rain" */
  title: string;
};

/** Days since 1970-01-01 for a YYYY-MM-DD string (civil calendar, integer maths). */
export function dayOrdinal(day: string): number {
  const [ys, ms, ds] = day.split('-');
  let y = Number(ys);
  const m = Number(ms);
  const d = Number(ds);
  y -= m <= 2 ? 1 : 0;
  const era = Math.floor(y / 400);
  const yoe = y - era * 400;
  const doy = Math.floor((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + d - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

/** YYYY-MM-DD for days since 1970-01-01. */
export function dayFromOrdinal(n: number): string {
  const z = n + 719468;
  const era = Math.floor(z / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const m = mp + (mp < 10 ? 3 : -9);
  const y = yoe + era * 400 + (m <= 2 ? 1 : 0);
  const p = (v: number) => String(v).padStart(2, '0');
  return `${y}-${p(m)}-${p(d)}`;
}

export function addDays(day: string, n: number): string {
  return dayFromOrdinal(dayOrdinal(day) + n);
}

export function dayNumber(day: string): number {
  return dayOrdinal(day) - dayOrdinal(EPOCH_DAY) + 1;
}

/** Small seeded PRNG (mulberry32) over a 32-bit FNV-1a hash of the seed string. */
function rng(seed: string): () => number {
  let h = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 0x01000193);
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Busy stations (more salarymen waiting) roll rush hour more often. */
function rushChance(st: Station): number {
  const suits = st.crowd.filter((c) => c === 'salaryman').length;
  return 0.15 + 0.08 * suits; // 0.15 … 0.71
}

export const EXPRESS_KMH = 52;

export function generateRoute(day: string, salt = 0): DailyRoute {
  const r = rng(`tomare:${day}:${salt}`);
  const int = (lo: number, hi: number) => lo + Math.floor(r() * (hi - lo + 1));
  const n = YAMANOTE.length;
  const start = int(0, n - 1);
  const rainy = r() < 0.3;
  const stations = Array.from({ length: ROUTE_LENGTH }, (_, i) => YAMANOTE[(start + i) % n]).filter(
    (s): s is Station => s !== undefined,
  );

  const stops: StopDef[] = stations.map((st) => {
    const wet = rainy && r() < 0.6;
    const rush = !wet && r() < rushChance(st);
    const g = r();
    const gradientPermil = g < 0.25 ? -int(5, 9) : g < 0.45 ? int(2, 5) : 0;
    const express = r() < 0.2 && !wet; // no express entry onto wet rails
    return {
      id: st.id,
      name: st.name,
      nameJa: st.kanji,
      modifier: wet ? 'wet' : rush ? 'rush' : 'normal',
      gradientPermil,
      entrySpeedKmh: express ? EXPRESS_KMH : int(36, 42),
      cruiseS: int(5, 7) / 2,
      platformLengthM: int(9, 12) * 10,
      overrunLimitM: wet ? int(5, 8) : int(6, 12),
    };
  });
  // Rain only counts as the day's weather when it was actually rolled onto a stop.
  const wetStops = stops.filter((s) => s.modifier === 'wet').length;
  const condition: DayCondition =
    wetStops > 0
      ? 'Rain'
      : stops.filter((s) => s.modifier === 'rush').length >= 2
        ? 'Rush hour'
        : stops.some((s) => s.entrySpeedKmh >= EXPRESS_KMH)
          ? 'Express'
          : 'Clear';
  const number = dayNumber(day);
  const first = stops[0]?.name ?? '';
  const last = stops[stops.length - 1]?.name ?? '';
  return { day, number, salt, stops, condition, title: `Tomare! #${number} · ${first} → ${last} · ${condition}` };
}

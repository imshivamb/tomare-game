import type { Bonus } from './rules';
import { ROUTE_OVERRIDES, type RouteOverride } from './route-overrides';
import { CAUTION_KMH, type StopDef } from './sim/stop';
import { boardNeighbours, station, YAMANOTE, type Station } from './stations';

/**
 * The daily route: a 5-station stretch of the Yamanote loop, in loop order, the same for everyone,
 * seeded from the UTC date (plus an optional salt a moderator can bump to regenerate a day).
 * Key days use a hand-picked stretch instead (src/shared/route-overrides.ts; overrides win).
 * Pure and deterministic: integer hashing only, no clock, no Math.random.
 */

export const ROUTE_LENGTH = 5;
/** Sunday service is one stop longer. */
export const SUNDAY_LENGTH = 6;

/**
 * The day of the week sets the service on generated days (key days keep their hand-picked route):
 * weekdays lean towards rush hour, Saturday runs a rapid that stops at every other station with
 * express entries, Sunday is a quiet, longer run: no rush, no express.
 */
export type Service = 'Weekday' | 'Saturday rapid' | 'Sunday service';

/** Day #1. */
export const EPOCH_DAY = '2026-11-09';

export type DayCondition = 'Clear' | 'Rain' | 'Rush hour' | 'Express' | 'Night';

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
  /** A night-themed day: the scene is lit at night whatever the player's clock (rain still wins). */
  lighting?: 'night';
  /** Set when the day is a hand-picked stretch. */
  featured?: boolean;
  /** The day-of-week service of a generated day (absent on key days and on routes stored before it). */
  service?: Service;
  /** Unlocked by yesterday's community goal: a night run, or one bonus stop at the end. */
  bonus?: Bonus;
  /** The index of the bonus stop. */
  bonusStop?: number;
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

/** 0 = Sunday … 6 = Saturday (1970-01-01 was a Thursday). */
export function weekday(day: string): number {
  return (((dayOrdinal(day) + 4) % 7) + 7) % 7;
}

export function serviceFor(day: string): Service {
  const d = weekday(day);
  return d === 6 ? 'Saturday rapid' : d === 0 ? 'Sunday service' : 'Weekday';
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

/** Busy stations (more salarymen waiting) roll rush hour more often, and more so on weekdays. */
function rushChance(st: Station, weekdayRush = false): number {
  const suits = st.crowd.filter((c) => c === 'salaryman').length;
  return 0.15 + 0.08 * suits + (weekdayRush ? 0.1 : 0); // 0.15 … 0.71, +0.1 on a weekday
}

export const EXPRESS_KMH = 52;

type Rand = () => number;

type RollOpts = { wet: boolean; rush: boolean | null; express: boolean | null; weekdayRush?: boolean };

function rollStop(st: Station, r: Rand, o: RollOpts): StopDef {
  const int = (lo: number, hi: number) => lo + Math.floor(r() * (hi - lo + 1));
  // The order of r() calls is the generator's contract: changing it changes every day's route.
  const wet = o.wet;
  const rush = !wet && (o.rush ?? r() < rushChance(st, o.weekdayRush));
  const g = r();
  const gradientPermil = g < 0.25 ? -int(5, 9) : g < 0.45 ? int(2, 5) : 0;
  const expressRoll = r() < 0.2;
  const express = !wet && (o.express ?? expressRoll); // no express entry onto wet rails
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
}

/** The condition a set of rolled stops adds up to. */
function conditionOf(stops: StopDef[]): DayCondition {
  // Rain only counts as the day's weather when it was actually rolled onto a stop.
  if (stops.some((s) => s.modifier === 'wet')) return 'Rain';
  if (stops.filter((s) => s.modifier === 'rush').length >= 2) return 'Rush hour';
  if (stops.some((s) => s.entrySpeedKmh >= EXPRESS_KMH)) return 'Express';
  return 'Clear';
}

function titled(day: string, salt: number, stops: StopDef[], condition: DayCondition, service?: Service): DailyRoute {
  const number = dayNumber(day);
  const first = stops[0]?.name ?? '';
  const last = stops[stops.length - 1]?.name ?? '';
  // Saturday's rapid is always an express day, so its name says it all; Sunday adds its name.
  const tail = service === 'Saturday rapid' ? service : service === 'Sunday service' ? `Sunday · ${condition}` : condition;
  const route: DailyRoute = { day, number, salt, stops, condition, title: `Tomare! #${number} · ${first} → ${last} · ${tail}` };
  return service ? { ...route, service } : route;
}

/**
 * The stations from one to another along the loop, in travel order: the way that passes `via`
 * if given, otherwise the shorter way round.
 */
export function stretch(from: string, to: string, via?: string): Station[] {
  const a = station(from);
  const b = station(to);
  if (!a || !b) throw new Error(`unknown station ${a ? to : from}`);
  const n = YAMANOTE.length;
  const walk = (dir: 1 | -1) => {
    const out: Station[] = [];
    for (let i = a.index; ; i = (i + dir + n) % n) {
      const st = YAMANOTE[i];
      if (st) out.push(st);
      if (i === b.index) return out;
    }
  };
  const fwd = walk(1);
  const back = walk(-1);
  if (via) return fwd.some((s) => s.id === via) ? fwd : back;
  return fwd.length <= back.length ? fwd : back;
}

/** A hand-picked day: its stretch, with the stop modifiers rolled to fit the chosen condition. */
function overrideRoute(day: string, salt: number, o: RouteOverride): DailyRoute {
  const r = rng(`tomare:${day}:${salt}:featured`);
  const stations = stretch(o.from, o.to, o.via);
  const c = o.condition;
  let stops: StopDef[];
  if (c === undefined) {
    const rainy = r() < 0.3;
    stops = stations.map((st) => rollStop(st, r, { wet: rainy && r() < 0.6, rush: null, express: null }));
  } else {
    stops = stations.map((st, i) =>
      rollStop(st, r, {
        wet: c === 'Rain',
        rush: c === 'Rush hour' ? true : c === 'Clear' || c === 'Express' ? false : null,
        express: c === 'Express' ? i % 2 === 0 : c === 'Clear' || c === 'Rush hour' ? false : null,
      }),
    );
  }
  const condition: DayCondition = c ?? conditionOf(stops);
  const route = titled(day, salt, stops, condition);
  return { ...route, featured: true, ...(c === 'Night' ? { lighting: 'night' as const } : {}) };
}

export function generateRoute(day: string, salt = 0): DailyRoute {
  const o = ROUTE_OVERRIDES[day];
  if (o) return overrideRoute(day, salt, o);
  const r = rng(`tomare:${day}:${salt}`);
  const int = (lo: number, hi: number) => lo + Math.floor(r() * (hi - lo + 1));
  const n = YAMANOTE.length;
  const service = serviceFor(day);
  const start = int(0, n - 1);
  const rainy = r() < 0.3;
  const length = service === 'Sunday service' ? SUNDAY_LENGTH : ROUTE_LENGTH;
  // The rapid passes one station between stops.
  const gap = service === 'Saturday rapid' ? 2 : 1;
  const stations = Array.from({ length }, (_, i) => YAMANOTE[(start + i * gap) % n]).filter(
    (s): s is Station => s !== undefined,
  );
  const stops = stations.map((st, i) => {
    if (service === 'Saturday rapid') return rollStop(st, r, { wet: false, rush: false, express: i % 2 === 0 });
    if (service === 'Sunday service') return rollStop(st, r, { wet: rainy && r() < 0.6, rush: false, express: false });
    return rollStop(st, r, { wet: rainy && r() < 0.6, rush: null, express: null, weekdayRush: true });
  });
  return titled(day, salt, withCaution(day, salt, stops), conditionOf(stops), service);
}

/** How often a generated day has a caution signal before one of its stops. */
export const CAUTION_CHANCE = 0.35;

/**
 * Some days, a yellow signal slows the train before one non-express stop: it comes in at the
 * slowest normal entry speed. Its own seed, so the rest of the day's route is unchanged.
 */
function withCaution(day: string, salt: number, stops: StopDef[]): StopDef[] {
  const r = rng(`tomare:${day}:${salt}:caution`);
  if (r() >= CAUTION_CHANCE) return stops;
  const slow = stops.flatMap((s, i) => (s.entrySpeedKmh < EXPRESS_KMH ? [i] : []));
  const k = slow[Math.floor(r() * slow.length)];
  return stops.map((s, i) => (i === k ? { ...s, caution: true, entrySpeedKmh: CAUTION_KMH } : s));
}

/**
 * The day with the bonus yesterday's drivers unlocked: a night run (night lighting), or one bonus
 * stop, the next station along the way the route was going.
 */
export function withBonus(route: DailyRoute, unlocked: Bonus): DailyRoute {
  if (route.bonus) return route;
  // A day that is already a night run gets the bonus stop instead.
  const bonus: Bonus = unlocked === 'night' && route.lighting === 'night' ? 'extra' : unlocked;
  if (bonus === 'night') return { ...route, bonus, lighting: 'night', title: `${route.title} · Night run` };
  const n = route.stops.length;
  const st = boardNeighbours(
    route.stops.map((s) => s.id),
    n - 1,
  )?.ahead;
  if (!st) return route;
  const stop = rollStop(st, rng(`tomare:${route.day}:${route.salt}:bonus`), { wet: false, rush: null, express: null });
  const stops = [...route.stops, stop];
  const t = titled(route.day, route.salt, stops, route.condition, route.service);
  return { ...route, stops, bonus, bonusStop: n, title: `${t.title} · Bonus stop` };
}

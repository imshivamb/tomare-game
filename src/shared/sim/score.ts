import {
  distanceLevel,
  levelFor,
  levelNeeds,
  levelRule,
  meetsDistance,
  meetsTime,
  nextLevel,
  RULES,
  tierOfLevel,
  type Level,
} from '../rules';
import { DT, KMH } from './params';
import type { SimState } from './sim';
import type { Stop } from './stop';

export type Tier = 'PERFECT' | 'GREAT' | 'GOOD' | 'OK' | 'MISS';
export const TIERS: readonly Tier[] = ['PERFECT', 'GREAT', 'GOOD', 'OK', 'MISS'];

/** Points and comfort. The distance and timing thresholds live in src/shared/rules.ts. */
export const SCORE = {
  comfort: {
    /** Felt decel at standstill, km/h/s: at or below = no kick; at or above = passengers fall. */
    kickOk: 0.7,
    kickFall: 3.4,
    /** Jerk in the final second, km/h/s²: B3→B1 ≈ 3, B5→B1 ≈ 6, N→EB ≈ 12. */
    finalOk: 2,
    finalBad: 8,
    finalFall: 9,
    /** Peak jerk anywhere in the approach, km/h/s²: N→B6 ≈ 9, a wheel slip ≫ 16. */
    runOk: 9,
    runBad: 16,
    /** Points lost at "bad" for each part (sum 100). */
    wKick: 55,
    wFinal: 30,
    wRun: 15,
  },
  points: { PERFECT: 1000, GREAT: 700, GOOD: 400, OK: 150, MISS: 0 } satisfies Record<Tier, number>,
  /** Comfort bonus = comfort% × this; lost if passengers fall. */
  comfortBonusPerPct: 2,
  maxMultiplier: 5,
} as const;

export type Fail = 'overrun' | 'short';

export type NearMiss = { tier: Tier; by: number; unit: 'cm' | 's' };

export type StopScore = {
  /** Judged door vs mark, cm. Positive = past the mark. */
  offsetCm: number;
  /** Arrival vs timetable, s (0.1 s). Positive = late. */
  lateS: number;
  tier: Tier;
  /** The stamp level this stop reaches (same thresholds as the tier); null = none. */
  level: Level | null;
  /** What the distance alone would have earned. */
  distanceTier: Tier;
  /** Set when the time rule lowered the tier. */
  timeCapped: boolean;
  fails: Fail[];
  fell: boolean;
  /** 0..100. */
  comfort: number;
  kickKmhs: number;
  finalJerk: number;
  runJerk: number;
  slipS: number;
  basePoints: number;
  comfortBonus: number;
  /** basePoints + comfortBonus (before the run multiplier). */
  points: number;
  nearMiss: NearMiss | null;
};

function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}
function abs(x: number): number {
  return x < 0 ? -x : x;
}
function round1(x: number): number {
  return Math.round(x * 10) / 10 + 0; // + 0 turns -0 into 0
}

/** Score a finished attempt. Pure; used by the client now and the server replay later. */
export function scoreStop(s: SimState, stop: Stop): StopScore {
  const C = SCORE.comfort;
  const fails: Fail[] = [];
  const offsetM = s.posM - stop.markM;
  const offsetCm = Math.round(offsetM * 100);
  const absCm = abs(offsetCm);

  // A train still rolling at the runaway limit has overrun by definition.
  if (!s.stopped || s.posM > stop.platformEndM) fails.push('overrun');
  else if (-offsetM > RULES.stopShortFailM) fails.push('short');

  const arrive = s.stopTimeS ?? s.tick * DT;
  const lateS = round1(arrive - stop.timetableS);

  const missed = fails.length > 0;
  const level = missed ? null : levelFor(absCm, lateS);
  const tier: Tier = missed ? 'MISS' : tierOfLevel(level);
  const distanceTier: Tier = missed ? 'MISS' : tierOfLevel(distanceLevel(absCm));
  const timeCapped = tier !== distanceTier;

  // Comfort: the kick at standstill, jerk in the final second, and the worst jerk of the approach.
  const kick = (s.stopFelt ?? 0) / KMH;
  const finalJerk = s.finalJerkMax / KMH;
  const runJerk = s.jerkMax / KMH;
  const fell = s.stopped && (kick >= C.kickFall || finalJerk >= C.finalFall);
  const lost =
    C.wKick * clamp01((kick - C.kickOk) / (C.kickFall - C.kickOk)) +
    C.wFinal * clamp01((finalJerk - C.finalOk) / (C.finalBad - C.finalOk)) +
    C.wRun * clamp01((runJerk - C.runOk) / (C.runBad - C.runOk));
  const comfort = !s.stopped || fell ? 0 : Math.round(100 - lost);

  const basePoints = SCORE.points[tier];
  const comfortBonus = tier === 'MISS' || fell ? 0 : comfort * SCORE.comfortBonusPerPct;

  // Near miss: the next level up failed on one count only, and only just.
  let nearMiss: NearMiss | null = null;
  const next = missed ? null : nextLevel(level);
  if (next) {
    const r = levelRule(next);
    const dOk = meetsDistance(next, absCm);
    const tOk = meetsTime(next, lateS);
    if (dOk && !tOk) {
      const by = round1(lateS > 0 ? lateS - r.lateS : -lateS - (r.earlyS ?? 0));
      if (by <= RULES.nearMissS) nearMiss = { tier: r.tier, by, unit: 's' };
    } else if (!dOk && tOk && absCm - r.cm <= RULES.nearMissCm) {
      nearMiss = { tier: r.tier, by: absCm - r.cm, unit: 'cm' };
    }
  }

  return {
    offsetCm,
    lateS,
    tier,
    level,
    distanceTier,
    timeCapped,
    fails,
    fell,
    comfort,
    kickKmhs: round1(kick),
    finalJerk: round1(finalJerk),
    runJerk: round1(runJerk),
    slipS: round1(s.slipTicks * DT),
    basePoints,
    comfortBonus,
    points: basePoints + comfortBonus,
    nearMiss,
  };
}

/** GREAT or better keeps the streak going. */
export function keepsStreak(t: Tier): boolean {
  return t === 'PERFECT' || t === 'GREAT';
}

/**
 * Multiplier in force for each stop: ×1, then +1 after every GREAT-or-better stop (max ×3);
 * anything worse resets it to ×1 for the next stop. One extra entry at the end = the next stop's.
 */
export function multipliers(tiers: readonly (Tier | null)[]): number[] {
  const out: number[] = [];
  let m = 1;
  for (const t of tiers) {
    out.push(m);
    if (t === null) continue;
    m = keepsStreak(t) ? Math.min(SCORE.maxMultiplier, m + 1) : 1;
  }
  out.push(m);
  return out;
}

export type RunTotal = { perStop: { points: number; mult: number; total: number }[]; total: number };

export function runTotal(scores: readonly (StopScore | null)[]): RunTotal {
  const mults = multipliers(scores.map((s) => (s ? s.tier : null)));
  const perStop = scores.map((s, i) => {
    const mult = mults[i] ?? 1;
    const points = s ? s.points : 0;
    return { points, mult, total: points * mult };
  });
  return { perStop, total: perStop.reduce((a, p) => a + p.total, 0) };
}

/** What a tier needs, in words (the stamp level it earns has the same rule). */
export const TIER_RULE: Record<Tier, string> = {
  PERFECT: `${levelNeeds('gold')} (gold stamp)`,
  GREAT: `${levelNeeds('silver')} (silver stamp)`,
  GOOD: `${levelNeeds('ink')} (ink stamp)`,
  OK: `on the platform, at most ${RULES.stopShortFailM} m short (no stamp)`,
  MISS: '',
};

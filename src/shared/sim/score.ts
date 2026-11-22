import { DT, KMH } from './params';
import type { SimState } from './sim';
import type { Stop } from './stop';

export type Tier = 'PERFECT' | 'GREAT' | 'GOOD' | 'OK' | 'MISS';
export const TIERS: readonly Tier[] = ['PERFECT', 'GREAT', 'GOOD', 'OK', 'MISS'];

/** Scoring thresholds. Tune here. */
export const SCORE = {
  /** Distance tiers, |cm| at or below. Beyond GOOD (but on the platform) is OK. */
  perfectCm: 10,
  greatCm: 30,
  goodCm: 100,
  stopShortFailM: 5,
  /** PERFECT and GREAT need |arrival − timetable| within this. */
  onTimeS: 1,
  /** Later than this caps the stop at OK. */
  lateCapS: 5,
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
  /** Near-miss call-outs ("4 cm off PERFECT") only when this close. */
  nearMissCm: 10,
  nearMissS: 1.5,
  maxMultiplier: 3,
} as const;

export type Fail = 'overrun' | 'short';

export type NearMiss = { tier: Tier; by: number; unit: 'cm' | 's' };

export type StopScore = {
  /** Judged door vs mark, cm. Positive = past the mark. */
  offsetCm: number;
  /** Arrival vs timetable, s (0.1 s). Positive = late. */
  lateS: number;
  tier: Tier;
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
function lower(a: Tier, b: Tier): Tier {
  return TIERS.indexOf(a) > TIERS.indexOf(b) ? a : b;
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
  else if (-offsetM > SCORE.stopShortFailM) fails.push('short');

  const arrive = s.stopTimeS ?? s.tick * DT;
  const lateS = round1(arrive - stop.timetableS);
  const absLate = abs(lateS);

  const distanceTier: Tier =
    fails.length > 0
      ? 'MISS'
      : absCm <= SCORE.perfectCm
        ? 'PERFECT'
        : absCm <= SCORE.greatCm
          ? 'GREAT'
          : absCm <= SCORE.goodCm
            ? 'GOOD'
            : 'OK';
  let tier = distanceTier;
  if (tier !== 'MISS') {
    if (lateS > SCORE.lateCapS) tier = lower(tier, 'OK');
    else if (absLate > SCORE.onTimeS) tier = lower(tier, 'GOOD');
  }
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

  let nearMiss: NearMiss | null = null;
  if (timeCapped && (distanceTier === 'PERFECT' || distanceTier === 'GREAT')) {
    const by = round1(absLate - SCORE.onTimeS);
    if (by <= SCORE.nearMissS) nearMiss = { tier: distanceTier, by, unit: 's' };
  } else if (!timeCapped && tier === 'GREAT' && absCm - SCORE.perfectCm <= SCORE.nearMissCm) {
    nearMiss = { tier: 'PERFECT', by: absCm - SCORE.perfectCm, unit: 'cm' };
  } else if (!timeCapped && tier === 'GOOD' && absCm - SCORE.greatCm <= SCORE.nearMissCm) {
    nearMiss = { tier: 'GREAT', by: absCm - SCORE.greatCm, unit: 'cm' };
  }

  return {
    offsetCm,
    lateS,
    tier,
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

/** What a tier needs, in words. */
export const TIER_RULE: Record<Tier, string> = {
  PERFECT: `within ${SCORE.perfectCm} cm and within ±${SCORE.onTimeS} s`,
  GREAT: `within ${SCORE.greatCm} cm and within ±${SCORE.onTimeS} s`,
  GOOD: `within 1 m and at most ${SCORE.lateCapS} s late`,
  OK: `on the platform, at most ${SCORE.stopShortFailM} m short`,
  MISS: '',
};

function fmtGap(cm: number): string {
  const a = abs(cm);
  return a >= 100 ? `${(a / 100).toFixed(1)} m` : `${a} cm`;
}

/**
 * The next tier up and why you missed it, e.g.
 * "GREAT = within 30 cm and within ±1 s. You: 18 cm, +2.4 s (too late)."
 * At PERFECT it restates the rule.
 */
export function nextTierHint(sc: StopScore): string {
  const i = TIERS.indexOf(sc.tier);
  const next: Tier = i <= 0 ? 'PERFECT' : (TIERS[i - 1] ?? 'PERFECT');
  const late = `${sc.lateS > 0 ? '+' : sc.lateS < 0 ? '−' : ''}${abs(sc.lateS).toFixed(1)} s`;
  let dist: string;
  if (sc.fails.includes('overrun')) dist = 'overran the platform';
  else if (sc.fails.includes('short')) dist = `${fmtGap(sc.offsetCm)} short`;
  else dist = fmtGap(sc.offsetCm);
  const you = `You: ${dist}, ${late}`;
  if (sc.tier === 'PERFECT') return `PERFECT = ${TIER_RULE.PERFECT}. ${you}.`;

  const why: string[] = [];
  const absCm = abs(sc.offsetCm);
  const cmLimit = next === 'PERFECT' ? SCORE.perfectCm : next === 'GREAT' ? SCORE.greatCm : SCORE.goodCm;
  if (sc.fails.length > 0) why.push(sc.fails.includes('overrun') ? 'overran' : 'too short');
  else if (next !== 'OK' && absCm > cmLimit) why.push(sc.offsetCm > 0 ? 'too far past' : 'too short');
  if (next === 'PERFECT' || next === 'GREAT') {
    if (sc.lateS > SCORE.onTimeS) why.push('too late');
    else if (sc.lateS < -SCORE.onTimeS) why.push('too early');
  } else if (next === 'GOOD' && sc.lateS > SCORE.lateCapS) {
    why.push('too late');
  }
  return `${next} = ${TIER_RULE[next]}. ${you}${why.length ? ` (${why.join(', ')})` : ''}.`;
}

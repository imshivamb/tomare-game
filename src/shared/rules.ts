import type { Tier } from './sim/score';

/**
 * The stop thresholds, in one place. Stamps and scoring tiers share them, so they always match:
 * ink = GOOD, silver = GREAT, gold = PERFECT. Tune here (the stamp stats menu shows how players do).
 *
 *   level    distance       timing
 *   ink      within 75 cm   no later than +8 s
 *   silver   within 20 cm   within ±4 s
 *   gold     within 10 cm   within ±2 s
 */
export type Level = 'ink' | 'silver' | 'gold';
/** Lowest first. */
export const LEVELS: readonly Level[] = ['ink', 'silver', 'gold'];

export type LevelRule = {
  tier: Tier;
  /** |door − mark| at or below, cm. */
  cm: number;
  /** Seconds early allowed (null = any). */
  earlyS: number | null;
  /** Seconds late allowed. */
  lateS: number;
};

export const RULES = {
  levels: {
    ink: { tier: 'GOOD', cm: 75, earlyS: null, lateS: 8 },
    silver: { tier: 'GREAT', cm: 20, earlyS: 4, lateS: 4 },
    gold: { tier: 'PERFECT', cm: 10, earlyS: 2, lateS: 2 },
  } satisfies Record<Level, LevelRule>,
  /** Stopping more than this short of the mark is a MISS (the doors open onto gravel). */
  stopShortFailM: 5,
  /** Near-miss call-outs ("4 cm off PERFECT") only when this close. */
  nearMissCm: 10,
  nearMissS: 1.5,
  /** What share of daily stops should reach each level (or better), %: the stamp stats compare. */
  target: { ink: [50, 60], silver: [20, 30], gold: [5, 10] } satisfies Record<Level, [number, number]>,
} as const;

export function levelRule(l: Level): LevelRule {
  return RULES.levels[l];
}

export function levelRank(l: Level | null): number {
  return l === null ? -1 : LEVELS.indexOf(l);
}

export function meetsDistance(l: Level, absCm: number): boolean {
  return absCm <= levelRule(l).cm;
}

export function meetsTime(l: Level, lateS: number): boolean {
  const r = levelRule(l);
  return lateS <= r.lateS && (r.earlyS === null || -lateS <= r.earlyS);
}

/** The best level a stopped train (on the platform) reaches, or null. */
export function levelFor(absCm: number, lateS: number): Level | null {
  for (let i = LEVELS.length - 1; i >= 0; i--) {
    const l = LEVELS[i];
    if (l && meetsDistance(l, absCm) && meetsTime(l, lateS)) return l;
  }
  return null;
}

/** The best level the distance alone would reach. */
export function distanceLevel(absCm: number): Level | null {
  for (let i = LEVELS.length - 1; i >= 0; i--) {
    const l = LEVELS[i];
    if (l && meetsDistance(l, absCm)) return l;
  }
  return null;
}

export function tierOfLevel(l: Level | null): Tier {
  return l === null ? 'OK' : levelRule(l).tier;
}

export function levelOfTier(t: Tier): Level | null {
  return LEVELS.find((l) => levelRule(l).tier === t) ?? null;
}

export function nextLevel(l: Level | null): Level | null {
  return LEVELS[levelRank(l) + 1] ?? null;
}

/** "within 10 cm, ±2 s" / "within 75 cm, at most 8 s late". */
export function levelNeeds(l: Level): string {
  const r = levelRule(l);
  const t =
    r.earlyS === null
      ? `at most ${r.lateS} s late`
      : r.earlyS === r.lateS
        ? `±${r.lateS} s`
        : `${r.earlyS} s early to ${r.lateS} s late`;
  return `within ${r.cm} cm, ${t}`;
}

export const LEVEL_NAME: Record<Level, string> = { ink: 'INK', silver: 'SILVER', gold: 'GOLD' };

// ---------------------------------------------------------------- the shared railway

/** Driver ranks, lowest first: earned by counted daily stops and gold stamps (both at least). */
export type Rank = 'Trainee' | 'Driver' | 'Senior Driver' | 'Veteran' | 'Master Driver';
export const RANKS: readonly { rank: Rank; stops: number; golds: number }[] = [
  { rank: 'Trainee', stops: 0, golds: 0 },
  { rank: 'Driver', stops: 10, golds: 0 },
  { rank: 'Senior Driver', stops: 50, golds: 3 },
  { rank: 'Veteran', stops: 150, golds: 10 },
  { rank: 'Master Driver', stops: 300, golds: 20 },
];

export const COMMUNITY = {
  /** A daily stop is on time within this many seconds of the timetable (either way). */
  onTimeS: 2,
  /** Today's community goal: this many PERFECT daily stops across the subreddit. */
  goalPerfects: 25,
  /** How many of today's best drivers race as ghosts at each stop. */
  rivals: 3,
} as const;

export function rankFor(stops: number, golds: number): Rank {
  let r: Rank = 'Trainee';
  for (const x of RANKS) if (stops >= x.stops && golds >= x.golds) r = x.rank;
  return r;
}

/** What the next rank needs, or null at the top. */
export function nextRank(stops: number, golds: number): { rank: Rank; stops: number; golds: number } | null {
  const i = RANKS.findIndex((x) => x.rank === rankFor(stops, golds));
  return RANKS[i + 1] ?? null;
}

/** Tomorrow's bonus when today's goal is met: a night run on even day numbers, a bonus stop on odd. */
export type Bonus = 'night' | 'extra';
export function bonusFor(dayNumber: number): Bonus {
  return dayNumber % 2 === 0 ? 'night' : 'extra';
}
export const BONUS_NAME: Record<Bonus, string> = { night: 'NIGHT RUN', extra: 'BONUS STOP' };

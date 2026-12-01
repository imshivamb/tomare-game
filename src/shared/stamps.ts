import {
  LEVEL_NAME,
  levelNeeds,
  levelOfTier,
  levelRank,
  levelRule,
  LEVELS,
  meetsDistance,
  meetsTime,
  nextLevel,
  RULES,
  type Level,
} from './rules';
import type { StopScore } from './sim/score';

/**
 * Eki stamps: one per station, in three levels (ink, silver, gold), earned only on the daily run.
 * A better stop upgrades the stamp, never downgrades it. Thresholds: src/shared/rules.ts.
 * Independent of SIM_VERSION: a physics change never wipes stamps.
 */
export type StampEntry = { level: Level; count: number };
export type StampBook = { version: 2; stamps: Record<string, StampEntry> };

export function emptyStampBook(): StampBook {
  return { version: 2, stamps: {} };
}

export type StampResult = {
  book: StampBook;
  /** The level this stop reached; null = no stamp. */
  level: Level | null;
  /** The stamp's level before this stop (null = first time). */
  prev: Level | null;
  isNew: boolean;
  upgraded: boolean;
};

/** Record a daily stop at a station: a level adds to the count and upgrades the stamp if better. */
export function addStamp(book: StampBook, stationId: string, level: Level | null): StampResult {
  const old = book.stamps[stationId];
  const prev = old?.level ?? null;
  if (level === null) return { book, level, prev, isNew: false, upgraded: false };
  const best = levelRank(level) > levelRank(prev) ? level : (prev ?? level);
  const entry: StampEntry = { level: best, count: (old?.count ?? 0) + 1 };
  return {
    book: { ...book, stamps: { ...book.stamps, [stationId]: entry } },
    level,
    prev,
    isNew: prev === null,
    upgraded: prev !== null && levelRank(level) > levelRank(prev),
  };
}

/**
 * A stored stamp, current or from version 1 ({ count, best: tier }). Version 1 stamps map to the
 * level their old rule guarantees: PERFECT (10 cm, ±1 s) is gold; GREAT (30 cm, ±1 s) is ink.
 */
export function parseStampEntry(v: unknown): StampEntry | null {
  if (typeof v !== 'object' || v === null || !('count' in v) || typeof v.count !== 'number') return null;
  const count = v.count;
  if ('level' in v) {
    const level = LEVELS.find((l) => l === v.level);
    return level ? { level, count } : null;
  }
  if ('best' in v) {
    if (v.best === 'PERFECT') return { level: 'gold', count };
    if (v.best === 'GREAT') return { level: 'ink', count };
  }
  return null;
}

function fmtDist(cm: number): string {
  const a = Math.abs(cm);
  return a >= 100 ? `${(a / 100).toFixed(1)} m` : `${a} cm`;
}

function fmtTime(lateS: number): string {
  const a = Math.abs(lateS).toFixed(1);
  return lateS > 0 ? `${a} s late` : lateS < 0 ? `${a} s early` : 'on time';
}

/** The timing part of a level's rule ("±2 s" / "at most 8 s late"). */
function needsTime(l: Level): string {
  return levelNeeds(l).replace(/^within \d+ cm, /, '');
}

/**
 * What this stop earned and what the next level needed, e.g.
 *   ["GREAT: silver stamp.", "4 cm, but 2.6 s late: gold needs ±2 s."]
 */
export function levelLines(sc: StopScore): string[] {
  if (sc.tier === 'MISS') {
    const what = sc.fails.includes('overrun') ? 'overran the platform' : `${fmtDist(sc.offsetCm)} short of the mark`;
    return [`MISS: ${what}.`, `Ink needs ${levelNeeds('ink')}.`];
  }
  const earned = sc.level ? `${sc.tier}: ${sc.level} stamp.` : `${sc.tier}: no stamp.`;
  const next = nextLevel(sc.level);
  if (!next) return [earned, `${fmtDist(sc.offsetCm)}, ${fmtTime(sc.lateS)}. Top level.`];
  const absCm = Math.abs(sc.offsetCm);
  const dOk = meetsDistance(next, absCm);
  const tOk = meetsTime(next, sc.lateS);
  const d = fmtDist(sc.offsetCm);
  const t = fmtTime(sc.lateS);
  let line: string;
  if (dOk && !tOk) line = `${d}, but ${t}: ${next} needs ${needsTime(next)}.`;
  else if (!dOk && tOk) line = `${d}, ${t}: ${next} needs within ${levelRule(next).cm} cm.`;
  else line = `${d} and ${t}: ${next} needs ${levelNeeds(next)}.`;
  return [earned, line];
}

/** Stamp book detail for one station: its level and what the next one needs. */
export function stampDetail(entry: StampEntry | undefined): string {
  if (!entry) return `Ink needs ${levelNeeds('ink')}, on the daily run.`;
  const next = nextLevel(entry.level);
  const now = `${LEVEL_NAME[entry.level]} (${entry.count} daily ${entry.count === 1 ? 'stop' : 'stops'}).`;
  return next ? `${now} ${LEVEL_NAME[next]} needs ${levelNeeds(next)}.` : `${now} Top level.`;
}

/** The headline for a stamp moment on the stop card. */
export function stampHeadline(r: { level: Level; isNew: boolean; upgraded: boolean }): string {
  if (r.upgraded) return `UPGRADED TO ${LEVEL_NAME[r.level]}`;
  if (r.isNew) return `NEW ${LEVEL_NAME[r.level]} STAMP`;
  return `${LEVEL_NAME[r.level]} STAMP`;
}

/**
 * What went wrong (or right), in a few words, for the big readout before the result card:
 * judged against the next level up, so it names the thing to fix. "braked too late",
 * "came in too fast", "spot on".
 */
export function stopVerdict(sc: StopScore): string {
  if (sc.fails.includes('overrun')) return 'braked too late';
  if (sc.fails.includes('short')) return 'braked too early';
  const next = nextLevel(sc.level);
  if (!next) return 'spot on';
  const why: string[] = [];
  if (!meetsDistance(next, Math.abs(sc.offsetCm))) why.push(sc.offsetCm > 0 ? 'braked too late' : 'braked too early');
  if (!meetsTime(next, sc.lateS)) why.push(sc.lateS > 0 ? 'too slow at the end' : 'came in too fast');
  return why.length ? why.join(', ') : 'nearly there';
}

/**
 * The run card's hook: the stops that just missed the next level, closest first (a higher level
 * first on a tie). On the daily run they missed a stamp; in practice, a grade.
 * "Missed the Shibuya gold stamp by 4 cm." / "Shibuya: 0.3 s off GREAT."
 */
export function nearMissLines(
  stops: readonly { name: string; score: StopScore | null }[],
  stamps: boolean,
  max = 2,
): string[] {
  const misses = stops.flatMap(({ name, score }) => (score?.nearMiss ? [{ name, nm: score.nearMiss }] : []));
  // Compare cm and seconds on the same footing: how far each is through its own near-miss window.
  const closeness = (nm: { by: number; unit: 'cm' | 's' }) => nm.by / (nm.unit === 'cm' ? RULES.nearMissCm : RULES.nearMissS);
  misses.sort((a, b) => closeness(a.nm) - closeness(b.nm) || levelRank(levelOfTier(b.nm.tier)) - levelRank(levelOfTier(a.nm.tier)));
  return misses.slice(0, max).map(({ name, nm }) => {
    const by = nm.unit === 'cm' ? fmtDist(nm.by) : `${nm.by.toFixed(1)} s`;
    const level = levelOfTier(nm.tier);
    return stamps && level ? `Missed the ${name} ${level} stamp by ${by}.` : `${name}: ${by} off ${nm.tier}.`;
  });
}

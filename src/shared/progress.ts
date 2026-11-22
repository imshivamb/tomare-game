import type { InputLog } from './sim/replay';
import { SCORE, type StopScore, type Tier } from './sim/score';

/**
 * Personal bests and the "how did that compare" lines. Pure: storage lives in the client
 * (localStorage for now, Redis later), this module only decides.
 */

/** Bump when the physics or the scoring change, so stored bests (ghost logs, points) always match the sim. */
export const SIM_VERSION = 3;

export type StopRecord = {
  points: number;
  offsetCm: number;
  lateS: number;
  tier: Tier;
  comfort: number;
  /** The drive itself, replayed as the "your best" ghost. */
  log: InputLog;
};

/** `last` is the previous attempt, for "Better than last try!". Optional: older saves lack it. */
export type StopHistory = { best: StopRecord | null; points: number[]; last?: { points: number; offsetCm: number } };
export type RunHistory = { best: number | null; totals: number[] };
export type Progress = {
  simVersion: number;
  stops: Record<string, StopHistory>;
  run: RunHistory;
};

/** Keep this many past results per stop for ranking. */
const HISTORY_CAP = 100;

export function emptyProgress(): Progress {
  return { simVersion: SIM_VERSION, stops: {}, run: { best: null, totals: [] } };
}

/** "38 cm" / "1.1 m". */
export function fmtDist(cm: number): string {
  const a = Math.abs(cm);
  return a >= 100 ? `${(a / 100).toFixed(1)} m` : `${a} cm`;
}

/** Better = more points; on equal points, closer to the mark. */
export function isBetterStop(s: Pick<StopScore, 'points' | 'offsetCm'>, best: StopRecord | null): boolean {
  if (!best) return true;
  if (s.points !== best.points) return s.points > best.points;
  return Math.abs(s.offsetCm) < Math.abs(best.offsetCm);
}

export type CompareKind = 'first' | 'best' | 'matched' | 'better' | 'off';

export type StopComparison = {
  kind: CompareKind;
  first: boolean;
  /** An all-time best (never on the first attempt). */
  newBest: boolean;
  /** One line comparing this stop to before; null on the first attempt (nothing to compare). */
  line: string | null;
  /** On a new best or a better-than-last try: by how much. */
  improvement: string | null;
};

/** "2.1 m closer" / "+120 pts": what makes `s` better than a previous result. */
function gain(s: StopScore, than: { points: number; offsetCm: number }): string {
  const dCm = Math.abs(than.offsetCm) - Math.abs(s.offsetCm);
  return dCm > 0 ? `${fmtDist(dCm)} closer` : `+${s.points - than.points} pts`;
}

export function compareStop(s: StopScore, h: StopHistory | undefined): StopComparison {
  const best = h?.best ?? null;
  if (!best) return { kind: 'first', first: true, newBest: false, line: null, improvement: null };
  const base = { first: false, newBest: false, improvement: null };
  if (isBetterStop(s, best)) {
    const g = gain(s, best);
    return { ...base, kind: 'best', newBest: true, line: 'NEW BEST!', improvement: `${g} than your best` };
  }
  const dCm = Math.abs(best.offsetCm) - Math.abs(s.offsetCm);
  if (s.points === best.points && dCm === 0) return { ...base, kind: 'matched', line: 'Matched your best' };
  const last = h?.last;
  if (last && isBetterStop(s, { ...best, ...last })) {
    const g = gain(s, last);
    return { ...base, kind: 'better', line: `Better than last try! ${g}`, improvement: g };
  }
  const line = dCm < 0 ? `${fmtDist(-dCm)} off your best` : `${best.points - s.points} pts off your best`;
  return { ...base, kind: 'off', line };
}

export function recordStop(h: StopHistory | undefined, s: StopScore, log: InputLog): StopHistory {
  const prev = h ?? { best: null, points: [] };
  const points = [...prev.points, s.points].slice(-HISTORY_CAP);
  const best = isBetterStop(s, prev.best)
    ? { points: s.points, offsetCm: s.offsetCm, lateS: s.lateS, tier: s.tier, comfort: s.comfort, log }
    : prev.best;
  return { best, points, last: { points: s.points, offsetCm: s.offsetCm } };
}

export type RunComparison = {
  kind: CompareKind;
  first: boolean;
  newBest: boolean;
  line: string | null;
  improvement: string | null;
};

export function compareRun(total: number, h: RunHistory): RunComparison {
  const base = { first: false, newBest: false, improvement: null };
  if (h.best === null) return { ...base, kind: 'first', first: true, line: null };
  if (total > h.best) {
    return { ...base, kind: 'best', newBest: true, line: 'NEW BEST RUN!', improvement: `+${total - h.best} pts over your best` };
  }
  if (total === h.best) return { ...base, kind: 'matched', line: 'Matched your best run' };
  const last = h.totals[h.totals.length - 1];
  if (last !== undefined && total > last) {
    return { ...base, kind: 'better', line: `Better than last run! +${total - last} pts`, improvement: `+${total - last} pts` };
  }
  return { ...base, kind: 'off', line: `${h.best - total} pts off your best` };
}

export function recordRun(h: RunHistory, total: number): RunHistory {
  return {
    best: h.best === null || total > h.best ? total : h.best,
    totals: [...h.totals, total].slice(-HISTORY_CAP),
  };
}

/** Run grade from the total. Five perfect, smooth stops at ×1…×5 make about 18,000; these
 * thresholds are for five stops and scale with the route's length. */
export type Grade = 'S' | 'A' | 'B' | 'C';
export const GRADE_AT: Record<Exclude<Grade, 'C'>, number> = { S: 15000, A: 10000, B: 5000 };

/** How a route of n stops compares with five: the sum of the multipliers a perfect run stacks
 * (×1 … ×5, then ×5), over five stops' 15. A 4-stop day is 10/15, a 7-stop day 25/15. */
export function gradeScale(stops: number): number {
  let m = 0;
  for (let i = 1; i <= stops; i++) m += Math.min(i, SCORE.maxMultiplier);
  return m / 15;
}

export function runGrade(total: number, stops = 5): Grade {
  const k = gradeScale(stops);
  if (total >= GRADE_AT.S * k) return 'S';
  if (total >= GRADE_AT.A * k) return 'A';
  if (total >= GRADE_AT.B * k) return 'B';
  return 'C';
}

/** Spoiler-free emoji scorecard for sharing (emoji only here, never in the game UI). */
export function scorecard(line: string, stops: (StopScore | null)[], total: number): string {
  const cells = stops.map((s) => {
    if (!s) return '⬜';
    const sq =
      s.tier === 'PERFECT' || s.tier === 'GREAT'
        ? '🟩'
        : s.tier === 'MISS'
          ? '🟥'
          : '🟨';
    const cm = s.offsetCm;
    const d = Math.abs(cm) >= 100 ? `${(cm / 100).toFixed(1)}m` : `${cm}cm`;
    const signed = cm > 0 ? `+${d}` : d;
    if (s.fails.includes('overrun')) return `${sq} OVERSHOT`;
    if (s.fails.includes('short')) return `${sq} SHORT ${signed}`;
    return `${sq} ${signed}`;
  });
  return `Tomare! · ${line}\n${cells.join(' ')}\n${total} pts · ${runGrade(total, stops.length)}`;
}

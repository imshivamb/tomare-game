import type { InputLog } from './sim/replay';
import type { StopScore, Tier } from './sim/score';

/**
 * Personal bests and the "how did that compare" lines. Pure: storage lives in the client
 * (localStorage for now, Redis later), this module only decides.
 */

/** Bump when the physics change, so stored best-drive logs (ghosts) are never replayed on a different sim. */
export const SIM_VERSION = 2;

export type StopRecord = {
  points: number;
  offsetCm: number;
  lateS: number;
  tier: Tier;
  comfort: number;
  /** The drive itself, replayed as the "your best" ghost. */
  log: InputLog;
};

export type StopHistory = { best: StopRecord | null; points: number[] };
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

function ordinal(n: number): string {
  const v = n % 100;
  if (v >= 11 && v <= 13) return `${n}th`;
  return `${n}${['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;
}

/** Better = more points; on equal points, closer to the mark. */
export function isBetterStop(s: StopScore, best: StopRecord | null): boolean {
  if (!best) return true;
  if (s.points !== best.points) return s.points > best.points;
  return Math.abs(s.offsetCm) < Math.abs(best.offsetCm);
}

export type StopComparison = {
  first: boolean;
  newBest: boolean;
  /** 1 = best ever. */
  rank: number;
  /** One line comparing this stop to your best, always present. */
  line: string;
  /** Only on a new best: how much better. */
  improvement: string | null;
};

export function compareStop(s: StopScore, h: StopHistory | undefined): StopComparison {
  const best = h?.best ?? null;
  const pts = h?.points ?? [];
  if (!best) {
    return { first: true, newBest: false, rank: 1, line: 'First run at this stop', improvement: null };
  }
  const newBest = isBetterStop(s, best);
  const rank = newBest ? 1 : 1 + pts.filter((p) => p > s.points).length + (s.points === best.points ? 1 : 0);
  const dCm = Math.abs(best.offsetCm) - Math.abs(s.offsetCm);
  const dPts = s.points - best.points;

  let improvement: string | null = null;
  if (newBest) {
    improvement = dCm > 0 ? `${fmtDist(dCm)} closer than your best` : `+${dPts} pts over your best`;
  }

  const tie = !newBest && s.points === best.points && dCm === 0;
  let line: string;
  if (newBest) line = 'Best stop ever!';
  else if (tie) line = 'Matched your best';
  else if (rank <= 3) line = `${ordinal(rank)} best stop ever`;
  else if (dCm < 0) line = `${fmtDist(-dCm)} off your best`;
  else line = `${-dPts} pts off your best`;

  return { first: false, newBest, rank, line, improvement };
}

export function recordStop(h: StopHistory | undefined, s: StopScore, log: InputLog): StopHistory {
  const prev = h ?? { best: null, points: [] };
  const points = [...prev.points, s.points].slice(-HISTORY_CAP);
  const best = isBetterStop(s, prev.best)
    ? { points: s.points, offsetCm: s.offsetCm, lateS: s.lateS, tier: s.tier, comfort: s.comfort, log }
    : prev.best;
  return { best, points };
}

export type RunComparison = { first: boolean; newBest: boolean; line: string; improvement: string | null };

export function compareRun(total: number, h: RunHistory): RunComparison {
  if (h.best === null) return { first: true, newBest: false, line: 'First full run', improvement: null };
  if (total > h.best) {
    return {
      first: false,
      newBest: true,
      line: 'Best run ever!',
      improvement: `+${total - h.best} pts over your best`,
    };
  }
  const rank = 1 + h.totals.filter((t) => t > total).length;
  return {
    first: false,
    newBest: false,
    line: rank <= 3 ? `${ordinal(rank)} best run` : `${h.best - total} pts off your best`,
    improvement: null,
  };
}

export function recordRun(h: RunHistory, total: number): RunHistory {
  return {
    best: h.best === null || total > h.best ? total : h.best,
    totals: [...h.totals, total].slice(-HISTORY_CAP),
  };
}

/** Run grade from the total (max ≈ 7,200 with ×1/×2/×3 on three perfect, smooth stops). */
export type Grade = 'S' | 'A' | 'B' | 'C';
export const GRADE_AT: Record<Exclude<Grade, 'C'>, number> = { S: 6000, A: 4000, B: 2000 };

export function runGrade(total: number): Grade {
  if (total >= GRADE_AT.S) return 'S';
  if (total >= GRADE_AT.A) return 'A';
  if (total >= GRADE_AT.B) return 'B';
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
  return `Tomare! · ${line}\n${cells.join(' ')}\n${total} pts · ${runGrade(total)}`;
}

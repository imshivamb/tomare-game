import {
  compareRun,
  compareStop,
  recordRun,
  recordStop,
  type Progress,
  type RunComparison,
  type StopComparison,
  type StopRecord,
} from '../shared/progress';
import type { InputLog } from '../shared/sim/replay';
import {
  fromDailyStop,
  nextDailyIndex,
  resolveCached,
  stopKey,
  toDailyStop,
  type DailyState,
  type RailStats,
  type RankView,
  type Rival,
  type StreakView,
  type SubmitResponse,
} from '../shared/daily';
import { isBetterStop } from '../shared/progress';
import type { DailyRoute } from '../shared/route-gen';
import { emptyStampBook, type StampBook } from '../shared/stamps';
import { multipliers, runTotal, type RunTotal, type StopScore } from '../shared/sim/score';
import type { Stop, StopDef } from '../shared/sim/stop';

/** Client-side state of today's run: which stop, results so far, attempts (for the pace ghost). */
export class RunState {
  index = 0;
  results: (StopScore | null)[] = [];
  /** Finished attempts per stop, across retries and runs. The ghost appears from the 2nd attempt. */
  attempts: number[] = [];
  private defs: readonly StopDef[] = [];
  route: DailyRoute | null = null;
  /** Set when this run finished the daily run: the streak (with a milestone to celebrate). */
  streakResult: (StreakView & { milestone: number | null }) | null = null;

  constructor(
    public progress: Progress,
    private readonly save: (p: Progress) => void,
  ) {}

  /** Today's route (from the server, or generated locally when offline). */
  setRoute(route: DailyRoute): void {
    this.route = route;
    this.defs = route.stops;
    this.index = 0;
    this.results = this.defs.map(() => null);
    this.attempts = this.defs.map(() => 0);
  }

  /**
   * A daily run left part-way (app closed, another device): carry on at the next uncounted stop,
   * with the counted stops' results in place so the multiplier and total match the server.
   * Returns the stop it resumes at, or null when there is nothing to resume.
   */
  resume(): number | null {
    const d = this.daily;
    if (!d || d.departed || !d.username) return null;
    const next = nextDailyIndex(d.stops);
    if (next === null || next === 0 || next >= this.defs.length) return null;
    this.index = next;
    this.results = this.defs.map((_, i) => {
      const s = i < next ? d.stops[i] : null;
      return s ? fromDailyStop(s) : null;
    });
    this.countedThisRun = this.defs.map((_, i) => i < next);
    return next;
  }

  /** Server bests are the truth; the local copy is a cache (and works offline). */
  mergeBests(bests: DailyState['bests']): void {
    const stops = { ...this.progress.stops };
    for (const [k, h] of Object.entries(bests)) {
      const local = stops[k];
      const best = h.best;
      if (!local || (best && isBetterStop(best, local.best))) stops[k] = h;
    }
    this.progress = { ...this.progress, stops };
    this.save(this.progress);
  }

  /** The server's view of today's daily run; null = offline (practice only). */
  daily: DailyState | null = null;
  /** Stops that counted for the daily run during this run (for the run card). */
  countedThisRun: boolean[] = [];
  /** Set when this run finished the daily run: the total that went on the leaderboard. */
  leaderboardTotal: number | null = null;

  /** Set when this run finished the daily run: the shared railway with your run in it. */
  railResult: RailStats | null = null;
  /** Your driver rank after the last counted stop (with whether it just changed). */
  rankResult: (RankView & { changed: boolean }) | null = null;

  /** Whether the current stop counts: daily (scored), practice, an old post (practice on its own
   * day), offline or logged out. */
  mode(i = this.index): 'daily' | 'practice' | 'departed' | 'offline' | 'guest' {
    if (!this.daily) return 'offline';
    if (this.daily.departed) return 'departed';
    if (!this.daily.username) return 'guest';
    return nextDailyIndex(this.daily.stops) === i ? 'daily' : 'practice';
  }

  /** Today's best drives at a stop by other players (raced as ghosts). */
  rivals(i = this.index): Rival[] {
    return this.daily?.rivals[i] ?? [];
  }

  /**
   * The run card's "race a ghost": the stop you scored least at among those with rival ghosts
   * today (raced against its fastest rival), else the stop you scored least at (your pace and
   * best ghosts). Null before a stop has a result.
   */
  raceTarget(): { index: number; rival: string | null } | null {
    const scored = this.results.flatMap((r, i) => (r ? [{ i, pts: r.points }] : []));
    if (!scored.length) return null;
    const withRivals = scored.filter((x) => this.rivals(x.i).length > 0);
    const pool = withRivals.length ? withRivals : scored;
    const worst = pool.reduce((a, b) => (b.pts < a.pts ? b : a));
    return { index: worst.i, rival: this.rivals(worst.i)[0]?.username ?? null };
  }

  /** A new driver (still a Trainee; offline: no finished run before this one). */
  get firstTimer(): boolean {
    const rank = this.rankResult ?? this.daily?.rank;
    if (rank) return rank.rank === 'Trainee';
    return this.progress.run.totals.length <= 1;
  }

  /** The finished daily run can be shared (once a day, on today's post). */
  get canShare(): boolean {
    const d = this.daily;
    return !!d && !d.departed && !!d.username && !d.shared && nextDailyIndex(d.stops) === null;
  }

  /** The server scored a stop: remember what counted and the new stamp book. */
  applySubmit(i: number, r: SubmitResponse): void {
    if (!this.daily) return;
    this.daily.stamps = r.stamps;
    if (r.counted) {
      this.daily.stops[i] = toDailyStop(r.score);
      this.countedThisRun[i] = true;
    }
    if (r.leaderboardTotal !== null) this.leaderboardTotal = r.leaderboardTotal;
    if (r.streak) {
      this.streakResult = r.streak;
      this.daily.streak = r.streak;
    }
    if (r.rail) {
      this.railResult = r.rail;
      this.daily.rail = r.rail;
    }
    if (r.rank) {
      this.rankResult = r.rank;
      this.daily.rank = r.rank;
    }
  }

  get stamps(): StampBook {
    return this.daily?.stamps ?? emptyStampBook();
  }

  get count(): number {
    return this.defs.length;
  }

  get isLast(): boolean {
    return this.index === this.defs.length - 1;
  }

  /** Resolved lazily: each stop's ideal drive is computed the first time it is needed. */
  stop(i = this.index): Stop {
    const def = this.defs[i];
    if (!def) throw new Error(`no stop ${i}`);
    return resolveCached(def);
  }

  /** Multiplier in force for stop i, from the stops before it. */
  multFor(i = this.index): number {
    return multipliers(this.results.slice(0, i).map((r) => (r ? r.tier : null)))[i] ?? 1;
  }

  /** Your best drive at the current stop (for the "your best" ghost), if any. */
  bestAt(i = this.index): StopRecord | null {
    const def = this.defs[i];
    return def ? (this.progress.stops[stopKey(def)]?.best ?? null) : null;
  }

  /** Records a finished stop in your personal bests (every attempt); compares it first. Saves. */
  record(score: StopScore, log: InputLog): { stop: StopComparison; run: RunComparison | null } {
    this.results[this.index] = score;
    this.attempts[this.index] = (this.attempts[this.index] ?? 0) + 1;
    const id = stopKey(this.stop());
    const h = this.progress.stops[id];
    const stop = compareStop(score, h);
    const stops = { ...this.progress.stops, [id]: recordStop(h, score, log) };
    let run: RunComparison | null = null;
    let runH = this.progress.run;
    if (this.isLast && this.results.every((r) => r !== null)) {
      const total = this.total().total;
      run = compareRun(total, runH);
      runH = recordRun(runH, total);
    }
    this.progress = { ...this.progress, stops, run: runH };
    this.save(this.progress);
    return { stop, run };
  }

  /** Highest multiplier reached in this run. */
  peakMult(): number {
    return Math.max(...this.total().perStop.map((p) => p.mult));
  }

  total(): RunTotal {
    return runTotal(this.results);
  }

  /** Points banked so far (stops before the current one). */
  banked(): number {
    return runTotal(this.results.slice(0, this.index)).total;
  }

  next(): void {
    if (this.index < this.defs.length - 1) this.index++;
  }

  restart(): void {
    this.index = 0;
    this.countedThisRun = [];
    this.leaderboardTotal = null;
    this.streakResult = null;
    this.railResult = null;
    this.rankResult = null;
    this.results = this.defs.map(() => null);
  }
}

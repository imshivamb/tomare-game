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
import { nextDailyIndex, toDailyStop, type DailyState, type SubmitResponse } from '../shared/daily';
import { emptyStampBook, type StampBook } from '../shared/stamps';
import { resolveStop, STAGE1_ROUTE } from '../shared/sim/route';
import { multipliers, runTotal, type RunTotal, type StopScore } from '../shared/sim/score';
import type { Stop, StopDef } from '../shared/sim/stop';

/** Client-side state of the 3-stop run: which stop, results so far, attempts (for the pace ghost). */
export class RunState {
  private readonly stops: (Stop | undefined)[] = [];
  index = 0;
  results: (StopScore | null)[];
  /** Finished attempts per stop, across retries and runs. The ghost appears from the 2nd attempt. */
  attempts: number[];

  constructor(
    public progress: Progress,
    private readonly save: (p: Progress) => void,
    private readonly defs: readonly StopDef[] = STAGE1_ROUTE,
  ) {
    this.results = defs.map(() => null);
    this.attempts = defs.map(() => 0);
  }

  /** The server's view of today's daily run; null = offline (practice only). */
  daily: DailyState | null = null;
  /** Stops that counted for the daily run during this run (for the run card). */
  countedThisRun: boolean[] = [];
  /** Set when this run finished the daily run: the total that went on the leaderboard. */
  leaderboardTotal: number | null = null;

  /** Whether the current stop counts: daily (scored), practice, offline or logged out. */
  mode(i = this.index): 'daily' | 'practice' | 'offline' | 'guest' {
    if (!this.daily) return 'offline';
    if (!this.daily.username) return 'guest';
    return nextDailyIndex(this.daily.stops) === i ? 'daily' : 'practice';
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
    const cached = this.stops[i];
    if (cached) return cached;
    const def = this.defs[i];
    if (!def) throw new Error(`no stop ${i}`);
    const s = resolveStop(def);
    this.stops[i] = s;
    return s;
  }

  /** Multiplier in force for stop i, from the stops before it. */
  multFor(i = this.index): number {
    return multipliers(this.results.slice(0, i).map((r) => (r ? r.tier : null)))[i] ?? 1;
  }

  /** Your best drive at the current stop (for the "your best" ghost), if any. */
  bestAt(i = this.index): StopRecord | null {
    const def = this.defs[i];
    return def ? (this.progress.stops[def.id]?.best ?? null) : null;
  }

  /** The route's stops, for the stamp book. */
  get route(): readonly StopDef[] {
    return this.defs;
  }

  /** Records a finished stop in your personal bests (every attempt); compares it first. Saves. */
  record(score: StopScore, log: InputLog): { stop: StopComparison; run: RunComparison | null } {
    this.results[this.index] = score;
    this.attempts[this.index] = (this.attempts[this.index] ?? 0) + 1;
    const id = this.stop().id;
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
    this.results = this.defs.map(() => null);
  }
}

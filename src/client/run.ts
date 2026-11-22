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
import { addStamp, type StampBook } from '../shared/stamps';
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
    public stamps: StampBook,
    private readonly saveStamps: (b: StampBook) => void,
    private readonly defs: readonly StopDef[] = STAGE1_ROUTE,
  ) {
    this.results = defs.map(() => null);
    this.attempts = defs.map(() => 0);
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

  /** Records a finished stop; compares it to your bests first, stamps a GREAT or better. Saves. */
  record(
    score: StopScore,
    log: InputLog,
  ): { stop: StopComparison; run: RunComparison | null; stamp: { isNew: boolean } | null } {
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
    const st = addStamp(this.stamps, id, score.tier);
    if (st.earned) {
      this.stamps = st.book;
      this.saveStamps(st.book);
    }
    return { stop, run, stamp: st.earned ? { isNew: st.isNew } : null };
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
    this.results = this.defs.map(() => null);
  }
}

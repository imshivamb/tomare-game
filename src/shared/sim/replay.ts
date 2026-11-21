import { clampNotch, type Notch } from './notches';
import { TICK_HZ } from './params';
import { initialState, isFinished, step, type SimState } from './sim';
import type { Conditions, Track } from './stop';

/**
 * A driver's input: lever changes stamped with the sim tick they take effect on.
 * `tick: k` means the notch is the lever position while advancing from tick k.
 */
export type InputEvent = { tick: number; notch: Notch };
export type InputLog = InputEvent[];

/** Safety limit for replays: two simulated minutes. */
export const MAX_TICKS = TICK_HZ * 120;

/** Records lever changes as they happen (client) and replays them (client ghosts, server). */
export class InputRecorder {
  readonly log: InputLog = [];
  private last: Notch = 0;

  /** Call before stepping tick `tick` with the lever at `notch`. Only changes are stored. */
  record(tick: number, notch: Notch): void {
    if (notch === this.last) return;
    this.last = notch;
    this.log.push({ tick, notch });
  }
}

/** Steps a log forward tick by tick (live ghosts) with the same rules as runLog. */
export class LogPlayer {
  private i = 0;
  private notch: Notch = 0;
  state: SimState;

  constructor(
    private readonly log: InputLog,
    private readonly c: Conditions,
  ) {
    this.state = initialState(c);
  }

  step(): SimState {
    while (this.i < this.log.length) {
      const e = this.log[this.i];
      if (!e || e.tick > this.state.tick) break;
      this.notch = e.notch;
      this.i++;
    }
    this.state = step(this.state, this.notch, this.c);
    return this.state;
  }
}

/** Rejects logs a real lever couldn't produce: unsorted, out-of-range notches, negative ticks. */
export function validateLog(log: InputLog): boolean {
  let prev = -1;
  for (const e of log) {
    if (!Number.isInteger(e.tick) || e.tick < 0 || e.tick < prev) return false;
    if (clampNotch(e.notch) !== e.notch) return false;
    prev = e.tick;
  }
  return true;
}

/** Replay a whole log to the end of the attempt. Pure: same inputs, bit-identical result. */
export function runLog(c: Conditions, t: Track, log: InputLog, maxTicks = MAX_TICKS): SimState {
  const p = new LogPlayer(log, c);
  while (!isFinished(p.state, t) && p.state.tick < maxTicks) p.step();
  return p.state;
}

import { clampNotch, type Notch } from './notches';
import { TICK_HZ } from './params';
import { initialState, isFinished, step, type SimState } from './sim';
import type { Station } from './station';

/**
 * A driver's input: lever changes stamped with the sim tick they take effect on.
 * `tick: k` means the notch applies from the step that produces tick k+1 onward,
 * i.e. it is the lever position while advancing from tick k.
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
export function runLog(station: Station, log: InputLog, maxTicks = MAX_TICKS): SimState {
  let s = initialState(station);
  let notch: Notch = 0;
  let i = 0;
  while (!isFinished(s, station) && s.tick < maxTicks) {
    while (i < log.length) {
      const e = log[i];
      if (!e || e.tick > s.tick) break;
      notch = e.notch;
      i++;
    }
    s = step(s, notch);
  }
  return s;
}

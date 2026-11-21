import { notchDecelMps2, type Notch } from './notches';
import { BRAKE_LAG_S, DT, KMH, RUNAWAY_PAST_MARK_M } from './params';
import type { Station } from './station';

/**
 * Deterministic train state. Only + − × ÷ on doubles: identical on every JS engine.
 * No Math.sin/exp/random and no Date anywhere in src/shared/sim (enforced by ESLint).
 */
export type SimState = {
  /** Completed ticks since the approach started. */
  tick: number;
  /** Judged door position, m. */
  posM: number;
  /** m/s, never negative. */
  speed: number;
  /** Applied deceleration after brake lag, m/s². */
  decel: number;
  /** Lever position the driver asked for. */
  notch: Notch;
  stopped: boolean;
  /** Exact stop time in seconds (sub-tick), or null while moving. */
  stopTimeS: number | null;
  /** Applied decel at the instant the wheels stopped, m/s²: the jerk passengers feel. */
  stopDecel: number | null;
};

export function initialState(station: Station): SimState {
  return {
    tick: 0,
    posM: 0,
    speed: station.startSpeedKmh * KMH,
    decel: 0,
    notch: 0,
    stopped: false,
    stopTimeS: null,
    stopDecel: null,
  };
}

const LAG_STEP = DT / BRAKE_LAG_S;

/** Advance one fixed tick with the lever at `notch`. Returns a new state (input is not mutated). */
export function step(s: SimState, notch: Notch): SimState {
  const tick = s.tick + 1;
  if (s.stopped) {
    // Holding brake: once stopped, the train stays put. Decel reads 0 (no motion).
    return { ...s, tick, notch, decel: 0 };
  }

  const target = notchDecelMps2(notch);
  const decel = s.decel + (target - s.decel) * LAG_STEP;
  const v0 = s.speed;
  const v1 = v0 - decel * DT;

  if (v1 > 0) {
    // Trapezoid: exact for constant decel within the tick.
    return {
      ...s,
      tick,
      notch,
      decel,
      speed: v1,
      posM: s.posM + (v0 + v1) * 0.5 * DT,
    };
  }

  // Stops inside this tick: integrate the exact remaining distance and time under `decel`.
  const tStop = v0 / decel;
  return {
    tick,
    notch,
    decel,
    speed: 0,
    posM: s.posM + (v0 * v0) / (2 * decel),
    stopped: true,
    stopTimeS: s.tick * DT + tStop,
    stopDecel: decel,
  };
}

/** True once the attempt is over: stopped, or slid so far past the mark it can't matter. */
export function isFinished(s: SimState, station: Station): boolean {
  return s.stopped || s.posM > station.markM + RUNAWAY_PAST_MARK_M;
}

export function speedKmh(s: SimState): number {
  return s.speed / KMH;
}

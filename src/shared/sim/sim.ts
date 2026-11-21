import { notchDecelMps2, type Notch } from './notches';
import {
  BRAKE_LAG_S,
  COAST_DRAG_KMHS,
  DT,
  FINAL_WINDOW_S,
  G,
  KMH,
  RUNAWAY_PAST_MARK_M,
  SLIP_FORCE,
  SLIP_RECOVER,
} from './params';
import type { Conditions, Track } from './stop';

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
  /** Lagged brake demand for a normally loaded train, m/s² (what the notch asks for, after brake lag). */
  brake: number;
  /** Brake decel passengers feel this tick (after load and slip), m/s². */
  felt: number;
  /** Net decel this tick (felt + drag + gradient), m/s². Negative = speeding up (downhill). */
  decel: number;
  /** Wheels sliding on a wet rail. */
  slipping: boolean;
  /** Lever position the driver asked for. */
  notch: Notch;
  stopped: boolean;
  /** Exact stop time in seconds (sub-tick), or null while moving. */
  stopTimeS: number | null;
  /** Felt decel at the instant the wheels stopped, m/s²: the "kick" when the train halts. */
  stopFelt: number | null;
  /** Largest |Δfelt|/Δt over the approach, m/s³. */
  jerkMax: number;
  /** Largest jerk inside the final second before the stop, m/s³. */
  finalJerkMax: number;
  /** Ticks spent slipping. */
  slipTicks: number;
};

export function initialState(c: Conditions): SimState {
  return {
    tick: 0,
    posM: 0,
    speed: c.entrySpeedKmh * KMH,
    brake: 0,
    felt: 0,
    decel: 0,
    slipping: false,
    notch: 0,
    stopped: false,
    stopTimeS: null,
    stopFelt: null,
    jerkMax: 0,
    finalJerkMax: 0,
    slipTicks: 0,
  };
}

const LAG_STEP = DT / BRAKE_LAG_S;
const DRAG = COAST_DRAG_KMHS * KMH;

/** Advance one fixed tick with the lever at `notch`. Returns a new state (input is not mutated). */
export function step(s: SimState, notch: Notch, c: Conditions): SimState {
  const tick = s.tick + 1;
  if (s.stopped) {
    // Holding brake: once stopped, the train stays put, even on a gradient.
    return { ...s, tick, notch, decel: 0, felt: 0, slipping: false };
  }

  const brake = s.brake + (notchDecelMps2(notch) - s.brake) * LAG_STEP;
  let felt = brake / c.loadFactor;

  let slipping = s.slipping;
  if (c.gripLimitKmhs !== null) {
    const grip = c.gripLimitKmhs * KMH;
    if (!slipping && felt > grip) slipping = true;
    else if (slipping && felt < grip * SLIP_RECOVER) slipping = false;
    if (slipping) felt = grip * SLIP_FORCE;
  }

  const decel = felt + DRAG + (G * c.gradientPermil) / 1000;
  const jerk = abs(felt - s.felt) / DT;
  const v0 = s.speed;
  // Final second: at the current felt decel the train would stop within FINAL_WINDOW_S.
  const inFinal = v0 < felt * FINAL_WINDOW_S;

  const common = {
    tick,
    notch,
    brake,
    felt,
    decel,
    slipping,
    jerkMax: jerk > s.jerkMax ? jerk : s.jerkMax,
    finalJerkMax: inFinal && jerk > s.finalJerkMax ? jerk : s.finalJerkMax,
    slipTicks: s.slipTicks + (slipping ? 1 : 0),
  };

  const v1 = v0 - decel * DT;
  if (v1 > 0) {
    // Trapezoid: exact for constant decel within the tick.
    return {
      ...s,
      ...common,
      speed: v1,
      posM: s.posM + (v0 + v1) * 0.5 * DT,
    };
  }

  // Stops inside this tick (decel > 0 here): exact remaining distance and time under `decel`.
  return {
    ...common,
    speed: 0,
    posM: s.posM + (v0 * v0) / (2 * decel),
    stopped: true,
    stopTimeS: s.tick * DT + v0 / decel,
    stopFelt: felt,
  };
}

function abs(x: number): number {
  return x < 0 ? -x : x;
}

/** True once the attempt is over: stopped, or slid so far past the mark it can't matter. */
export function isFinished(s: SimState, t: Track): boolean {
  return s.stopped || s.posM > t.markM + RUNAWAY_PAST_MARK_M;
}

export function speedKmh(s: SimState): number {
  return s.speed / KMH;
}

/**
 * Where the train stops if the lever stays at `notch` from now on: the same `step` the live sim
 * runs (brake lag, load, slip, gradient included), so the prediction is exact.
 * Returns null if it would not stop within `limitM` metres.
 */
export function predictStop(
  s: SimState,
  notch: Notch,
  c: Conditions,
  limitM = 600,
): { posM: number; timeS: number } | null {
  let p = s;
  const maxPos = s.posM + limitM;
  // 3 simulated minutes at most.
  for (let i = 0; i < 10800 && !p.stopped; i++) {
    p = step(p, notch, c);
    if (p.posM > maxPos) return null;
  }
  return p.stopped && p.stopTimeS !== null ? { posM: p.posM, timeS: p.stopTimeS } : null;
}

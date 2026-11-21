import { notchDecelMps2, type Notch } from './notches';
import { COAST_DRAG_KMHS, DT, G, KMH, TICK_HZ } from './params';
import { InputRecorder, type InputLog } from './replay';
import { initialState, step, type SimState } from './sim';
import type { Conditions } from './stop';

/**
 * The ideal drive: carry speed into the platform, brake late at the strongest notch that won't slip,
 * then feather down in the last seconds (e.g. B6 → B4 → B2 → B1) so the train kisses the mark.
 * Deterministic, so its stop time is the timetable and its input log is the pace ghost.
 */

/** Strongest service notch the ideal driver uses: B6, or lower if the rail can't hold it. */
export function mainNotch(c: Conditions): Notch {
  const notches: Notch[] = [6, 5, 4, 3, 2];
  for (const n of notches) {
    const felt = notchDecelMps2(n) / c.loadFactor;
    if (c.gripLimitKmhs === null || felt < c.gripLimitKmhs * KMH * 0.97) return n;
  }
  return 1;
}

/**
 * Feathering steps after the main notch, and when to take each: ease to the next notch once the train
 * would stop within this many seconds at that notch's decel. Last entry is B1.
 */
const EASE_AT_S = [2.6, 1.6, 0.9];

type Profile = { notches: Notch[]; easeAt: number[] };

function lowerBy(n: Notch, k: number): Notch {
  const v = n - k;
  return v <= 1 ? 1 : v === 2 ? 2 : v === 3 ? 3 : v === 4 ? 4 : v === 5 ? 5 : 6;
}

function profileFor(c: Conditions): Profile {
  const m = mainNotch(c);
  const raw: Notch[] = [m, lowerBy(m, 2), lowerBy(m, 4), 1];
  const notches: Notch[] = [];
  for (const n of raw) if (notches[notches.length - 1] !== n) notches.push(n);
  // Ease thresholds aligned from the end: B1 at 0.9 s, the one before at 1.6 s, ...
  const easeAt = notches.map((_, i) => EASE_AT_S[EASE_AT_S.length - (notches.length - i)] ?? 0);
  return { notches, easeAt };
}

function clampRange(n: number, lo: number, hi: number): Notch {
  const v = n < lo ? lo : n > hi ? hi : n;
  return v <= 0 ? 0 : lowerBy(7, 7 - v);
}

function netDecel(n: Notch, c: Conditions): number {
  return notchDecelMps2(n) / c.loadFactor + COAST_DRAG_KMHS * KMH + (G * c.gradientPermil) / 1000;
}

/** Profile stage for the current speed, never going back up once eased. */
function stageFor(p: Profile, s: SimState, c: Conditions, from: number): number {
  let i = from;
  while (i + 1 < p.notches.length) {
    const next = p.notches[i + 1] ?? 1;
    // Brake force alone (not the gradient): on a downhill this eases earlier, leaving the
    // final notch time to settle through the brake lag.
    const d = notchDecelMps2(next) / c.loadFactor;
    const ease = p.easeAt[i + 1] ?? 0;
    if (s.speed <= d * ease) i++;
    else break;
  }
  return i;
}

/** Where the train stops if it starts the braking profile now. */
function predictProfile(s: SimState, p: Profile, c: Conditions, fromStage = 0): number {
  let st = fromStage;
  let x = s;
  for (let i = 0; i < 10800 && !x.stopped; i++) {
    st = stageFor(p, x, c, st);
    x = step(x, p.notches[st] ?? 1, c);
  }
  return x.posM;
}

export type IdealDrive = { log: InputLog; final: SimState; brakeStartS: number };

export function idealDrive(c: Conditions, markM: number): IdealDrive {
  const p = profileFor(c);
  const rec = new InputRecorder();
  let s = initialState(c);
  let braking = false;
  let stage = 0;
  let brakeStartS = 0;
  let brakeStartTick = 0;
  let notch: Notch = 0;

  while (!s.stopped && s.tick < TICK_HZ * 120 && s.posM < markM + 50) {
    if (!braking) {
      // Commit as late as possible; the final trim absorbs the sub-tick remainder.
      if (predictProfile(s, p, c) >= markM - 0.05) {
        braking = true;
        brakeStartS = s.tick * DT;
        brakeStartTick = s.tick;
      }
    }
    if (braking) {
      // Like a real driver: follow the profile, and every 0.1 s trim one notch either way
      // if the profile from here would stop short of or past the mark.
      stage = stageFor(p, s, c, stage);
      if ((s.tick - brakeStartTick) % 6 === 0) {
        const base = p.notches[stage] ?? 1;
        const last = stage === p.notches.length - 1;
        const pred = predictProfile(s, p, c, stage);
        const want = pred > markM + 0.02 ? base + 1 : pred < markM - 0.02 ? base - 1 : base;
        notch = clampRange(want, last ? 0 : 1, p.notches[0] ?? 1);
      }
    }
    rec.record(s.tick, notch);
    s = step(s, notch, c);
  }
  return { log: rec.log, final: s, brakeStartS };
}

/**
 * Approach length so the ideal drive cruises for `cruiseS` before braking. Iterates because a gradient
 * changes the speed while cruising. Rounded to 0.1 m so stop data stays tidy.
 */
export function approachFor(c: Conditions, cruiseS: number): number {
  const v = c.entrySpeedKmh * KMH;
  let approach = cruiseS * v + (v * v) / (2 * netDecel(mainNotch(c), c)) + 10;
  for (let i = 0; i < 8; i++) {
    const d = idealDrive(c, approach);
    const err = cruiseS - d.brakeStartS;
    if (err > -0.03 && err < 0.03) break;
    approach += err * v;
  }
  return Math.round(approach * 10) / 10;
}

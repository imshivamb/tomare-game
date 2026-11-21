import { describe, expect, it } from 'vitest';
import { idealDrive, mainNotch } from './ideal';
import { clampNotch, NOTCH_DECEL_KMHS, notchDecelMps2, type Notch } from './notches';
import { DT, KMH, TICK_HZ } from './params';
import { runLog, validateLog, type InputLog } from './replay';
import { resolveRoute, STAGE1_ROUTE } from './route';
import { initialState, predictStop, step, type SimState } from './sim';
import { MODIFIERS, type Conditions, type Track } from './stop';

const ticks = (s: number) => Math.round(s * TICK_HZ);
const FLAT: Conditions = { loadFactor: 1, gripLimitKmhs: null, gradientPermil: 0, entrySpeedKmh: 40 };
const TRACK: Track = { markM: 100, platformEndM: 108 };

function hold(c: Conditions, notch: Notch, seconds: number, from = initialState(c)): SimState {
  let s = from;
  for (let i = 0; i < ticks(seconds) && !s.stopped; i++) s = step(s, notch, c);
  return s;
}
function holdToStop(c: Conditions, notch: Notch): SimState {
  let s = initialState(c);
  while (!s.stopped && s.tick < 20000) s = step(s, notch, c);
  return s;
}

describe('notches', () => {
  it('B1..B7 are linear from 0.6 to 4.2 km/h/s, EB 5.0, N 0', () => {
    for (let n = 1; n <= 7; n++) expect(NOTCH_DECEL_KMHS[n]).toBeCloseTo(0.6 * n, 10);
    expect(NOTCH_DECEL_KMHS[8]).toBe(5.0);
    expect(NOTCH_DECEL_KMHS[0]).toBe(0);
  });
});

describe('brake lag', () => {
  it('builds up to ~63% of the target after 0.4 s and ~86% after 0.8 s', () => {
    const target = notchDecelMps2(4);
    let s = hold(FLAT, 4, 0.4);
    expect(s.felt / target).toBeGreaterThan(0.6);
    expect(s.felt / target).toBeLessThan(0.66);
    s = hold(FLAT, 4, 0.4, s);
    expect(s.felt / target).toBeGreaterThan(0.84);
    expect(s.felt / target).toBeLessThan(0.88);
  });

  it('releases with the same lag', () => {
    const held = hold(FLAT, 7, 3);
    const rel = hold(FLAT, 0, 0.4, held);
    expect(rel.felt).toBeLessThan(held.felt * 0.45);
    expect(rel.felt).toBeGreaterThan(held.felt * 0.3);
  });

  it('each notch settles at its target decel', () => {
    for (let n = 1; n <= 8; n++) {
      const notch = clampNotch(n);
      expect(hold(FLAT, notch, 4).felt).toBeCloseTo(notchDecelMps2(notch), 3);
    }
  });
});

describe('motion', () => {
  it('coasting in N on the flat barely slows the train', () => {
    const s = hold(FLAT, 0, 5);
    expect(s.speed / KMH).toBeGreaterThan(39.7);
  });

  it('stops in ~v²/2a plus the lag distance', () => {
    const s = holdToStop(FLAT, 4);
    const v = 40 * KMH;
    const ideal = (v * v) / (2 * notchDecelMps2(4));
    expect(s.posM).toBeGreaterThan(ideal);
    expect(s.posM).toBeLessThan(ideal + v * 0.5);
  });

  it('stops exactly once and then holds position, even downhill', () => {
    const c = { ...FLAT, gradientPermil: -10 };
    let s = holdToStop(c, 7);
    const at = s.posM;
    s = hold(c, 0, 5, s);
    expect(s.posM).toBe(at);
    expect(s.speed).toBe(0);
  });

  it('records sub-tick stop time and the felt decel at the stop', () => {
    const s = holdToStop(FLAT, 5);
    expect(s.stopTimeS!).toBeLessThanOrEqual(s.tick * DT);
    expect(s.stopTimeS!).toBeGreaterThan((s.tick - 1) * DT);
    expect(s.stopFelt).toBeCloseTo(notchDecelMps2(5), 3);
  });
});

describe('modifiers', () => {
  it('rush hour: a 1.3x heavier train needs ~30% more braking distance', () => {
    const rush = { ...FLAT, loadFactor: MODIFIERS.rush.loadFactor };
    const ratio = holdToStop(rush, 5).posM / holdToStop(FLAT, 5).posM;
    expect(ratio).toBeGreaterThan(1.25);
    expect(ratio).toBeLessThan(1.32);
  });

  it('uphill shortens and downhill lengthens the stop', () => {
    const up = holdToStop({ ...FLAT, gradientPermil: 10 }, 4).posM;
    const down = holdToStop({ ...FLAT, gradientPermil: -10 }, 4).posM;
    const flat = holdToStop(FLAT, 4).posM;
    expect(up).toBeLessThan(flat);
    expect(down).toBeGreaterThan(flat);
  });

  it('downhill: releasing the brake lets the train speed up', () => {
    const c = { ...FLAT, gradientPermil: -8 };
    const s = hold(c, 0, 5);
    expect(s.speed / KMH).toBeGreaterThan(40.5);
  });

  const WET = { ...FLAT, gripLimitKmhs: MODIFIERS.wet.gripLimitKmhs };

  it('wet rail: B1–B5 hold, B6 and B7 slip and brake weaker', () => {
    for (const n of [1, 2, 3, 4, 5] as const) expect(hold(WET, n, 3).slipTicks).toBe(0);
    for (const n of [6, 7] as const) {
      const s = hold(WET, n, 3);
      expect(s.slipping).toBe(true);
      expect(s.felt).toBeLessThan(notchDecelMps2(5));
    }
    // Slipping costs distance: B7 on wet stops later than B5.
    expect(holdToStop(WET, 7).posM).toBeGreaterThan(holdToStop(WET, 5).posM);
  });

  it('wet rail: easing off to B5 or lower recovers grip', () => {
    const slipping = hold(WET, 7, 2);
    expect(slipping.slipping).toBe(true);
    const recovered = hold(WET, 4, 1.5, slipping);
    expect(recovered.slipping).toBe(false);
    expect(recovered.felt).toBeGreaterThan(slipping.felt);
  });

  it('a slip shows up as a jerk spike', () => {
    expect(hold(WET, 7, 3).jerkMax).toBeGreaterThan(hold(FLAT, 7, 3).jerkMax * 3);
  });
});

describe('prediction', () => {
  it('predictStop matches actually holding the notch, with lag, load, slip and gradient', () => {
    const conds: Conditions[] = [
      FLAT,
      { ...FLAT, loadFactor: 1.3, gradientPermil: 3 },
      { ...FLAT, gripLimitKmhs: 3.3, gradientPermil: -8 },
    ];
    for (const c of conds) {
      const mid = hold(c, 3, 2);
      for (const n of [2, 5, 7] as const) {
        const p = predictStop(mid, n, c);
        let s = mid;
        while (!s.stopped) s = step(s, n, c);
        expect(p?.posM).toBe(s.posM);
        expect(p?.timeS).toBe(s.stopTimeS);
      }
    }
  });

  it('returns null when the train would not stop (N downhill)', () => {
    expect(predictStop(initialState(FLAT), 0, { ...FLAT, gradientPermil: -8 })).toBeNull();
  });
});

describe('jerk tracking', () => {
  it('feathering at the end keeps the final-second jerk and stop kick low', () => {
    const slam = runLog(FLAT, TRACK, [{ tick: 0, notch: 5 }]);
    // Ease B5 → B3 → B1 as the train slows.
    let s = initialState(FLAT);
    while (!s.stopped) {
      const v = s.speed / KMH;
      const n: Notch = v < 3 ? 1 : v < 8 ? 3 : 5;
      s = step(s, n, FLAT);
    }
    expect(s.stopFelt!).toBeLessThan(slam.stopFelt! * 0.5);
  });

  it('slamming EB in the final second is a big final jerk', () => {
    let s = initialState(FLAT);
    while (s.speed > 0.4) s = step(s, 2, FLAT);
    while (!s.stopped) s = step(s, 8, FLAT);
    expect(s.finalJerkMax / KMH).toBeGreaterThan(9);
  });
});

describe('ideal drive', () => {
  const stops = resolveRoute(STAGE1_ROUTE);

  it('wet rails: the ideal driver never uses a slipping notch', () => {
    expect(mainNotch({ ...FLAT, gripLimitKmhs: 3.3 })).toBe(5);
    expect(mainNotch(FLAT)).toBe(6);
  });

  for (const st of stops) {
    describe(st.id, () => {
      const d = idealDrive(st.conditions, st.markM);

      it('cruises 2–3.5 s, then brakes for 10–16 s', () => {
        expect(d.brakeStartS).toBeGreaterThanOrEqual(2);
        expect(d.brakeStartS).toBeLessThanOrEqual(3.5);
        const braking = (d.final.stopTimeS ?? 0) - d.brakeStartS;
        expect(braking).toBeGreaterThanOrEqual(10);
        expect(braking).toBeLessThanOrEqual(16);
      });

      it('stops within PERFECT range (10 cm) of the mark, without slipping', () => {
        expect(Math.abs(d.final.posM - st.markM)).toBeLessThan(0.1);
        expect(d.final.slipTicks).toBe(0);
      });

      it('defines the timetable', () => {
        expect(Math.abs((d.final.stopTimeS ?? 0) - st.timetableS)).toBeLessThanOrEqual(0.05);
      });

      it('replays bit-identically from its log (the pace ghost)', () => {
        expect(runLog(st.conditions, st, d.log)).toEqual(d.final);
      });

      it('carries speed: still above 25 km/h at 40 m from the mark', () => {
        let x = initialState(st.conditions);
        let i = 0;
        let notch: Notch = 0;
        while (x.posM < st.markM - 40) {
          const ev = d.log[i];
          if (ev && ev.tick === x.tick) {
            notch = ev.notch;
            i++;
          }
          x = step(x, notch, st.conditions);
        }
        expect(x.speed / KMH).toBeGreaterThan(25);
      });
    });
  }

  it('stops vary: different marks, gradients, one downhill', () => {
    const marks = new Set(stops.map((s) => s.markM));
    expect(marks.size).toBe(3);
    expect(stops.some((s) => s.conditions.gradientPermil < 0)).toBe(true);
  });
});

describe('determinism', () => {
  const log: InputLog = [
    { tick: 40, notch: 2 },
    { tick: 200, notch: 7 },
    { tick: 400, notch: 3 },
    { tick: 700, notch: 1 },
    { tick: 800, notch: 0 },
    { tick: 820, notch: 1 },
  ];
  const WETDOWN: Conditions = { ...FLAT, gripLimitKmhs: 3.3, gradientPermil: -8 };

  it('the same log always gives a bit-identical state', () => {
    const a = runLog(WETDOWN, TRACK, log);
    const b = runLog(WETDOWN, TRACK, log);
    expect(Object.is(a.posM, b.posM)).toBe(true);
    expect(b).toEqual(a);
  });

  it('runLog matches stepping by hand (what the client does live)', () => {
    let s = initialState(WETDOWN);
    let notch: Notch = 0;
    let i = 0;
    while (!s.stopped && s.posM < TRACK.markM + 40) {
      const e = log[i];
      if (e && e.tick === s.tick) {
        notch = e.notch;
        i++;
      }
      s = step(s, notch, WETDOWN);
    }
    expect(s).toEqual(runLog(WETDOWN, TRACK, log));
  });

  it('validates logs', () => {
    expect(validateLog(log)).toBe(true);
    expect(validateLog([{ tick: 5, notch: 1 }, { tick: 3, notch: 2 }])).toBe(false);
    expect(validateLog([{ tick: -1, notch: 1 }])).toBe(false);
    expect(validateLog([{ tick: 1.5, notch: 1 }])).toBe(false);
  });
});

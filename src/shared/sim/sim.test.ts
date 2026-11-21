import { describe, expect, it } from 'vitest';
import { clampNotch, NOTCH_DECEL_KMHS, notchDecelMps2, type Notch } from './notches';
import { DT, KMH, TICK_HZ } from './params';
import { runLog, validateLog, type InputLog } from './replay';
import { initialState, step } from './sim';
import { STAGE1_STATION as ST } from './station';

const ticks = (s: number) => Math.round(s * TICK_HZ);

describe('notches', () => {
  it('B1..B7 are linear from 0.6 to 4.2 km/h/s, EB 5.0', () => {
    for (let n = 1; n <= 7; n++) expect(NOTCH_DECEL_KMHS[n]).toBeCloseTo(0.6 * n, 10);
    expect(NOTCH_DECEL_KMHS[8]).toBe(5.0);
    expect(NOTCH_DECEL_KMHS[0]).toBeLessThan(0.1);
  });
});

describe('brake lag', () => {
  it('builds up to ~63% of the target after 0.4 s and ~86% after 0.8 s', () => {
    let s = initialState(ST);
    const target = notchDecelMps2(4);
    for (let i = 0; i < ticks(0.4); i++) s = step(s, 4);
    expect(s.decel / target).toBeGreaterThan(0.6);
    expect(s.decel / target).toBeLessThan(0.66);
    for (let i = 0; i < ticks(0.4); i++) s = step(s, 4);
    expect(s.decel / target).toBeGreaterThan(0.84);
    expect(s.decel / target).toBeLessThan(0.88);
  });

  it('releases with the same lag', () => {
    let s = initialState(ST);
    for (let i = 0; i < ticks(3); i++) s = step(s, 7);
    const held = s.decel;
    for (let i = 0; i < ticks(0.4); i++) s = step(s, 0);
    expect(s.decel).toBeLessThan(held * 0.45);
    expect(s.decel).toBeGreaterThan(held * 0.3);
  });

  it('each notch settles at its target decel', () => {
    for (let n = 1; n <= 8; n++) {
      let s = initialState(ST);
      const notch = clampNotch(n);
      for (let i = 0; i < ticks(4); i++) s = step(s, notch);
      expect(s.decel).toBeCloseTo(notchDecelMps2(notch), 3);
    }
  });
});

describe('motion', () => {
  it('coasting in N barely slows the train', () => {
    let s = initialState(ST);
    for (let i = 0; i < ticks(5); i++) s = step(s, 0);
    expect(s.speed / KMH).toBeGreaterThan(69.7);
    expect(s.posM).toBeCloseTo(5 * 70 * KMH, -1);
  });

  it('B4 held from the start stops in ~v²/2a plus the lag distance', () => {
    const s = runLog(ST, [{ tick: 0, notch: 4 }]);
    const v = 70 * KMH;
    const ideal = (v * v) / (2 * notchDecelMps2(4));
    expect(s.stopped).toBe(true);
    // Lag adds about v · τ metres (the brake reaches full force ~0.4 s "late").
    expect(s.posM).toBeGreaterThan(ideal);
    expect(s.posM).toBeLessThan(ideal + v * 0.5);
  });

  it('stops exactly once and then holds position', () => {
    let s = initialState(ST);
    while (!s.stopped) s = step(s, 7);
    const at = s.posM;
    for (let i = 0; i < 300; i++) s = step(s, 0);
    expect(s.posM).toBe(at);
    expect(s.speed).toBe(0);
  });

  it('records sub-tick stop time and the decel at the stop', () => {
    const s = runLog(ST, [{ tick: 0, notch: 5 }]);
    expect(s.stopTimeS).not.toBeNull();
    expect(s.stopTimeS!).toBeLessThanOrEqual(s.tick * DT);
    expect(s.stopTimeS!).toBeGreaterThan((s.tick - 1) * DT);
    expect(s.stopDecel).toBeCloseTo(notchDecelMps2(5), 3);
  });

  it('easing off before the stop lowers the stop decel', () => {
    const hard = runLog(ST, [{ tick: 0, notch: 4 }]);
    const eased = runLog(ST, [
      { tick: 0, notch: 4 },
      { tick: ticks(25), notch: 1 },
    ]);
    expect(eased.stopDecel!).toBeLessThan(hard.stopDecel! * 0.5);
  });
});

describe('determinism', () => {
  const log: InputLog = [
    { tick: 40, notch: 2 },
    { tick: 200, notch: 5 },
    { tick: 900, notch: 3 },
    { tick: 1500, notch: 1 },
    { tick: 1700, notch: 0 },
    { tick: 1720, notch: 1 },
  ];

  it('the same log always gives a bit-identical state', () => {
    const a = runLog(ST, log);
    const b = runLog(ST, log);
    expect(Object.is(a.posM, b.posM)).toBe(true);
    expect(b).toEqual(a);
  });

  it('runLog matches stepping by hand (what the client does live)', () => {
    let s = initialState(ST);
    let notch: Notch = 0;
    let i = 0;
    while (!s.stopped) {
      const e = log[i];
      if (e && e.tick === s.tick) {
        notch = e.notch;
        i++;
      }
      s = step(s, notch);
    }
    expect(s).toEqual(runLog(ST, log));
  });

  it('validates logs', () => {
    expect(validateLog(log)).toBe(true);
    expect(validateLog([{ tick: 5, notch: 1 }, { tick: 3, notch: 2 }])).toBe(false);
    expect(validateLog([{ tick: -1, notch: 1 }])).toBe(false);
    expect(validateLog([{ tick: 1.5, notch: 1 }])).toBe(false);
  });
});

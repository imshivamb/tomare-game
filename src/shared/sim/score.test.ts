import { describe, expect, it } from 'vitest';
import { idealDrive } from './ideal';
import { type Notch } from './notches';
import { KMH, TICK_HZ } from './params';
import { runLog } from './replay';
import { resolveRoute, STAGE1_ROUTE } from './route';
import { RULES } from '../rules';
import { multipliers, runTotal, scoreStop, type StopScore } from './score';
import { initialState, step, type SimState } from './sim';

const [ST, RUSH, WET] = resolveRoute(STAGE1_ROUTE);
if (!ST || !RUSH || !WET) throw new Error('route');

/** A stopped state `offsetM` from the mark, `lateS` late, stopping with `kickKmhs` and jerks. */
function stoppedAt(
  offsetM: number,
  lateS = 0,
  kickKmhs = 0.5,
  finalJerk = 1,
  runJerk = 7,
): SimState {
  const t = ST!.timetableS + lateS;
  return {
    ...initialState(ST!.conditions),
    tick: Math.ceil(t * TICK_HZ),
    posM: ST!.markM + offsetM,
    speed: 0,
    stopped: true,
    stopTimeS: t,
    stopFelt: kickKmhs * KMH,
    finalJerkMax: finalJerk * KMH,
    jerkMax: runJerk * KMH,
  };
}
const sc = (s: SimState): StopScore => scoreStop(s, ST!);

describe('tiers = stamp levels (src/shared/rules.ts)', () => {
  it('by distance, on time: PERFECT/gold ≤ 10 cm, GREAT/silver ≤ 20 cm, GOOD/ink ≤ 75 cm, then OK', () => {
    const at = (m: number) => sc(stoppedAt(m));
    expect([at(0.1).tier, at(0.1).level]).toEqual(['PERFECT', 'gold']);
    expect([at(-0.11).tier, at(-0.11).level]).toEqual(['GREAT', 'silver']);
    expect(at(0.2).tier).toBe('GREAT');
    expect([at(0.21).tier, at(0.21).level]).toEqual(['GOOD', 'ink']);
    expect(at(-0.75).tier).toBe('GOOD');
    expect([at(0.76).tier, at(0.76).level]).toEqual(['OK', null]);
    expect(at(-4.9).tier).toBe('OK');
  });

  it('timing: gold ±2 s, silver ±4 s, ink at most 8 s late (early is fine)', () => {
    const t = (late: number, m = 0) => sc(stoppedAt(m, late)).level;
    expect([t(2), t(-2), t(2.1), t(-2.1)]).toEqual(['gold', 'gold', 'silver', 'silver']);
    expect([t(4), t(-4), t(4.1), t(-4.1)]).toEqual(['silver', 'silver', 'ink', 'ink']);
    expect([t(8), t(-20), t(8.1)]).toEqual(['ink', 'ink', null]);
    expect(t(8.1, 0.5)).toBeNull();
  });

  it('a time-capped stop says what the distance alone was worth', () => {
    const r = sc(stoppedAt(0.04, 2.6));
    expect(r).toMatchObject({ tier: 'GREAT', level: 'silver', distanceTier: 'PERFECT', timeCapped: true });
  });

  it('overrun past the platform end and > 5 m short are MISS, with no level', () => {
    const over = sc(stoppedAt(ST.platformEndM - ST.markM + 0.01));
    expect(over.tier).toBe('MISS');
    expect(over.level).toBeNull();
    expect(over.fails).toContain('overrun');
    expect(over.points).toBe(0);
    expect(sc(stoppedAt(-5.01)).fails).toContain('short');
  });

  it('a train that never stops is an overrun', () => {
    const s = runLog(ST.conditions, ST, []);
    expect(s.stopped).toBe(false);
    expect(sc(s).tier).toBe('MISS');
  });

  it('signs: past the mark is positive', () => {
    expect(sc(stoppedAt(0.3)).offsetCm).toBe(30);
    expect(sc(stoppedAt(-0.3)).offsetCm).toBe(-30);
  });
});

describe('time rule', () => {
  it('crawling to the mark is late: holding B1 from far out never gets better than OK', () => {
    // Brake early to a crawl, then B1 to the mark: the "safe" drive.
    let s = initialState(ST.conditions);
    while (!s.stopped) {
      const toGo = ST.markM - s.posM;
      const v = s.speed / KMH;
      const n: Notch = v > 8 ? 5 : toGo > 0.3 ? 0 : 3;
      s = step(s, n, ST.conditions);
    }
    const r = sc(s);
    expect(r.lateS).toBeGreaterThan(RULES.levels.ink.lateS);
    expect(r.tier === 'OK' || r.tier === 'MISS').toBe(true);
  });

  it('punctuality reflects the drive: different drives give different arrival times', () => {
    // Regression for "punctuality always shows the same late time".
    const lates = new Set<number>();
    for (const n of [4, 5, 6, 7] as const) {
      let s = initialState(ST.conditions);
      while (!s.stopped && s.tick < 6000) {
        const toGo = ST.markM - s.posM;
        const v = s.speed / KMH;
        // Brake later with stronger notches, ease to B1 near the end.
        const n2: Notch = toGo > 20 + n * 8 ? 0 : v > 5 ? n : 1;
        s = step(s, n2, ST.conditions);
      }
      lates.add(sc(s).lateS);
    }
    expect(lates.size).toBe(4);
  });
});

describe('near misses', () => {
  it('"4 cm off PERFECT"', () => {
    expect(sc(stoppedAt(0.14)).nearMiss).toEqual({ tier: 'PERFECT', by: 4, unit: 'cm' });
  });
  it('"6 cm off GREAT"', () => {
    expect(sc(stoppedAt(-0.26)).nearMiss).toEqual({ tier: 'GREAT', by: 6, unit: 'cm' });
  });
  it('time near miss when the distance was gold', () => {
    expect(sc(stoppedAt(0.02, 2.6)).nearMiss).toEqual({ tier: 'PERFECT', by: 0.6, unit: 's' });
    expect(sc(stoppedAt(0.02, -2.4)).nearMiss).toEqual({ tier: 'PERFECT', by: 0.4, unit: 's' });
  });
  it('no call-out when far away', () => {
    expect(sc(stoppedAt(0.5)).nearMiss).toBeNull();
  });
});

describe('comfort', () => {
  it('a feathered stop is 100', () => {
    expect(sc(stoppedAt(0, 0, 0.6, 1.5, 8)).comfort).toBe(100);
  });

  it('a hard kick at standstill costs the most', () => {
    const b5 = sc(stoppedAt(0, 0, 3.0)).comfort;
    expect(b5).toBeLessThan(60);
  });

  it('a big change of notch in the final second costs points', () => {
    expect(sc(stoppedAt(0, 0, 0.6, 6)).comfort).toBeLessThan(85);
  });

  it('passengers fall on a harsh kick or a final-second slam; the bonus is lost', () => {
    for (const r of [sc(stoppedAt(0, 0, 3.5)), sc(stoppedAt(0, 0, 0.5, 10))]) {
      expect(r.fell).toBe(true);
      expect(r.comfort).toBe(0);
      expect(r.comfortBonus).toBe(0);
    }
  });

  it('the ideal drive of every stop is PERFECT and comfortable', () => {
    for (const stop of [ST, RUSH, WET]) {
      const d = idealDrive(stop.conditions, stop.markM);
      const r = scoreStop(d.final, stop);
      expect(r.tier).toBe('PERFECT');
      expect(r.lateS).toBe(0);
      expect(r.fell).toBe(false);
      // Wet + downhill is the hardest: B1 barely holds on the slope, so the ideal kick is higher there.
      expect(r.comfort).toBeGreaterThanOrEqual(65);
    }
  });

  it('feathering beats holding the notch into the stop (same stop, same time window)', () => {
    const held = scoreStop(
      runLog(ST.conditions, ST, [
        { tick: 150, notch: 6 },
        { tick: 400, notch: 4 },
      ]),
      ST,
    );
    const ideal = scoreStop(idealDrive(ST.conditions, ST.markM).final, ST);
    expect(ideal.comfort).toBeGreaterThan(held.comfort);
  });
});

describe('run multiplier', () => {
  it('×1 → ×5 for consecutive GREAT-or-better stops, capped at ×5', () => {
    expect(multipliers(['PERFECT', 'GREAT', 'PERFECT'])).toEqual([1, 2, 3, 4]);
    expect(multipliers(['PERFECT', 'GREAT', 'PERFECT', 'GREAT', 'PERFECT', 'PERFECT'])).toEqual([1, 2, 3, 4, 5, 5, 5]);
  });
  it('anything worse breaks it', () => {
    expect(multipliers(['GREAT', 'GOOD', 'PERFECT'])).toEqual([1, 2, 1, 2]);
    expect(multipliers(['MISS', 'GREAT', null])).toEqual([1, 1, 2, 2]);
  });
  it('run total applies each stop multiplier', () => {
    const a = sc(stoppedAt(0));
    const b = sc(stoppedAt(0.2));
    const t = runTotal([a, b, a]);
    expect(t.perStop.map((p) => p.mult)).toEqual([1, 2, 3]);
    expect(t.total).toBe(a.points + b.points * 2 + a.points * 3);
  });
});

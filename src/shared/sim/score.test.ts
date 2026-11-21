import { describe, expect, it } from 'vitest';
import { KMH, TICK_HZ } from './params';
import { runLog } from './replay';
import { scoreStop, SCORE } from './score';
import type { SimState } from './sim';
import { STAGE1_STATION as ST } from './station';

/** A stopped state with the door `offsetM` from the mark, arriving `lateS` late, stopping at `jerkKmhs`. */
function stoppedAt(offsetM: number, lateS = 0, jerkKmhs = 0.5): SimState {
  const t = ST.timetableS + lateS;
  return {
    tick: Math.ceil(t * TICK_HZ),
    posM: ST.markM + offsetM,
    speed: 0,
    decel: 0,
    notch: 1,
    stopped: true,
    stopTimeS: t,
    stopDecel: jerkKmhs * KMH,
  };
}

describe('precision', () => {
  it('perfect stop scores 100 and gold', () => {
    const r = scoreStop(stoppedAt(0.02), ST);
    expect(r.offsetCm).toBe(2);
    expect(r.precision).toBe(100);
    expect(r.medal).toBe('gold');
    expect(r.fails).toEqual([]);
  });

  it('signs: past the mark is positive, short is negative', () => {
    expect(scoreStop(stoppedAt(0.3), ST).offsetCm).toBe(30);
    expect(scoreStop(stoppedAt(-0.3), ST).offsetCm).toBe(-30);
  });

  it('falls off with distance; within 50 cm is silver', () => {
    const r = scoreStop(stoppedAt(-0.4), ST);
    expect(r.medal).toBe('silver');
    expect(r.precision).toBeLessThan(100);
    expect(r.precision).toBeGreaterThan(90);
    expect(scoreStop(stoppedAt(1), ST).medal).toBeNull();
    expect(scoreStop(stoppedAt(2), ST).precision).toBeLessThan(scoreStop(stoppedAt(1), ST).precision);
  });

  it('overrun past the platform end fails', () => {
    const r = scoreStop(stoppedAt(ST.platformEndM - ST.markM + 0.01), ST);
    expect(r.fails).toContain('overrun');
    expect(r.precision).toBe(0);
    expect(r.medal).toBeNull();
  });

  it('stopping more than 5 m short fails, 4.9 m does not', () => {
    expect(scoreStop(stoppedAt(-5.01), ST).fails).toContain('short');
    expect(scoreStop(stoppedAt(-4.9), ST).fails).not.toContain('short');
  });

  it('a train that never stops is an overrun', () => {
    const s = runLog(ST, []);
    expect(s.stopped).toBe(false);
    expect(scoreStop(s, ST).fails).toContain('overrun');
  });
});

describe('punctuality', () => {
  it('on time is 100; early and late both cost points', () => {
    expect(scoreStop(stoppedAt(0, 0.3), ST).punctuality).toBe(100);
    expect(scoreStop(stoppedAt(0, 5), ST).punctuality).toBeLessThan(100);
    expect(scoreStop(stoppedAt(0, -5), ST).punctuality).toBe(scoreStop(stoppedAt(0, 5), ST).punctuality);
  });

  it('more than 15 s late fails', () => {
    expect(scoreStop(stoppedAt(0, SCORE.lateFailS + 0.2), ST).fails).toContain('late');
    expect(scoreStop(stoppedAt(0, SCORE.lateFailS - 0.2), ST).fails).not.toContain('late');
  });

  it('gold needs to be within 1 s', () => {
    expect(scoreStop(stoppedAt(0, 2), ST).medal).toBe('silver');
  });
});

describe('comfort', () => {
  it('easing off to B1 or below is perfectly smooth', () => {
    expect(scoreStop(stoppedAt(0, 0, 0.6), ST).comfort).toBe(100);
  });

  it('heavier stops score lower', () => {
    const b3 = scoreStop(stoppedAt(0, 0, 1.8), ST).comfort;
    const b5 = scoreStop(stoppedAt(0, 0, 3.0), ST).comfort;
    expect(b3).toBeLessThan(100);
    expect(b5).toBeLessThan(b3);
  });

  it('B6 or harder into the stop makes passengers fall over', () => {
    const r = scoreStop(stoppedAt(0, 0, 3.6), ST);
    expect(r.fails).toContain('fell');
    expect(r.comfort).toBe(0);
    expect(r.medal).toBeNull();
  });
});

describe('end to end', () => {
  it('an eased stop beats the same stop held at B4', () => {
    const held = scoreStop(runLog(ST, [{ tick: 186, notch: 4 }]), ST);
    const eased = scoreStop(
      runLog(ST, [
        { tick: 186, notch: 4 },
        { tick: 1920, notch: 1 },
      ]),
      ST,
    );
    expect(Math.abs(held.offsetCm)).toBeLessThan(50);
    expect(Math.abs(eased.offsetCm)).toBeLessThan(50);
    expect(eased.comfort).toBeGreaterThan(held.comfort);
  });

  it('the stage-1 station is solvable for gold (B4 then ease to B1)', () => {
    const r = scoreStop(
      runLog(ST, [
        { tick: 186, notch: 4 },
        { tick: 1920, notch: 1 },
      ]),
      ST,
    );
    expect(r.medal).toBe('gold');
  });
});

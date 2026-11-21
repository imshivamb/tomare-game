import { describe, expect, it } from 'vitest';
import {
  compareRun,
  compareStop,
  emptyProgress,
  recordRun,
  recordStop,
  runGrade,
  scorecard,
  type StopHistory,
} from './progress';
import type { StopScore } from './sim/score';

function score(points: number, offsetCm: number, tier: StopScore['tier'] = 'GREAT'): StopScore {
  return {
    offsetCm,
    lateS: 0,
    tier,
    distanceTier: tier,
    timeCapped: false,
    fails: tier === 'MISS' ? ['overrun'] : [],
    fell: false,
    comfort: 90,
    kickKmhs: 0.6,
    finalJerk: 1,
    runJerk: 7,
    slipS: 0,
    basePoints: points,
    comfortBonus: 0,
    points,
    nearMiss: null,
  };
}

describe('stop bests', () => {
  it('first run is not a "new best", just a first', () => {
    const c = compareStop(score(700, 20), undefined);
    expect(c.first).toBe(true);
    expect(c.newBest).toBe(false);
    expect(c.line).toBe('First run at this stop');
  });

  it('a better stop is a NEW BEST with the improvement in cm', () => {
    const h = recordStop(undefined, score(700, 45), []);
    const c = compareStop(score(1000, 7, 'PERFECT'), h);
    expect(c.newBest).toBe(true);
    expect(c.improvement).toBe('38 cm closer than your best');
    expect(c.line).toBe('Best stop ever!');
  });

  it('ranks runner-up stops and measures the gap', () => {
    let h: StopHistory | undefined;
    for (const [p, cm] of [
      [1000, 3],
      [700, 25],
      [400, 80],
      [400, 90],
    ] as const) {
      h = recordStop(h, score(p, cm), []);
    }
    expect(compareStop(score(900, 12), h).line).toBe('2nd best stop ever');
    expect(compareStop(score(150, -113), h).line).toBe('1.1 m off your best');
  });

  it('an identical stop matches your best (not "2nd best")', () => {
    const h = recordStop(undefined, score(1182, -1, 'PERFECT'), []);
    expect(compareStop(score(1182, -1, 'PERFECT'), h).line).toBe('Matched your best');
  });

  it('keeps the best drive log for the ghost', () => {
    const log = [{ tick: 10, notch: 5 as const }];
    const h = recordStop(recordStop(undefined, score(700, 20), log), score(400, 90), []);
    expect(h.best?.log).toEqual(log);
    expect(h.points).toEqual([700, 400]);
  });
});

describe('run bests and grade', () => {
  it('compares runs', () => {
    let r = emptyProgress().run;
    expect(compareRun(3000, r).first).toBe(true);
    r = recordRun(r, 3000);
    expect(compareRun(3500, r)).toMatchObject({ newBest: true, improvement: '+500 pts over your best' });
    expect(compareRun(2500, r).line).toBe('2nd best run');
  });

  it('grades S / A / B / C', () => {
    expect(runGrade(7000)).toBe('S');
    expect(runGrade(4500)).toBe('A');
    expect(runGrade(2100)).toBe('B');
    expect(runGrade(900)).toBe('C');
  });

  it('builds a spoiler-free scorecard', () => {
    const text = scorecard('Yamanote', [score(1182, -1, 'PERFECT'), score(400, 62, 'GOOD'), score(0, 410, 'MISS')], 1982);
    expect(text).toContain('🟩 -1cm');
    expect(text).toContain('🟨 +62cm');
    expect(text).toContain('🟥 OVERSHOT');
    expect(text).toContain('1982 pts · C');
    expect(text).not.toContain('Harajuku');
  });
});

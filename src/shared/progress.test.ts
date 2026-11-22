import { describe, expect, it } from 'vitest';
import {
  compareRun,
  compareStop,
  emptyProgress,
  recordRun,
  recordStop,
  gradeScale,
  runGrade,
  scorecard,
  type StopHistory,
} from './progress';
import { levelOfTier } from './rules';
import type { StopScore } from './sim/score';

function score(points: number, offsetCm: number, tier: StopScore['tier'] = 'GREAT'): StopScore {
  return {
    offsetCm,
    lateS: 0,
    tier,
    level: levelOfTier(tier),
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
  it('says nothing on the first attempt', () => {
    const c = compareStop(score(700, 20), undefined);
    expect(c).toMatchObject({ first: true, newBest: false, kind: 'first', line: null, improvement: null });
  });

  it('an all-time best is NEW BEST with the improvement in cm', () => {
    const h = recordStop(undefined, score(700, 45), []);
    const c = compareStop(score(1000, 7, 'PERFECT'), h);
    expect(c.newBest).toBe(true);
    expect(c.line).toBe('NEW BEST!');
    expect(c.improvement).toBe('38 cm closer than your best');
  });

  it('better than the last try (but not a best)', () => {
    let h = recordStop(undefined, score(1000, 3), []);
    h = recordStop(h, score(150, -330), []);
    const c = compareStop(score(400, 120), h);
    expect(c).toMatchObject({ kind: 'better', newBest: false, line: 'Better than last try! 2.1 m closer' });
  });

  it('worse than both: a small gap to your best', () => {
    let h = recordStop(undefined, score(1000, 3), []);
    h = recordStop(h, score(400, 80), []);
    const c = compareStop(score(150, -113), h);
    expect(c).toMatchObject({ kind: 'off', line: '1.1 m off your best' });
  });

  it('an identical stop matches your best', () => {
    const h = recordStop(undefined, score(1182, -1, 'PERFECT'), []);
    expect(compareStop(score(1182, -1, 'PERFECT'), h).line).toBe('Matched your best');
  });

  it('older saves without a last try still compare', () => {
    const h: StopHistory = { best: { points: 1000, offsetCm: 3, lateS: 0, tier: 'PERFECT', comfort: 90, log: [] }, points: [1000] };
    expect(compareStop(score(400, 80), h).kind).toBe('off');
  });

  it('keeps the best drive log for the ghost', () => {
    const log = [{ tick: 10, notch: 5 as const }];
    const h = recordStop(recordStop(undefined, score(700, 20), log), score(400, 90), []);
    expect(h.best?.log).toEqual(log);
    expect(h.points).toEqual([700, 400]);
    expect(h.last).toEqual({ points: 400, offsetCm: 90 });
  });
});

describe('run bests and grade', () => {
  it('compares runs', () => {
    let r = emptyProgress().run;
    expect(compareRun(3000, r)).toMatchObject({ first: true, line: null });
    r = recordRun(r, 3000);
    expect(compareRun(3500, r)).toMatchObject({ newBest: true, improvement: '+500 pts over your best' });
    r = recordRun(r, 2000);
    expect(compareRun(2500, r).line).toBe('Better than last run! +500 pts');
    expect(compareRun(1500, r).line).toBe('1500 pts off your best');
  });

  it('grades S / A / B / C', () => {
    expect(runGrade(16000)).toBe('S');
    expect(runGrade(12000)).toBe('A');
    expect(runGrade(6000)).toBe('B');
    expect(runGrade(4900)).toBe('C');
  });

  it('grades scale with the route length: the same quality grades the same on 4 or 7 stops', () => {
    expect(gradeScale(5)).toBe(1);
    expect(gradeScale(4)).toBeCloseTo(10 / 15);
    expect(gradeScale(7)).toBeCloseTo(25 / 15);
    expect(runGrade(11000, 4)).toBe('S'); // 4 near-perfect stops at ×1…×4
    expect(runGrade(16000, 7)).toBe('B'); // A needs 16,667 on 7 stops
    expect(runGrade(17000, 7)).toBe('A');
    expect(runGrade(26000, 7)).toBe('S');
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

import { describe, expect, it } from 'vitest';
import { levelFor, levelOfTier, LEVELS, RULES, tierOfLevel } from './rules';
import type { StopScore } from './sim/score';
import {
  addStamp,
  emptyStampBook,
  levelLines,
  nearMissLines,
  parseStampEntry,
  stampDetail,
  stampHeadline,
  stopVerdict,
} from './stamps';

function sc(p: Partial<StopScore>): StopScore {
  const offsetCm = p.offsetCm ?? 0;
  const lateS = p.lateS ?? 0;
  const level = p.fails?.length ? null : levelFor(Math.abs(offsetCm), lateS);
  return {
    offsetCm, lateS, tier: p.fails?.length ? 'MISS' : tierOfLevel(level), level, distanceTier: 'PERFECT',
    timeCapped: false, fails: [], fell: false, comfort: 90, kickKmhs: 0, finalJerk: 0, runJerk: 0, slipS: 0,
    basePoints: 0, comfortBonus: 0, points: 0, nearMiss: null, ...p,
  };
}

describe('the rules', () => {
  it('ink = GOOD, silver = GREAT, gold = PERFECT', () => {
    expect(LEVELS.map((l) => RULES.levels[l].tier)).toEqual(['GOOD', 'GREAT', 'PERFECT']);
    expect(['PERFECT', 'GREAT', 'GOOD', 'OK', 'MISS'].map((t) => levelOfTier(t as StopScore['tier']))).toEqual([
      'gold',
      'silver',
      'ink',
      null,
      null,
    ]);
  });

  it('each level is strictly harder than the one below (a gold stop is also silver and ink)', () => {
    for (let i = 1; i < LEVELS.length; i++) {
      const lo = RULES.levels[LEVELS[i - 1] ?? 'ink'];
      const hi = RULES.levels[LEVELS[i] ?? 'ink'];
      expect(hi.cm).toBeLessThan(lo.cm);
      expect(hi.lateS).toBeLessThanOrEqual(lo.lateS);
    }
  });
});

describe('stamp levels', () => {
  it('the first stamp at a station is new; no level, no stamp', () => {
    const r = addStamp(emptyStampBook(), 'harajuku', 'ink');
    expect(r).toMatchObject({ level: 'ink', prev: null, isNew: true, upgraded: false });
    expect(r.book.stamps.harajuku).toEqual({ level: 'ink', count: 1 });
    const none = addStamp(r.book, 'harajuku', null);
    expect(none.book).toBe(r.book);
    expect(none).toMatchObject({ level: null, isNew: false, upgraded: false });
  });

  it('a better stop upgrades; a worse one never downgrades', () => {
    let r = addStamp(emptyStampBook(), 'shinjuku', 'silver');
    r = addStamp(r.book, 'shinjuku', 'gold');
    expect(r).toMatchObject({ prev: 'silver', upgraded: true, isNew: false });
    r = addStamp(r.book, 'shinjuku', 'ink');
    expect(r).toMatchObject({ prev: 'gold', upgraded: false });
    expect(r.book.stamps.shinjuku).toEqual({ level: 'gold', count: 3 });
  });

  it('each moment has its headline', () => {
    expect(stampHeadline({ level: 'gold', isNew: false, upgraded: true })).toBe('UPGRADED TO GOLD');
    expect(stampHeadline({ level: 'silver', isNew: true, upgraded: false })).toBe('NEW SILVER STAMP');
    expect(stampHeadline({ level: 'ink', isNew: false, upgraded: false })).toBe('INK STAMP');
  });

  it('old stamps (count + best tier) map to the level their old rule guarantees', () => {
    expect(parseStampEntry({ count: 2, best: 'PERFECT' })).toEqual({ level: 'gold', count: 2 });
    expect(parseStampEntry({ count: 1, best: 'GREAT' })).toEqual({ level: 'ink', count: 1 });
    expect(parseStampEntry({ count: 1, level: 'silver' })).toEqual({ level: 'silver', count: 1 });
    expect(parseStampEntry({ count: 1, level: 'platinum' })).toBeNull();
    expect(parseStampEntry('junk')).toBeNull();
  });
});

describe('tier explainer: the level earned, or the near miss', () => {
  it('time was the problem: "4 cm, but 2.6 s late: gold needs ±2 s"', () => {
    expect(levelLines(sc({ offsetCm: 4, lateS: 2.6 }))).toEqual([
      'GREAT: silver stamp.',
      '4 cm, but 2.6 s late: gold needs ±2 s.',
    ]);
  });

  it('distance was the problem', () => {
    expect(levelLines(sc({ offsetCm: -14, lateS: 0.4 }))).toEqual([
      'GREAT: silver stamp.',
      '14 cm, 0.4 s late: gold needs within 10 cm.',
    ]);
  });

  it('both, and ink names its own timing rule', () => {
    expect(levelLines(sc({ offsetCm: 120, lateS: 9.1 }))).toEqual([
      'OK: no stamp.',
      '1.2 m and 9.1 s late: ink needs within 75 cm, at most 8 s late.',
    ]);
    expect(levelLines(sc({ offsetCm: 30, lateS: -5 }))).toEqual([
      'GOOD: ink stamp.',
      '30 cm and 5.0 s early: silver needs within 20 cm, ±4 s.',
    ]);
  });

  it('gold is the top; a MISS says what ink needs', () => {
    expect(levelLines(sc({ offsetCm: 3, lateS: 0 }))).toEqual(['PERFECT: gold stamp.', '3 cm, on time. Top level.']);
    expect(levelLines(sc({ fails: ['overrun'], offsetCm: 900 }))[0]).toBe('MISS: overran the platform.');
    expect(levelLines(sc({ fails: ['short'], offsetCm: -620 }))).toEqual([
      'MISS: 6.2 m short of the mark.',
      'Ink needs within 75 cm, at most 8 s late.',
    ]);
  });

  it('the stamp book says what the next level needs', () => {
    expect(stampDetail(undefined)).toBe('Ink needs within 75 cm, at most 8 s late, on the daily run.');
    expect(stampDetail({ level: 'ink', count: 1 })).toBe('INK (1 daily stop). SILVER needs within 20 cm, ±4 s.');
    expect(stampDetail({ level: 'gold', count: 4 })).toBe('GOLD (4 daily stops). Top level.');
  });
});

describe('the verdict before the result card', () => {
  it('names what to fix, judged against the next level', () => {
    expect(stopVerdict(sc({ offsetCm: 42, lateS: 0.4 }))).toBe('braked too late');
    expect(stopVerdict(sc({ offsetCm: -30, lateS: 0 }))).toBe('braked too early');
    expect(stopVerdict(sc({ offsetCm: 4, lateS: 3.1 }))).toBe('too slow at the end');
    expect(stopVerdict(sc({ offsetCm: 4, lateS: -2.5 }))).toBe('came in too fast');
    expect(stopVerdict(sc({ offsetCm: 120, lateS: 9 }))).toBe('braked too late, too slow at the end');
    expect(stopVerdict(sc({ offsetCm: 3, lateS: 0.5 }))).toBe('spot on');
    expect(stopVerdict(sc({ fails: ['overrun'], offsetCm: 900 }))).toBe('braked too late');
    expect(stopVerdict(sc({ fails: ['short'], offsetCm: -600 }))).toBe('braked too early');
  });
});

describe('near-miss hooks on the run card', () => {
  const at = (name: string, nearMiss: StopScore['nearMiss']) => ({ name, score: sc({ nearMiss }) });

  it('closest first, as missed stamps on the daily run', () => {
    const stops = [
      at('Shibuya', { tier: 'PERFECT', by: 4, unit: 'cm' }),
      at('Ebisu', { tier: 'GREAT', by: 0.3, unit: 's' }),
      at('Osaki', null),
      { name: 'Tamachi', score: null },
    ];
    expect(nearMissLines(stops, true)).toEqual(['Missed the Ebisu silver stamp by 0.3 s.', 'Missed the Shibuya gold stamp by 4 cm.']);
    expect(nearMissLines(stops, false, 1)).toEqual(['Ebisu: 0.3 s off GREAT.']);
    expect(nearMissLines([at('Osaki', null)], true)).toEqual([]);
  });
});

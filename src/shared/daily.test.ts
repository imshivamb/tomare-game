import { describe, expect, it } from 'vitest';
import {
  fmtWait,
  isNightHour,
  isOnTime,
  msToNextTrain,
  nextDailyIndex,
  parseLog,
  railShare,
  type DailyStop,
  type RailStats,
} from './daily';

describe('daily helpers', () => {
  it('night is 18:00 to 06:00 local', () => {
    expect([17, 18, 23, 0, 5, 6, 12].map(isNightHour)).toEqual([false, true, true, true, true, false, false]);
  });

  it('the next counted stop is the first one not driven', () => {
    expect(nextDailyIndex([null, null, null])).toBe(0);
    const s = { tier: 'GREAT' as const, offsetCm: 0, lateS: 0, points: 0 };
    expect(nextDailyIndex([s, null, null])).toBe(1);
    expect(nextDailyIndex([s, s, s])).toBeNull();
  });

  it('parses untrusted logs strictly', () => {
    expect(parseLog([{ tick: 3, notch: 6 }, { tick: 90, notch: 1 }])).toEqual([
      { tick: 3, notch: 6 },
      { tick: 90, notch: 1 },
    ]);
    expect(parseLog([{ tick: 3, notch: 12 }])).toBeNull();
    expect(parseLog([{ tick: 9, notch: 1 }, { tick: 3, notch: 1 }])).toBeNull();
    expect(parseLog('nope')).toBeNull();
  });
});

describe('run card hooks', () => {
  const st = (tier: DailyStop['tier'], lateS: number): DailyStop => ({ tier, offsetCm: 0, lateS, points: 0 });
  const rail = (stops: number, onTime: number): RailStats =>
    ({ drivers: 1, stops, onTime, onTimePct: null, perfects: 0, goal: {} as RailStats['goal'], today: null }) as RailStats;

  it('on time: made the platform within 2 s either way', () => {
    expect([st('GOOD', 2), st('GOOD', -2), st('GOOD', 2.1), st('MISS', 0)].map(isOnTime)).toEqual([true, true, false, false]);
  });

  it('your run raised, lowered or opened the punctuality', () => {
    const mine = [st('PERFECT', 0), st('GREAT', 1), st('GOOD', 5), null];
    // 20 other stops, 10 on time; then your 2 of 3 on time.
    expect(railShare(rail(23, 12), mine)).toEqual({ stops: 3, onTime: 2, perfects: 1, beforePct: 50, afterPct: 52.2 });
    expect(railShare(rail(3, 2), mine)).toMatchObject({ beforePct: null, afterPct: 66.7 });
  });

  it('next train at midnight UTC', () => {
    const t = Date.UTC(2026, 11, 1, 16, 47, 30);
    expect(fmtWait(msToNextTrain(t))).toBe('7h 12m');
    expect(fmtWait(msToNextTrain(Date.UTC(2026, 11, 1, 23, 48)))).toBe('12m');
    expect(fmtWait(msToNextTrain(Date.UTC(2026, 11, 1, 23, 59, 30)))).toBe('under 1m');
    expect(msToNextTrain(Date.UTC(2026, 11, 2))).toBe(86_400_000);
  });
});

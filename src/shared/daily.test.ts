import { describe, expect, it } from 'vitest';
import { isNightHour, nextDailyIndex, parseLog } from './daily';
import { nextTierHint, type StopScore } from './sim/score';

function sc(p: Partial<StopScore>): StopScore {
  return {
    offsetCm: 0, lateS: 0, tier: 'PERFECT', distanceTier: 'PERFECT', timeCapped: false, fails: [], fell: false,
    comfort: 90, kickKmhs: 0, finalJerk: 0, runJerk: 0, slipS: 0, basePoints: 0, comfortBonus: 0, points: 0,
    nearMiss: null, ...p,
  };
}

describe('tier explainer', () => {
  it('names the next tier and what was missing', () => {
    expect(nextTierHint(sc({ tier: 'GOOD', offsetCm: 18, lateS: 2.4 }))).toBe(
      'GREAT = within 30 cm and within ±1 s. You: 18 cm, +2.4 s (too late).',
    );
    expect(nextTierHint(sc({ tier: 'GREAT', offsetCm: -22, lateS: 0.3 }))).toBe(
      'PERFECT = within 10 cm and within ±1 s. You: 22 cm, +0.3 s (too short).',
    );
    expect(nextTierHint(sc({ tier: 'OK', offsetCm: 140, lateS: -1.5 }))).toBe(
      'GOOD = within 1 m and at most 5 s late. You: 1.4 m, −1.5 s (too far past).',
    );
    expect(nextTierHint(sc({ tier: 'MISS', fails: ['overrun'], offsetCm: 900 }))).toBe(
      'OK = on the platform, at most 5 m short. You: overran the platform, 0.0 s (overran).',
    );
  });

  it('at PERFECT it restates the rule', () => {
    expect(nextTierHint(sc({ offsetCm: 4, lateS: 0.2 }))).toBe(
      'PERFECT = within 10 cm and within ±1 s. You: 4 cm, +0.2 s.',
    );
  });
});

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

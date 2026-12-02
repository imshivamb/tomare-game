import { describe, expect, it } from 'vitest';
import { isNightHour, nextDailyIndex, parseLog } from './daily';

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

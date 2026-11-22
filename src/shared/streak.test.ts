import { describe, expect, it } from 'vitest';
import { addDays } from './route-gen';
import { emptyStreak, liveStreak, passAvailable, recordCompletion, weekOf, type StreakState } from './streak';

function play(days: string[]): { s: StreakState; milestones: number[]; passes: number } {
  let s = emptyStreak();
  const milestones: number[] = [];
  let passes = 0;
  for (const d of days) {
    const r = recordCompletion(s, d);
    s = r.state;
    if (r.milestone) milestones.push(r.milestone);
    if (r.usedPass) passes++;
  }
  return { s, milestones, passes };
}
const run = (start: string, n: number) => Array.from({ length: n }, (_, i) => addDays(start, i));

describe('streaks', () => {
  it('weeks start on Monday', () => {
    expect(weekOf('2026-11-22')).toBe('2026-11-16'); // a Sunday
    expect(weekOf('2026-11-23')).toBe('2026-11-23'); // a Monday
  });

  it('counts consecutive days and celebrates 3, 7 and 30', () => {
    const { s, milestones } = play(run('2026-11-01', 30));
    expect(s.current).toBe(30);
    expect(s.best).toBe(30);
    expect(milestones).toEqual([3, 7, 30]);
  });

  it('playing twice in a day changes nothing', () => {
    const { s } = play(['2026-11-20', '2026-11-20']);
    expect(s.current).toBe(1);
  });

  it('one missed day a week is bridged by the rest-day pass', () => {
    // Mon 16, Tue 17, (miss Wed 18), Thu 19
    const { s, passes } = play(['2026-11-16', '2026-11-17', '2026-11-19']);
    expect(s.current).toBe(3);
    expect(passes).toBe(1);
    expect(passAvailable(s, '2026-11-20')).toBe(false);
    expect(passAvailable(s, '2026-11-23')).toBe(true); // next week
  });

  it('a second missed day in the same week breaks it', () => {
    const { s } = play(['2026-11-16', '2026-11-18', '2026-11-20']);
    expect(s.current).toBe(1);
    expect(s.best).toBe(2);
  });

  it('two missed days in a row break it', () => {
    expect(play(['2026-11-16', '2026-11-17', '2026-11-20']).s.current).toBe(1);
  });

  it('the live streak survives until it can no longer be continued', () => {
    const { s } = play(['2026-11-16', '2026-11-17']);
    expect(liveStreak(s, '2026-11-17')).toBe(2);
    expect(liveStreak(s, '2026-11-18')).toBe(2); // play today to extend
    expect(liveStreak(s, '2026-11-19')).toBe(2); // yesterday missed, pass still free
    expect(liveStreak(s, '2026-11-20')).toBe(0);
    expect(liveStreak(emptyStreak(), '2026-11-20')).toBe(0);
  });
});

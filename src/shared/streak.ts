import { addDays, dayOrdinal } from './route-gen';

/**
 * Streaks: consecutive UTC days with a completed daily run. One rest-day pass per calendar week
 * (Monday–Sunday, UTC): a single missed day is bridged automatically if that week's pass is unused.
 * Pure; the server stores the state per user.
 */
export type StreakState = {
  current: number;
  best: number;
  /** Last day a daily run was completed. */
  lastDay: string | null;
  /** Monday of the week whose rest-day pass was used. */
  passWeek: string | null;
};

export const MILESTONES = [3, 7, 30] as const;

export function emptyStreak(): StreakState {
  return { current: 0, best: 0, lastDay: null, passWeek: null };
}

/** Monday of the day's week (1970-01-01 was a Thursday). */
export function weekOf(day: string): string {
  const monIndex = (((dayOrdinal(day) + 3) % 7) + 7) % 7; // 0 = Monday
  return addDays(day, -monIndex);
}

function passFree(s: StreakState, missed: string): boolean {
  return s.passWeek !== weekOf(missed);
}

/** A daily run was completed on `day`. */
export function recordCompletion(
  s: StreakState,
  day: string,
): { state: StreakState; milestone: number | null; usedPass: boolean } {
  if (s.lastDay === day) return { state: s, milestone: null, usedPass: false };
  const gap = s.lastDay === null ? Infinity : dayOrdinal(day) - dayOrdinal(s.lastDay);
  let current = 1;
  let passWeek = s.passWeek;
  let usedPass = false;
  if (gap === 1) current = s.current + 1;
  else if (gap === 2 && passFree(s, addDays(day, -1))) {
    current = s.current + 1;
    passWeek = weekOf(addDays(day, -1));
    usedPass = true;
  }
  const state = { current, best: Math.max(s.best, current), lastDay: day, passWeek };
  const milestone = MILESTONES.find((m) => m === current) ?? null;
  return { state, milestone, usedPass };
}

/** The streak as it stands today: still alive if today's or yesterday's run is done, or if only
 * yesterday was missed and its week's pass is still free. */
export function liveStreak(s: StreakState, today: string): number {
  if (!s.lastDay) return 0;
  const gap = dayOrdinal(today) - dayOrdinal(s.lastDay);
  if (gap <= 1) return s.current;
  if (gap === 2 && passFree(s, addDays(today, -1))) return s.current;
  return 0;
}

/** Is this week's rest-day pass still unused? */
export function passAvailable(s: StreakState, today: string): boolean {
  return s.passWeek !== weekOf(today);
}

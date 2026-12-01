import { describe, expect, it } from 'vitest';
import { fromDailyStop, replayStop, resolveCached, toDailyStop, type DailyState } from '../shared/daily';
import { emptyProgress } from '../shared/progress';
import { generateRoute } from '../shared/route-gen';
import type { InputLog } from '../shared/sim/replay';
import { multipliers } from '../shared/sim/score';
import { RunState } from './run';

const route = generateRoute('2026-11-20');
const ideal = (i: number): InputLog => resolveCached(route.stops[i]!).idealLog;
/** Coasting with no brake: overruns. The ideal drive braked 2 s early: stops short. */
const early = (log: InputLog): InputLog => log.map((e) => ({ tick: Math.max(0, e.tick - 120), notch: e.notch }));
const LOGS: InputLog[] = [ideal(0), [], early(ideal(2)), ideal(3), ideal(4)];

function daily(counted: number): DailyState {
  const stops = route.stops.map((d, i) => (i < counted ? toDailyStop(replayStop(d, LOGS[i]!)) : null));
  return { day: '2026-11-20', route, username: 'driver', stops, departed: null } as unknown as DailyState;
}

/** What the server puts on the leaderboard (as in src/server/core/daily.ts dailyTotal). */
function dailyTotal(stops: DailyState['stops']): number {
  const m = multipliers(stops.map((s) => (s ? s.tier : null)));
  return stops.reduce((sum, s, i) => sum + (s ? s.points * (m[i] ?? 1) : 0), 0);
}

function runWith(d: DailyState | null): RunState {
  const r = new RunState(emptyProgress(), () => {});
  r.daily = d;
  r.setRoute(route);
  return r;
}

describe('a counted stop back as a score', () => {
  it('keeps what the server stored and derives the fails', () => {
    const fails = LOGS.slice(0, 3).map((log, i) => {
      const s = replayStop(route.stops[i]!, log);
      const back = fromDailyStop(toDailyStop(s));
      for (const k of ['tier', 'offsetCm', 'lateS', 'points', 'level', 'fails', 'basePoints', 'comfortBonus'] as const) {
        expect(back[k]).toEqual(s[k]);
      }
      return back.fails;
    });
    expect(fails).toEqual([[], ['overrun'], ['short']]);
  });
});

describe('resuming a daily run', () => {
  it('starts at the next uncounted stop with the counted results in place', () => {
    const d = daily(3);
    const r = runWith(d);
    expect(r.resume()).toBe(3);
    expect(r.index).toBe(3);
    expect(r.mode()).toBe('daily');
    expect(r.results.map((s) => s?.tier ?? null)).toEqual([...d.stops.slice(0, 3).map((s) => s!.tier), null, null]);
    expect(r.countedThisRun).toEqual([true, true, true, false, false]);
    expect(r.banked()).toBe(dailyTotal(d.stops));
  });

  it('the finished run total matches the server leaderboard total', () => {
    const d = daily(5);
    const r = runWith({ ...d, stops: [...d.stops.slice(0, 4), null] });
    expect(r.resume()).toBe(4);
    r.record(replayStop(route.stops[4]!, LOGS[4]!), LOGS[4]!);
    expect(r.total().total).toBe(dailyTotal(d.stops));
  });

  it('nothing to resume: not started, finished, logged out, old post or offline', () => {
    expect(runWith(daily(0)).resume()).toBeNull();
    expect(runWith(daily(5)).resume()).toBeNull();
    expect(runWith({ ...daily(2), username: null }).resume()).toBeNull();
    expect(runWith({ ...daily(2), departed: { todayPostId: null } }).resume()).toBeNull();
    expect(runWith(null).resume()).toBeNull();
    const r = runWith(daily(0));
    r.resume();
    expect(r.index).toBe(0);
  });
});

describe('race a ghost', () => {
  it('your weakest stop with rivals, else your weakest stop', () => {
    const d = { ...daily(0), rivals: route.stops.map(() => []) } as DailyState;
    const r = runWith(d);
    expect(r.raceTarget()).toBeNull();
    LOGS.forEach((log, i) => {
      r.index = i;
      r.record(replayStop(route.stops[i]!, log), log);
    });
    // Stops 1 (overrun) and 2 (short) score least; with no rivals, the first of the weakest.
    expect(r.raceTarget()).toEqual({ index: 1, rival: null });
    d.rivals[3] = [{ username: 'fast', points: 1200, tier: 'PERFECT', log: [] }];
    expect(r.raceTarget()).toEqual({ index: 3, rival: 'fast' });
  });
});

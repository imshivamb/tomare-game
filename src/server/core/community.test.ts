import { describe, expect, it } from 'vitest';
import { replayStop, resolveCached } from '../../shared/daily';
import { addDays, generateRoute, withBonus } from '../../shared/route-gen';
import { bonusFor, COMMUNITY, rankFor } from '../../shared/rules';
import type { InputLog } from '../../shared/sim/replay';
import {
  claimShare,
  getPostDay,
  loadRank,
  loadRivals,
  railStats,
  releaseShare,
  routeFor,
  shareText,
  shiftReport,
} from './community';
import { getPostId, loadDailyStops, loadStamps, setPostId, submitStop } from './daily';
import { fakeStore } from './fake-store.test-helper';

const DAY = '2026-11-22';
const route = generateRoute(DAY);
const ideal = (i: number): InputLog => {
  const d = route.stops[i];
  return d ? resolveCached(d).idealLog : [];
};
const as = (name: string) => ({ day: DAY, userId: `t2_${name}`, username: name });
/** A drive that brakes a little late: same stop, fewer points than the ideal. */
const late = (i: number): InputLog => ideal(i).map((e) => ({ ...e, tick: e.tick + 12 }));

async function fullRun(store: ReturnType<typeof fakeStore>, name: string, log = ideal) {
  for (let i = 0; i < route.stops.length; i++) await submitStop(store, { ...as(name), index: i, log: log(i) });
}

describe('old posts play their own day', () => {
  it('a post is tied to its day', async () => {
    const store = fakeStore();
    await setPostId(store, DAY, 't3_old');
    expect(await getPostDay(store, 't3_old')).toBe(DAY);
    expect(await getPostId(store, DAY)).toBe('t3_old');
    expect(await getPostDay(store, 't3_unknown')).toBeNull();
  });

  it('practice on an old day only records bests: nothing counts, no ghost, no railway', async () => {
    const store = fakeStore();
    const r = await submitStop(store, { ...as('a'), index: 0, log: ideal(0), practiceOnly: true });
    expect(r).toMatchObject({ counted: false, stamp: null, rail: null, rank: null });
    expect((await loadDailyStops(store, DAY, 't2_a', 5))[0]).toBeNull();
    expect((await loadRivals(store, DAY, 5, null))[0]).toEqual([]);
    expect((await railStats(store, DAY)).stops).toBe(0);
  });
});

describe('ghosts of real players', () => {
  it("each stop's top 3 counted drives of other players, best first, with their verified logs", async () => {
    const store = fakeStore();
    for (const [name, log] of [
      ['ace', ideal],
      ['bob', late],
      ['cat', ideal],
      ['dan', late],
    ] as const) {
      await submitStop(store, { ...as(name), index: 0, log: log(0) });
    }
    await submitStop(store, { ...as('ace'), index: 0, log: late(0) }); // a retry is practice: not a ghost
    const rivals = await loadRivals(store, DAY, 5, 'cat');
    expect(rivals).toHaveLength(5);
    const row = rivals[0] ?? [];
    expect(row).toHaveLength(COMMUNITY.rivals);
    expect(row.map((r) => r.username)).not.toContain('cat');
    expect(row[0]?.username).toBe('ace');
    expect(row[0]?.log).toEqual(ideal(0));
    // the stored log replays to the stored score
    for (const r of row) expect(replayStop(route.stops[0] ?? route.stops[0]!, r.log).points).toBe(r.points);
    expect(rivals[1]).toEqual([]);
  });
});

describe('the shared railway', () => {
  it("every counted stop and finished run adds to today's numbers", async () => {
    const store = fakeStore();
    await fullRun(store, 'ace');
    await submitStop(store, { ...as('bob'), index: 0, log: [] }); // a MISS
    const r = await railStats(store, DAY);
    expect(r).toMatchObject({ drivers: 1, stops: 6, perfects: 5, today: null });
    expect(r.onTimePct).toBe(83); // 5 of 6
    expect(r.goal).toEqual({ target: COMMUNITY.goalPerfects, perfects: 5, met: false, bonus: bonusFor(15) });
  });

  it("meeting the goal unlocks tomorrow's bonus, announced, and tomorrow's route runs with it", async () => {
    const store = fakeStore();
    for (let k = 0; k < COMMUNITY.goalPerfects; k++) await submitStop(store, { ...as(`p${k}`), index: 0, log: ideal(0) });
    expect((await railStats(store, DAY)).goal.met).toBe(true);
    const tomorrow = addDays(DAY, 1);
    const t = await routeFor(store, tomorrow);
    expect(t.bonus).toBe(bonusFor(15));
    expect((await railStats(store, tomorrow)).today).toBe(t.bonus);
    expect(await routeFor(store, DAY)).toEqual(route); // today is untouched
  });

  it('a night run lights the day at night; a bonus stop continues the way the route goes', () => {
    const night = withBonus(route, 'night');
    expect(night).toMatchObject({ bonus: 'night', lighting: 'night' });
    expect(night.title).toBe(`${route.title} · Night run`);
    const back = generateRoute('2026-12-01'); // Shibuya → Shinjuku, the other way round the loop
    const extra = withBonus(back, 'extra');
    expect(extra.stops.map((s) => s.id)).toEqual(['shibuya', 'harajuku', 'yoyogi', 'shinjuku', 'shinokubo']);
    expect(extra.bonusStop).toBe(4);
    expect(extra.title).toBe('Tomare! #23 · Shibuya → Shin-Okubo · Clear · Bonus stop');
    expect(withBonus(extra, 'night')).toBe(extra); // one bonus a day
  });
});

describe('driver rank', () => {
  it('Trainee → Driver → Senior Driver → Veteran → Master Driver, from stops and gold stamps', () => {
    expect(rankFor(0, 0)).toBe('Trainee');
    expect(rankFor(10, 0)).toBe('Driver');
    expect(rankFor(60, 2)).toBe('Driver'); // stops alone are not enough
    expect(rankFor(60, 3)).toBe('Senior Driver');
    expect(rankFor(150, 10)).toBe('Veteran');
    expect(rankFor(999, 30)).toBe('Master Driver');
  });

  it('counted stops add up; the stop that crosses a threshold reports the promotion', async () => {
    const store = fakeStore();
    const seen: boolean[] = [];
    for (let d = 0; d < 2; d++) {
      const day = addDays(DAY, d);
      const r = generateRoute(day);
      for (let i = 0; i < r.stops.length; i++) {
        const def = r.stops[i];
        const res = await submitStop(store, { day, userId: 't2_a', username: 'a', index: i, log: def ? resolveCached(def).idealLog : [] });
        seen.push(res?.rank?.changed ?? false);
      }
    }
    expect(seen.indexOf(true)).toBe(9); // the 10th counted stop makes you a Driver
    const rank = await loadRank(store, 't2_a', await loadStamps(store, 't2_a'));
    expect(rank).toMatchObject({ rank: 'Driver', stops: 10, next: { rank: 'Senior Driver' } });
  }, 30000);
});

describe('share and the shift report', () => {
  it('one share per user per day (a failed post frees it)', async () => {
    const store = fakeStore();
    expect(await claimShare(store, DAY, 't2_a')).toBe(true);
    expect(await claimShare(store, DAY, 't2_a')).toBe(false);
    await releaseShare(store, DAY, 't2_a');
    expect(await claimShare(store, DAY, 't2_a')).toBe(true);
    expect(await claimShare(store, DAY, 't2_b')).toBe(true);
  });

  it('the shared scorecard is spoiler-free: squares, total and grade, no stations or distances', async () => {
    const store = fakeStore();
    await fullRun(store, 'ace');
    const stops = await loadDailyStops(store, DAY, 't2_ace', 5);
    const text = shareText(route, stops, 17700, 'ace');
    expect(text).toBe('u/ace drove Tomare! #14\n\n🟩🟩🟩🟩🟩 17,700 pts · S');
    for (const s of route.stops) expect(text).not.toContain(s.name);
  });

  it("the day's highlights: on-time %, best driver, most golds, longest overrun, the goal", async () => {
    const store = fakeStore();
    await fullRun(store, 'ace');
    await submitStop(store, { ...as('bob'), index: 0, log: [] }); // never brakes: overruns
    const text = await shiftReport(store, DAY, route, { username: 'ace', total: 17700 });
    expect(text).toContain('**Shift report · Tomare! #14');
    expect(text).toContain('1 driver · 6 stops · on time 83% · 5 PERFECT');
    expect(text).toContain('Best driver: u/ace, 17,700 pts (S)');
    expect(text).toContain('Most golds: u/ace, 5 of 5');
    expect(text).toMatch(/Longest overrun: u\/bob, \d+\.\d m past the mark/);
    expect(text).toContain(`Community goal missed: 5/${COMMUNITY.goalPerfects} PERFECT.`);
    expect(await shiftReport(fakeStore(), DAY, route, null)).toBeNull();
  });
});

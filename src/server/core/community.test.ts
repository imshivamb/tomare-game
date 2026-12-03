import { describe, expect, it } from 'vitest';
import { replayStop, resolveCached } from '../../shared/daily';
import { addDays, dayNumber, generateRoute, withBonus } from '../../shared/route-gen';
import { gradeScale, runGrade } from '../../shared/progress';
import { bonusFor, COMMUNITY, goalTarget, rankFor } from '../../shared/rules';
import type { InputLog } from '../../shared/sim/replay';
import {
  claimShare,
  getPostDay,
  loadRank,
  loadRivals,
  railStats,
  recordRailDriver,
  recordShareLink,
  releaseShare,
  routeFor,
  shareText,
  shiftReport,
} from './community';
import { dailyTotal, getLeaderboard, getPostId, loadDailyStops, loadStamps, setPostId, submitStop } from './daily';
import { fakeStore } from './fake-store.test-helper';

const DAY = '2026-11-24'; // #16, a Tuesday: a five-stop weekday route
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
    // one driver: the goal is the minimum, 5 PERFECT, met by ace's run
    expect(r.goal).toEqual({ target: COMMUNITY.goalMinPerfects, perfects: 5, met: true, bonus: bonusFor(17) });
  });

  it('the goal is max(5, 30% of drivers) PERFECT stops, rounded up', () => {
    expect(goalTarget(0)).toBe(5);
    expect(goalTarget(16)).toBe(5);
    expect(goalTarget(17)).toBe(6); // 5.1 → 6
    expect(goalTarget(100)).toBe(30);
    expect(goalTarget(1000)).toBe(300);
  });

  it('more drivers raise the goal; once met it stays met', async () => {
    const store = fakeStore();
    for (let k = 0; k < 20; k++) await recordRailDriver(store, DAY); // 20 drivers: goal 6
    for (let k = 0; k < 5; k++) await submitStop(store, { ...as(`p${k}`), index: 0, log: ideal(0) });
    expect((await railStats(store, DAY)).goal).toMatchObject({ target: 6, perfects: 5, met: false });
    expect((await routeFor(store, addDays(DAY, 1))).bonus).toBeUndefined();
    await submitStop(store, { ...as('p5'), index: 0, log: ideal(0) });
    expect((await railStats(store, DAY)).goal).toMatchObject({ target: 6, perfects: 6, met: true });
    for (let k = 0; k < 10; k++) await recordRailDriver(store, DAY); // 30 drivers: goal 9, still met
    expect((await railStats(store, DAY)).goal).toMatchObject({ target: 9, perfects: 6, met: true });
  });

  it("meeting the goal unlocks tomorrow's bonus, announced, and tomorrow's route runs with it", async () => {
    const store = fakeStore();
    for (let k = 0; k < COMMUNITY.goalMinPerfects; k++) await submitStop(store, { ...as(`p${k}`), index: 0, log: ideal(0) });
    expect((await railStats(store, DAY)).goal.met).toBe(true);
    const tomorrow = addDays(DAY, 1);
    const t = await routeFor(store, tomorrow);
    expect(t.bonus).toBe(bonusFor(17));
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

  it('a day that is already night gets the bonus stop, not a night run', async () => {
    // 2026-11-24 is #16: an even day, so normally a night run
    const today = '2026-11-23';
    const tomorrow = addDays(today, 1);
    expect(dayNumber(tomorrow) % 2).toBe(0);
    const nightDay = { ...generateRoute(tomorrow), lighting: 'night' as const };
    expect(withBonus(nightDay, 'night')).toMatchObject({ bonus: 'extra', bonusStop: 5, lighting: 'night' });
    expect(withBonus(nightDay, 'night').stops).toHaveLength(6);
    expect(bonusFor(16)).toBe('night');
    expect(bonusFor(16, true)).toBe('extra');

    const todayRoute = generateRoute(today);
    const log0 = resolveCached(todayRoute.stops[0]!).idealLog;
    const meet = async (store: ReturnType<typeof fakeStore>) => {
      for (let k = 0; k < COMMUNITY.goalMinPerfects; k++)
        await submitStop(store, { day: today, userId: `t2_p${k}`, username: `p${k}`, index: 0, log: log0 });
    };
    // an ordinary even day: night run
    const plain = fakeStore();
    await meet(plain);
    expect((await routeFor(plain, tomorrow)).bonus).toBe('night');
    // the same day stored as a night day: the bonus stop, announced as such
    const store = fakeStore();
    await store.set(`route:${tomorrow}`, JSON.stringify(nightDay));
    expect((await railStats(store, today)).goal.bonus).toBe('extra');
    await meet(store);
    const t = await routeFor(store, tomorrow);
    expect(t).toMatchObject({ bonus: 'extra', bonusStop: 5, lighting: 'night' });
    expect((await railStats(store, today)).goal.bonus).toBe('extra');
    expect((await railStats(store, tomorrow)).today).toBe('extra');
  });
});

describe('a bonus stop day', () => {
  const bonusRoute = withBonus(route, 'extra');
  const idealB = (i: number): InputLog => {
    const d = bonusRoute.stops[i];
    return d ? resolveCached(d).idealLog : [];
  };
  async function bonusStore() {
    const store = fakeStore();
    await store.set(`bonus:${DAY}`, 'extra');
    return store;
  }

  it('the server replays the bonus stop; the run finishes only after it', async () => {
    const store = await bonusStore();
    expect((await routeFor(store, DAY)).stops).toHaveLength(6);
    const results = [];
    for (let i = 0; i < 6; i++) results.push(await submitStop(store, { ...as('ace'), index: i, log: idealB(i) }));
    for (const r of results.slice(0, 5)) expect(r).toMatchObject({ counted: true, leaderboardTotal: null, streak: null });
    const last = results[5];
    expect(last?.counted).toBe(true);
    expect(last?.score.points).toBe(replayStop(bonusRoute.stops[5]!, idealB(5)).points);
    const stops = await loadDailyStops(store, DAY, 't2_ace', 6);
    expect(stops.every((s) => s !== null)).toBe(true);
    expect(last?.leaderboardTotal).toBe(dailyTotal(stops));
    expect(last?.streak?.current).toBe(1);
    expect(last?.rail?.drivers).toBe(1);
    // nothing past the bonus stop
    expect(await submitStop(store, { ...as('ace'), index: 6, log: idealB(5) })).toBeNull();
  }, 30000);

  it('a bonus stop sent out of turn is not counted', async () => {
    const store = await bonusStore();
    const r = await submitStop(store, { ...as('ace'), index: 5, log: idealB(5) });
    expect(r?.counted).toBe(false);
  });

  it('grades use six stops: the five-stop S total is only an A on a six-stop day', async () => {
    expect(gradeScale(6)).toBeCloseTo(20 / 15);
    const store = await bonusStore();
    for (let i = 0; i < 6; i++) await submitStop(store, { ...as('ace'), index: i, log: idealB(i) });
    const lb = await getLeaderboard(store, DAY, route.number, 'ace', bonusRoute.stops.length);
    expect(lb.you?.grade).toBe('S');
    expect(runGrade(17700, 5)).toBe('S');
    expect(runGrade(17700, 6)).toBe('A');
    const stops = await loadDailyStops(store, DAY, 't2_ace', 6);
    expect(shareText(bonusRoute, stops, dailyTotal(stops), 'ace')).toMatch(/^u\/ace drove Tomare! #16\n\n🟩{6} [\d,]+ pts · S$/u);
  }, 30000);
});

describe('driver rank', () => {
  it('Trainee → Driver (first completed daily run) → Senior Driver → Veteran → Master Driver', () => {
    expect(rankFor(0, 0, 0)).toBe('Trainee');
    expect(rankFor(0, 60, 5)).toBe('Trainee'); // no finished run yet
    expect(rankFor(1, 5, 0)).toBe('Driver');
    expect(rankFor(1, 60, 2)).toBe('Driver'); // stops alone are not enough
    expect(rankFor(1, 60, 3)).toBe('Senior Driver');
    expect(rankFor(1, 150, 10)).toBe('Veteran');
    expect(rankFor(9, 999, 30)).toBe('Master Driver');
  });

  it('the stop that completes the first daily run makes you a Driver', async () => {
    const store = fakeStore();
    const seen: boolean[] = [];
    for (let d = 0; d < 2; d++) {
      const day = addDays(DAY, d);
      const r = await routeFor(store, day); // day 2 has the bonus stop day 1's run unlocked
      for (let i = 0; i < r.stops.length; i++) {
        const def = r.stops[i];
        const res = await submitStop(store, { day, userId: 't2_a', username: 'a', index: i, log: def ? resolveCached(def).idealLog : [] });
        seen.push(res?.rank?.changed ?? false);
        if (d === 0 && i < r.stops.length - 1) expect(res?.rank?.rank).toBe('Trainee');
      }
    }
    expect(seen.indexOf(true)).toBe(route.stops.length - 1); // the last stop of the first run
    expect(seen.filter(Boolean)).toHaveLength(1);
    const rank = await loadRank(store, 't2_a', await loadStamps(store, 't2_a'));
    expect(rank).toMatchObject({ rank: 'Driver', runs: 2, stops: 11, next: { rank: 'Senior Driver' } });
  }, 30000);

  it('an unfinished run keeps you a Trainee', async () => {
    const store = fakeStore();
    for (let i = 0; i < route.stops.length - 1; i++) await submitStop(store, { ...as('a'), index: i, log: ideal(i) });
    const rank = await loadRank(store, 't2_a', await loadStamps(store, 't2_a'));
    expect(rank).toMatchObject({ rank: 'Trainee', runs: 0, next: { rank: 'Driver', runs: 1 } });
  }, 30000);
});

describe('share and the shift report', () => {
  it('leaderboard names link to their shared scorecard comment, when there is one', async () => {
    const store = fakeStore();
    await fullRun(store, 'ace');
    await fullRun(store, 'bob', late);
    await recordShareLink(store, DAY, 'ace', 'https://www.reddit.com/r/test/comments/abc/post/def456/');
    await recordShareLink(store, DAY, 'bob', 'javascript:alert(1)'); // not a reddit.com URL: ignored
    const lb = await getLeaderboard(store, DAY, route.number, 'bob', 5);
    expect(lb.top.map((r) => [r.username, r.comment])).toEqual([
      ['ace', 'https://www.reddit.com/r/test/comments/abc/post/def456/'],
      ['bob', undefined],
    ]);
    expect(lb.you?.comment).toBeUndefined();
  }, 30000);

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
    expect(text).toBe('u/ace drove Tomare! #16\n\n🟩🟩🟩🟩🟩 17,700 pts · S');
    for (const s of route.stops) expect(text).not.toContain(s.name);
  });

  it("the day's highlights: on-time %, best driver, most golds, longest overrun, the goal", async () => {
    const store = fakeStore();
    await fullRun(store, 'ace');
    await submitStop(store, { ...as('bob'), index: 0, log: [] }); // never brakes: overruns
    const text = await shiftReport(store, DAY, route, { username: 'ace', total: 17700 });
    expect(text).toContain('**Shift report · Tomare! #16');
    expect(text).toContain('1 driver · 6 stops · on time 83% · 5 PERFECT');
    expect(text).toContain('Best driver: u/ace, 17,700 pts (S)');
    expect(text).toContain('Most golds: u/ace, 5 of 5');
    expect(text).toMatch(/Longest overrun: u\/bob, \d+\.\d m past the mark/);
    expect(text).toContain('Community goal met (5/5 PERFECT): tomorrow is a BONUS STOP.');
    expect(await shiftReport(fakeStore(), DAY, route, null)).toBeNull();
  });
});

import { describe, expect, it } from 'vitest';
import { replayStop, resolveCached, stopKey } from '../../shared/daily';
import { addDays, generateRoute } from '../../shared/route-gen';
import { runTotal } from '../../shared/sim/score';
import {
  claimPostSlot,
  ensureRoutes,
  formatStats,
  getLeaderboard,
  getPostId,
  getRoute,
  loadBests,
  loadDailyStops,
  loadIntroSeen,
  loadStamps,
  loadStreak,
  markIntroSeen,
  regenerateRoute,
  releasePostSlot,
  resetDaily,
  resetStamps,
  setPostId,
  stampStats,
  submitStop,
  type Store,
} from './daily';

/** In-memory stand-in for Devvit Redis (only what the game uses). */
function fakeStore(): Store & { z: Map<string, Map<string, number>> } {
  const kv = new Map<string, string>();
  const h = new Map<string, Map<string, string>>();
  const z = new Map<string, Map<string, number>>();
  const zs = (k: string) => [...(z.get(k) ?? new Map<string, number>()).entries()];
  return {
    z,
    get: async (k) => kv.get(k),
    set: async (k, v, o) => {
      if (o?.nx && kv.has(k)) return undefined;
      kv.set(k, v);
      return 'OK';
    },
    hGetAll: async (k) => Object.fromEntries(h.get(k) ?? []),
    hSet: async (k, v) => {
      const m = h.get(k) ?? new Map<string, string>();
      for (const [f, s] of Object.entries(v)) m.set(f, s);
      h.set(k, m);
      return Object.keys(v).length;
    },
    hIncrBy: async (k, f, by) => {
      const m = h.get(k) ?? new Map<string, string>();
      const n = Number(m.get(f) ?? 0) + by;
      m.set(f, String(n));
      h.set(k, m);
      return n;
    },
    del: async (...ks) => {
      for (const k of ks) {
        kv.delete(k);
        h.delete(k);
        z.delete(k);
      }
    },
    expire: async () => {},
    zAdd: async (k, ...ms) => {
      const s = z.get(k) ?? new Map<string, number>();
      for (const m of ms) s.set(m.member, m.score);
      z.set(k, s);
      return ms.length;
    },
    zRem: async (k, ms) => {
      for (const m of ms) z.get(k)?.delete(m);
      return ms.length;
    },
    zTop: async (k, n) =>
      zs(k)
        .sort((a, b) => b[1] - a[1])
        .slice(0, n)
        .map(([member, score]) => ({ member, score })),
    zScore: async (k, m) => z.get(k)?.get(m),
    zCountAbove: async (k, s) => zs(k).filter(([, v]) => v > s).length,
    zCard: async (k) => z.get(k)?.size ?? 0,
  };
}

const DAY = '2026-11-22';
const user = { day: DAY, userId: 't2_test', username: 'tester' };
const route = generateRoute(DAY);
const ideal = (i: number) => {
  const d = route.stops[i];
  return d ? resolveCached(d).idealLog : [];
};
async function fullRun(store: Store, u = user, logs = [0, 1, 2, 3, 4].map(ideal)) {
  const out = [];
  for (let i = 0; i < 5; i++) out.push(await submitStop(store, { ...u, index: i, log: logs[i] ?? [] }));
  return out;
}

describe('routes in Redis', () => {
  it('generates today and the next 14 days, keeps them, and regenerates a day on request', async () => {
    const store = fakeStore();
    const days = await ensureRoutes(store, DAY);
    expect(days).toHaveLength(15);
    expect(days[14]?.day).toBe(addDays(DAY, 14));
    expect(await getRoute(store, DAY)).toEqual(route);
    const re = await regenerateRoute(store, DAY);
    expect(re.salt).toBe(1);
    expect(await getRoute(store, DAY)).toEqual(re);
    expect((await ensureRoutes(store, DAY))[0]).toEqual(re); // kept, not overwritten
  });
});

describe('daily run on the server', () => {
  it('a counted stop saves its result and the stamp at its level', async () => {
    const store = fakeStore();
    const r = await submitStop(store, { ...user, index: 0, log: ideal(0) });
    const id = route.stops[0]?.id ?? '';
    expect(r?.counted).toBe(true);
    expect(r?.score.level).toBe('gold');
    expect(r?.stamp).toEqual({ stationId: id, level: 'gold', isNew: true, upgraded: false });
    expect((await loadStamps(store, user.userId)).stamps[id]).toEqual({ level: 'gold', count: 1 });
    expect((await loadDailyStops(store, DAY, user.userId, 5))[0]?.tier).toBe(r?.score.tier);
  });

  it('the server score is the replay of the log', () => {
    const d = route.stops[1];
    if (!d) throw new Error('no stop');
    expect(['PERFECT', 'GREAT']).toContain(replayStop(d, ideal(1)).tier);
  });

  it('a retry of a counted stop is practice: nothing counted, no stamp', async () => {
    const store = fakeStore();
    await submitStop(store, { ...user, index: 0, log: ideal(0) });
    const r = await submitStop(store, { ...user, index: 0, log: ideal(0) });
    expect(r).toMatchObject({ counted: false, stamp: null });
  });

  it('stops count in order only', async () => {
    const store = fakeStore();
    expect((await submitStop(store, { ...user, index: 1, log: ideal(1) }))?.counted).toBe(false);
  });

  it('a poor stop counts but earns no stamp', async () => {
    const store = fakeStore();
    const r = await submitStop(store, { ...user, index: 0, log: [] }); // never brakes: overrun
    expect(r).toMatchObject({ counted: true, stamp: null });
    expect(r?.score.tier).toBe('MISS');
  });

  it('a better daily stop on a later day upgrades the stamp; a worse one keeps it', async () => {
    const store = fakeStore();
    const id = route.stops[0]?.id ?? '';
    await store.hSet(`stamps:${user.userId}`, { [id]: JSON.stringify({ level: 'ink', count: 1 }) });
    const up = await submitStop(store, { ...user, index: 0, log: ideal(0) });
    expect(up?.stamp).toEqual({ stationId: id, level: 'gold', isNew: false, upgraded: true });
    await resetDaily(store, DAY, user.userId, user.username);
    await submitStop(store, { ...user, index: 0, log: [] });
    expect((await loadStamps(store, user.userId)).stamps[id]).toEqual({ level: 'gold', count: 2 });
  });

  it('old stamps load as levels', async () => {
    const store = fakeStore();
    await store.hSet(`stamps:${user.userId}`, { a: JSON.stringify({ count: 3, best: 'PERFECT' }), b: 'junk' });
    expect((await loadStamps(store, user.userId)).stamps).toEqual({ a: { level: 'gold', count: 3 } });
  });

  it('the last stop puts the run total (×1…×5) on the leaderboard and starts the streak', async () => {
    const store = fakeStore();
    const rs = await fullRun(store);
    const total = runTotal(rs.map((r) => r?.score ?? null)).total;
    rs.slice(0, 4).forEach((r) => expect(r?.leaderboardTotal).toBeNull());
    expect(rs[4]?.leaderboardTotal).toBe(total);
    expect(rs[4]?.streak).toMatchObject({ current: 1, milestone: null });
    expect(store.z.get(`lb:${DAY}`)?.get('tester')).toBe(total);
  });

  it('every attempt, practice included, updates the personal best and its ghost log', async () => {
    const store = fakeStore();
    const d = route.stops[0];
    if (!d) throw new Error('no stop');
    await submitStop(store, { ...user, index: 0, log: [] }); // counted MISS
    await submitStop(store, { ...user, index: 0, log: ideal(0) }); // practice, better
    const b = (await loadBests(store, user.userId, [stopKey(d)]))[stopKey(d)];
    expect(b?.best?.log).toEqual(ideal(0));
    expect(b?.points).toHaveLength(2);
  });

  it('reset daily lets the scored path run again; stamps stay until reset too', async () => {
    const store = fakeStore();
    await submitStop(store, { ...user, index: 0, log: ideal(0) });
    await resetDaily(store, DAY, user.userId, user.username);
    const r = await submitStop(store, { ...user, index: 0, log: ideal(0) });
    expect(r).toMatchObject({ counted: true, stamp: { isNew: false, upgraded: false } });
    await resetStamps(store, user.userId);
    expect((await loadStamps(store, user.userId)).stamps).toEqual({});
  });
});

describe('streaks on the server', () => {
  it('consecutive days count up; the third day is a milestone', async () => {
    const store = fakeStore();
    let last;
    for (let d = 0; d < 3; d++) {
      const day = addDays(DAY, d);
      const r = generateRoute(day);
      const logs = r.stops.map((s) => resolveCached(s).idealLog);
      for (let i = 0; i < 5; i++) last = await submitStop(store, { ...user, day, index: i, log: logs[i] ?? [] });
    }
    expect(last?.streak).toMatchObject({ current: 3, best: 3, milestone: 3 });
    expect((await loadStreak(store, user.userId)).lastDay).toBe(addDays(DAY, 2));
  }, 30000);
});

describe('stamp stats', () => {
  it('every counted daily stop is logged with its distance, timing and level, and counted by level', async () => {
    const store = fakeStore();
    await fullRun(store); // five ideal (gold) stops
    const other = { ...user, userId: 't2_b', username: 'b' };
    await submitStop(store, { ...other, index: 0, log: [] }); // MISS: none
    await submitStop(store, { ...other, index: 0, log: ideal(0) }); // practice: not logged
    const s = await stampStats(store, DAY);
    expect(s.today).toEqual({ total: 6, none: 1, ink: 0, silver: 0, gold: 5 });
    expect(s.all).toEqual(s.today);
    const log = await store.hGetAll(`stoplog:${DAY}`);
    expect(Object.keys(log).sort()).toEqual([...[0, 1, 2, 3, 4].map((i) => `t2_test:${i}`), 't2_b:0'].sort());
    expect(JSON.parse(log['t2_b:0'] ?? '{}')).toMatchObject({ station: route.stops[0]?.id, tier: 'MISS', level: null });
    expect(JSON.parse(log['t2_test:0'] ?? '{}')).toMatchObject({ level: 'gold', cm: expect.any(Number), lateS: expect.any(Number) });
  });

  it('shows shares of each level, at least and exactly, against the targets', () => {
    expect(formatStats({ total: 0, none: 0, ink: 0, silver: 0, gold: 0 })).toBe('No daily stops yet.');
    expect(formatStats({ total: 100, none: 45, ink: 30, silver: 18, gold: 7 })).toBe(
      '100 daily stops: ink or better 55% (target 50–60), silver or better 25% (20–30), gold 7% (5–10). ' +
        'Exactly: none 45%, ink 30%, silver 18%, gold 7%.',
    );
  });
});

describe('leaderboard', () => {
  it("today's top 10 by total with grades, and your rank even outside the top 10", async () => {
    const store = fakeStore();
    for (let i = 0; i < 12; i++) await store.zAdd(`lb:${DAY}`, { member: `p${i}`, score: 1000 * (i + 1) });
    await store.zAdd(`lb:${DAY}`, { member: 'tester', score: 1500 });
    const lb = await getLeaderboard(store, DAY, 14, 'tester');
    expect(lb.top).toHaveLength(10);
    expect(lb.top[0]).toEqual({ rank: 1, username: 'p11', total: 12000, grade: 'A' });
    expect(lb.top[9]?.username).toBe('p2');
    expect(lb.you).toEqual({ rank: 12, username: 'tester', total: 1500, grade: 'C' });
    expect(lb.players).toBe(13);
  });

  it('ties share a rank; no entry, no rank', async () => {
    const store = fakeStore();
    await store.zAdd(`lb:${DAY}`, { member: 'a', score: 9000 }, { member: 'b', score: 9000 }, { member: 'c', score: 100 });
    const lb = await getLeaderboard(store, DAY, 14, 'nobody');
    expect(lb.top.map((r) => r.rank)).toEqual([1, 1, 3]);
    expect(lb.you).toBeNull();
  });
});

describe('the daily post', () => {
  it('one post per day: only the first claim wins', async () => {
    const store = fakeStore();
    expect(await claimPostSlot(store, DAY, 'cron')).toBe(true);
    expect(await claimPostSlot(store, DAY, 'menu')).toBe(false);
    expect(await getPostId(store, DAY)).toBeNull();
    await setPostId(store, DAY, 't3_abc');
    expect(await getPostId(store, DAY)).toBe('t3_abc');
    expect(await claimPostSlot(store, DAY, 'cron')).toBe(false);
    expect(await claimPostSlot(store, addDays(DAY, 1), 'cron')).toBe(true);
  });

  it('a failed post releases the slot so it can be retried', async () => {
    const store = fakeStore();
    await claimPostSlot(store, DAY, 'a');
    await releasePostSlot(store, DAY);
    expect(await claimPostSlot(store, DAY, 'b')).toBe(true);
  });
});

describe('intro card', () => {
  it('remembers that the how-to-play card was seen', async () => {
    const store = fakeStore();
    expect(await loadIntroSeen(store, user.userId)).toBe(false);
    await markIntroSeen(store, user.userId);
    expect(await loadIntroSeen(store, user.userId)).toBe(true);
  });
});

import { describe, expect, it } from 'vitest';
import { replayStop, routeStop } from '../../shared/daily';
import { runTotal } from '../../shared/sim/score';
import {
  loadDailyStops,
  loadIntroSeen,
  loadStamps,
  markIntroSeen,
  resetDaily,
  resetStamps,
  submitStop,
  type Store,
} from './daily';

/** In-memory stand-in for Devvit Redis (only what the daily run uses). */
function fakeStore(): Store & { data: Map<string, Map<string, string>>; z: Map<string, Map<string, number>> } {
  const data = new Map<string, Map<string, string>>();
  const z = new Map<string, Map<string, number>>();
  return {
    data,
    z,
    hGetAll: async (k) => Object.fromEntries(data.get(k) ?? []),
    hSet: async (k, v) => {
      const h = data.get(k) ?? new Map<string, string>();
      for (const [f, s] of Object.entries(v)) h.set(f, s);
      data.set(k, h);
      return Object.keys(v).length;
    },
    del: async (...ks) => {
      for (const k of ks) data.delete(k);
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
  };
}

const user = { day: '2026-11-22', userId: 't2_test', username: 'tester' };
const ideal = (i: number) => routeStop(i)?.idealLog ?? [];

describe('daily run on the server', () => {
  it('a GREAT-or-better counted stop saves its result and the stamp', async () => {
    const store = fakeStore();
    const r = await submitStop(store, { ...user, index: 0, log: ideal(0) });
    expect(r?.counted).toBe(true);
    expect(r?.score.tier).toBe('PERFECT');
    expect(r?.stamp).toEqual({ stationId: 'harajuku', isNew: true });
    expect((await loadStamps(store, user.userId)).stamps.harajuku).toEqual({ count: 1, best: 'PERFECT' });
    expect((await loadDailyStops(store, user.day, user.userId))[0]?.tier).toBe('PERFECT');
  });

  it('the server score is the replay of the log, the same as the client computes', () => {
    const s = replayStop(1, ideal(1));
    expect(s?.tier).toBe('PERFECT');
  });

  it('a retry of a counted stop is practice: nothing saved, no stamp', async () => {
    const store = fakeStore();
    await submitStop(store, { ...user, index: 0, log: ideal(0) });
    const r = await submitStop(store, { ...user, index: 0, log: ideal(0) });
    expect(r).toMatchObject({ counted: false, stamp: null });
    expect((await loadStamps(store, user.userId)).stamps.harajuku?.count).toBe(1);
  });

  it('stops count in order only', async () => {
    const store = fakeStore();
    const r = await submitStop(store, { ...user, index: 1, log: ideal(1) });
    expect(r?.counted).toBe(false);
  });

  it('a poor stop counts but earns no stamp', async () => {
    const store = fakeStore();
    const r = await submitStop(store, { ...user, index: 0, log: [] }); // never brakes: overrun
    expect(r).toMatchObject({ counted: true, stamp: null });
    expect(r?.score.tier).toBe('MISS');
    expect((await loadStamps(store, user.userId)).stamps).toEqual({});
  });

  it('the last stop puts the run total on the leaderboard', async () => {
    const store = fakeStore();
    const scores = [];
    for (let i = 0; i < 3; i++) {
      const r = await submitStop(store, { ...user, index: i, log: ideal(i) });
      scores.push(r?.score ?? null);
      if (i < 2) expect(r?.leaderboardTotal).toBeNull();
      else expect(r?.leaderboardTotal).toBe(runTotal(scores).total);
    }
    expect(store.z.get('lb:2026-11-22')?.get('tester')).toBe(runTotal(scores).total);
  });

  it('reset daily lets the scored path run again; stamps stay until reset too', async () => {
    const store = fakeStore();
    await submitStop(store, { ...user, index: 0, log: ideal(0) });
    await resetDaily(store, user.day, user.userId, user.username);
    const r = await submitStop(store, { ...user, index: 0, log: ideal(0) });
    expect(r).toMatchObject({ counted: true, stamp: { stationId: 'harajuku', isNew: false } });
    await resetStamps(store, user.userId);
    expect((await loadStamps(store, user.userId)).stamps).toEqual({});
  });

  it('remembers that the how-to-play card was seen', async () => {
    const store = fakeStore();
    expect(await loadIntroSeen(store, user.userId)).toBe(false);
    await markIntroSeen(store, user.userId);
    expect(await loadIntroSeen(store, user.userId)).toBe(true);
  });
});

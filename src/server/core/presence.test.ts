import { describe, expect, it } from 'vitest';
import { fakeStore } from './fake-store.test-helper';
import { heartbeat, leaveShift, PRESENCE, shiftChannel, shiftCount } from './presence';

const DAY = '2026-11-23';

describe('drivers on shift now', () => {
  it('counts each player once, however many tabs', async () => {
    const store = fakeStore();
    expect(await heartbeat(store, DAY, 't2_a', 1000)).toEqual({ count: 1, changed: true });
    expect(await heartbeat(store, DAY, 't2_a', 2000)).toEqual({ count: 1, changed: false });
    expect(await heartbeat(store, DAY, 't2_b', 3000)).toEqual({ count: 2, changed: true });
    expect(await heartbeat(store, DAY, 'anon:x1', 3000)).toEqual({ count: 3, changed: true });
  });

  it('a player who stops sending heartbeats goes off shift; leaving is immediate', async () => {
    const store = fakeStore();
    await heartbeat(store, DAY, 't2_a', 0);
    await heartbeat(store, DAY, 't2_b', 30_000);
    expect((await shiftCount(store, DAY, PRESENCE.staleMs)).count).toBe(2);
    expect(await shiftCount(store, DAY, PRESENCE.staleMs + 1)).toEqual({ count: 1, changed: true });
    expect(await leaveShift(store, DAY, 't2_b', PRESENCE.staleMs + 2)).toEqual({ count: 0, changed: true });
    expect(await leaveShift(store, DAY, 't2_b', PRESENCE.staleMs + 3)).toEqual({ count: 0, changed: false });
  });

  it('days are counted apart, on their own channels', async () => {
    const store = fakeStore();
    await heartbeat(store, DAY, 't2_a', 0);
    expect((await shiftCount(store, '2026-11-24', 0)).count).toBe(0);
    expect(shiftChannel(DAY)).toBe('shift_2026_11_23');
  });
});

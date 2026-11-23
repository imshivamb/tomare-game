import type { Store } from './daily';

/**
 * Drivers on shift now: who has today's game open. Each open game sends a heartbeat; a sorted
 * set keeps member -> last heartbeat (ms), and anyone silent for longer than `staleMs` is off
 * shift. Members are user ids (one per person across tabs and devices), or `anon:<session>`.
 * When the count changes, the caller pushes it to everyone over Devvit realtime.
 *   shift:{day}        sorted set, member -> last heartbeat ms
 *   shift:{day}:last   the count last pushed (so unchanged counts aren't re-sent)
 */
export const PRESENCE = {
  /** How often an open game says it's still there. */
  heartbeatMs: 20_000,
  /** Off shift after this long without a heartbeat (two missed beats and some slack). */
  staleMs: 50_000,
} as const;

const shiftKey = (day: string) => `shift:${day}`;
const lastKey = (day: string) => `shift:${day}:last`;
const TTL_S = 2 * 24 * 3600;

/** The realtime channel for a day's count (letters, digits and underscores only). */
export function shiftChannel(day: string): string {
  return `shift_${day.replace(/[^0-9a-z]/gi, '_')}`;
}

export type ShiftCount = { count: number; changed: boolean };

/** Drop stale members and count; `changed` when the count differs from the last one pushed. */
export async function shiftCount(store: Store, day: string, now: number): Promise<ShiftCount> {
  const k = shiftKey(day);
  await store.zRemBelow(k, now - PRESENCE.staleMs);
  const count = await store.zCard(k);
  const last = await store.get(lastKey(day));
  const changed = last !== String(count);
  if (changed) {
    await store.set(lastKey(day), String(count));
    await store.expire(lastKey(day), TTL_S);
  }
  return { count, changed };
}

export async function heartbeat(store: Store, day: string, member: string, now: number): Promise<ShiftCount> {
  await store.zAdd(shiftKey(day), { member, score: now });
  await store.expire(shiftKey(day), TTL_S);
  return shiftCount(store, day, now);
}

export async function leaveShift(store: Store, day: string, member: string, now: number): Promise<ShiftCount> {
  await store.zRem(shiftKey(day), [member]);
  return shiftCount(store, day, now);
}

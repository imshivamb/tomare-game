import { redis } from '@devvit/web/server';
import type { Store } from './core/daily';

/** Devvit Redis behind the store interface the game logic is written (and tested) against. */
export const store: Store = {
  get: (k) => redis.get(k),
  set: (k, v, o) => redis.set(k, v, o?.nx ? { nx: true } : undefined),
  hGetAll: (k) => redis.hGetAll(k),
  hSet: (k, v) => redis.hSet(k, v),
  hIncrBy: (k, f, n) => redis.hIncrBy(k, f, n),
  del: (...ks) => redis.del(...ks),
  expire: (k, s) => redis.expire(k, s),
  zAdd: (k, ...ms) => redis.zAdd(k, ...ms),
  zRem: (k, ms) => redis.zRem(k, ms),
  zTop: (k, n) => redis.zRange(k, 0, n - 1, { by: 'rank', reverse: true }),
  zScore: (k, m) => redis.zScore(k, m),
  zCountAbove: async (k, s) =>
    (await redis.zRange(k, s, Number.MAX_SAFE_INTEGER, { by: 'score' })).filter((m) => m.score > s).length,
  zCard: (k) => redis.zCard(k),
  zRemBelow: async (k, s) => {
    await redis.zRemRangeByScore(k, Number.MIN_SAFE_INTEGER, s - 1);
  },
};

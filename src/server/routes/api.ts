import { Hono } from 'hono';
import { context, redis, reddit } from '@devvit/web/server';
import { parseLog, type DailyState, type SubmitResponse } from '../../shared/daily';
import { STAGE1_ROUTE } from '../../shared/sim/route';
import { emptyStampBook } from '../../shared/stamps';
import {
  loadDailyStops,
  loadIntroSeen,
  loadStamps,
  markIntroSeen,
  submitStop,
  utcDay,
  type Store,
} from '../core/daily';

type ErrorResponse = { status: 'error'; message: string };

export const api = new Hono();

/** Devvit Redis behind the daily-run store interface. */
export const store: Store = {
  hGetAll: (k) => redis.hGetAll(k),
  hSet: (k, v) => redis.hSet(k, v),
  del: (...ks) => redis.del(...ks),
  expire: (k, s) => redis.expire(k, s),
  zAdd: (k, ...ms) => redis.zAdd(k, ...ms),
  zRem: (k, ms) => redis.zRem(k, ms),
};

async function isModerator(username: string): Promise<boolean> {
  try {
    const mods = await reddit.getModerators({ subredditName: context.subredditName, username }).all();
    return mods.length > 0;
  } catch {
    return false;
  }
}

/** Today's daily run for the current user: which stops already counted, their stamp book. */
api.get('/daily', async (c) => {
  const day = utcDay(new Date());
  const { userId, username } = context;
  if (!userId || !username) {
    return c.json<DailyState>({
      day,
      username: null,
      stops: STAGE1_ROUTE.map(() => null),
      stamps: emptyStampBook(),
      dev: false,
      introSeen: false,
    });
  }
  const [stops, stamps, dev, introSeen] = await Promise.all([
    loadDailyStops(store, day, userId),
    loadStamps(store, userId),
    isModerator(username),
    loadIntroSeen(store, userId),
  ]);
  return c.json<DailyState>({ day, username, stops, stamps, dev, introSeen });
});

/** A finished stop: the client sends only its input log; the server replays and scores it. */
api.post('/daily/stop', async (c) => {
  const { userId, username } = context;
  if (!userId || !username) {
    return c.json<ErrorResponse>({ status: 'error', message: 'log in to play the daily run' }, 401);
  }
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    body = null;
  }
  const index = typeof body === 'object' && body !== null && 'index' in body ? body.index : null;
  const log = typeof body === 'object' && body !== null && 'log' in body ? parseLog(body.log) : null;
  if (typeof index !== 'number' || !Number.isInteger(index) || !log) {
    return c.json<ErrorResponse>({ status: 'error', message: 'bad request' }, 400);
  }
  const r = await submitStop(store, { day: utcDay(new Date()), userId, username, index, log });
  if (!r) return c.json<ErrorResponse>({ status: 'error', message: 'no such stop' }, 400);
  return c.json<SubmitResponse>(r);
});

/** The player pressed START on the how-to-play card. */
api.post('/intro-seen', async (c) => {
  const { userId } = context;
  if (userId) await markIntroSeen(store, userId);
  return c.json({ ok: true });
});

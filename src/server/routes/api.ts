import { Hono } from 'hono';
import { context, reddit } from '@devvit/web/server';
import {
  parseLog,
  stopKey,
  type DailyState,
  type Leaderboard,
  type SplashState,
  type SubmitResponse,
} from '../../shared/daily';
import { dayOrdinal } from '../../shared/route-gen';
import { emptyStampBook } from '../../shared/stamps';
import { emptyStreak } from '../../shared/streak';
import {
  getLeaderboard,
  getRoute,
  loadBests,
  loadDailyStops,
  loadIntroSeen,
  loadStamps,
  loadStreak,
  markIntroSeen,
  streakView,
  submitStop,
  utcDay,
} from '../core/daily';
import { store } from '../store';

type ErrorResponse = { status: 'error'; message: string };

export const api = new Hono();

async function isModerator(username: string): Promise<boolean> {
  try {
    const mods = await reddit.getModerators({ subredditName: context.subredditName, username }).all();
    return mods.length > 0;
  } catch {
    return false;
  }
}

/** UTC midnight after `day`, ms since epoch. */
function nextDayAtMs(day: string): number {
  return (dayOrdinal(day) + 1) * 86400000;
}

/** Today's route and, for a logged-in user, their daily run, stamps, streak and bests. */
api.get('/daily', async (c) => {
  const day = utcDay(new Date());
  const route = await getRoute(store, day);
  const { userId, username } = context;
  if (!userId || !username) {
    return c.json<DailyState>({
      day,
      route,
      username: null,
      stops: route.stops.map(() => null),
      stamps: emptyStampBook(),
      streak: streakView(emptyStreak(), day),
      bests: {},
      dev: false,
      introSeen: false,
    });
  }
  const [stops, stamps, streak, bests, dev, introSeen] = await Promise.all([
    loadDailyStops(store, day, userId, route.stops.length),
    loadStamps(store, userId),
    loadStreak(store, userId),
    loadBests(store, userId, route.stops.map(stopKey)),
    isModerator(username),
    loadIntroSeen(store, userId),
  ]);
  return c.json<DailyState>({
    day,
    route,
    username,
    stops,
    stamps,
    streak: streakView(streak, day),
    bests,
    dev,
    introSeen,
  });
});

/** A finished attempt: the client sends only its input log; the server replays and scores it. */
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

/** Today's top 10 and your rank. */
api.get('/leaderboard', async (c) => {
  const day = utcDay(new Date());
  const route = await getRoute(store, day);
  return c.json<Leaderboard>(await getLeaderboard(store, day, route.number, context.username ?? null, route.stops.length));
});

/** Everything the splash's LED board shows, in one call. */
api.get('/splash', async (c) => {
  const day = utcDay(new Date());
  const route = await getRoute(store, day);
  const lb = await getLeaderboard(store, day, route.number, context.username ?? null, route.stops.length);
  const streak = context.userId ? await loadStreak(store, context.userId) : emptyStreak();
  return c.json<SplashState>({
    day,
    route,
    streak: streakView(streak, day),
    topScore: lb.top[0]?.total ?? null,
    you: lb.you,
    nextDayAtMs: nextDayAtMs(day),
  });
});

/** The player pressed START on the how-to-play card. */
api.post('/intro-seen', async (c) => {
  const { userId } = context;
  if (userId) await markIntroSeen(store, userId);
  return c.json({ ok: true });
});

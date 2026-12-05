import { Hono } from 'hono';
import { context, realtime, reddit } from '@devvit/web/server';
import {
  nextDailyIndex,
  parseLog,
  stopKey,
  type DailyState,
  type Leaderboard,
  type RankView,
  type ShareResponse,
  type ShiftMessage,
  type ShiftState,
  type SplashState,
  type SubmitResponse,
} from '../../shared/daily';
import { dayOrdinal } from '../../shared/route-gen';
import { emptyStampBook } from '../../shared/stamps';
import { emptyStreak } from '../../shared/streak';
import {
  claimShare,
  getPostDay,
  hasShared,
  loadRank,
  loadRivals,
  railStats,
  recordShareLink,
  releaseShare,
  routeFor,
  shareText,
} from '../core/community';
import {
  dailyTotal,
  getLeaderboard,
  getPostId,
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
import { heartbeat, leaveShift, shiftChannel, shiftCount, type ShiftCount } from '../core/presence';
import { scorecardThread } from '../core/post';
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

/** The day this post plays: its own day for a past post, otherwise today. */
async function postDay(today: string): Promise<string> {
  const id = context.postId;
  const d = id ? await getPostDay(store, id) : null;
  return d && d < today ? d : today;
}

/** The driver rank shows as user flair in the subreddit; set it when it changes (best effort). */
async function setRankFlair(username: string, rank: RankView & { changed: boolean }): Promise<void> {
  if (!rank.changed) return;
  try {
    await reddit.setUserFlair({ subredditName: context.subredditName, username, text: `🚆 ${rank.rank}` });
  } catch (e) {
    console.error(`flair for ${username} failed: ${e}`);
  }
}

/** The post's route (today's, or its own day's on an old post) and, for a logged-in user, their
 * daily run, stamps, streak, bests and rank; plus today's rival ghosts and the shared railway. */
api.get('/daily', async (c) => {
  const today = utcDay(new Date());
  const day = await postDay(today);
  const route = await routeFor(store, day);
  const departed = day !== today ? { todayPostId: await getPostId(store, today) } : null;
  const { userId, username } = context;
  const [rivals, rail] = await Promise.all([loadRivals(store, day, route.stops.length, username ?? null), railStats(store, day)]);
  if (!userId || !username) {
    return c.json<DailyState>({
      day,
      route,
      username: null,
      stops: route.stops.map(() => null),
      stamps: emptyStampBook(),
      streak: streakView(emptyStreak(), today),
      bests: {},
      dev: false,
      introSeen: false,
      rivals,
      rail,
      rank: null,
      departed,
      shared: false,
    });
  }
  const [stops, stamps, streak, bests, dev, introSeen, shared] = await Promise.all([
    loadDailyStops(store, day, userId, route.stops.length),
    loadStamps(store, userId),
    loadStreak(store, userId),
    loadBests(store, userId, route.stops.map(stopKey)),
    isModerator(username),
    loadIntroSeen(store, userId),
    hasShared(store, day, userId),
  ]);
  return c.json<DailyState>({
    day,
    route,
    username,
    stops,
    stamps,
    streak: streakView(streak, today),
    bests,
    dev,
    introSeen,
    rivals,
    rail,
    rank: await loadRank(store, userId, stamps),
    departed,
    shared,
  });
});

/** A finished attempt: the client sends only its input log; the server replays and scores it.
 * An old post sends its day: that is practice only (personal bests), never the daily run. */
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
  const o = typeof body === 'object' && body !== null ? body : {};
  const index = 'index' in o ? o.index : null;
  const log = 'log' in o ? parseLog(o.log) : null;
  if (typeof index !== 'number' || !Number.isInteger(index) || !log) {
    return c.json<ErrorResponse>({ status: 'error', message: 'bad request' }, 400);
  }
  const today = utcDay(new Date());
  const asked = 'day' in o && typeof o.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(o.day) ? o.day : today;
  const day = asked < today ? asked : today;
  const r = await submitStop(store, { day, userId, username, index, log, practiceOnly: day !== today });
  if (!r) return c.json<ErrorResponse>({ status: 'error', message: 'no such stop' }, 400);
  if (r.rank) await setRankFlair(username, r.rank);
  return c.json<SubmitResponse>(r);
});

/** SHARE: the spoiler-free scorecard as a comment on today's post, once per user per day. As the
 * user where Devvit allows it, otherwise as the app with "u/name". */
api.post('/share', async (c) => {
  const { userId, username } = context;
  if (!userId || !username) return c.json<ShareResponse>({ status: 'failed', as: null }, 401);
  const day = utcDay(new Date());
  const route = await routeFor(store, day);
  const stops = await loadDailyStops(store, day, userId, route.stops.length);
  if (nextDailyIndex(stops) !== null) return c.json<ShareResponse>({ status: 'not-finished', as: null });
  const postId = (await getPostId(store, day)) ?? context.postId;
  if (!postId || !postId.startsWith('t3_')) return c.json<ShareResponse>({ status: 'failed', as: null });
  if (!(await claimShare(store, day, userId))) return c.json<ShareResponse>({ status: 'already', as: null });
  const total = dailyTotal(stops);
  // Scorecards are replies to the day's pinned app comment, never top-level comments.
  let id: `t1_${string}`;
  try {
    id = await scorecardThread(store, day, postId, route);
  } catch (e) {
    console.error(`scorecard thread failed: ${e}`);
    await releaseShare(store, day, userId);
    return c.json<ShareResponse>({ status: 'failed', as: null });
  }
  const link = async (url: string) => {
    try {
      await recordShareLink(store, day, username, url);
    } catch (e) {
      console.error(`share link for ${username} not saved: ${e}`);
    }
  };
  try {
    const comment = await reddit.submitComment({ id, text: shareText(route, stops, total, null), runAs: 'USER' });
    await link(comment.url);
    return c.json<ShareResponse>({ status: 'posted', as: 'user' });
  } catch (e) {
    console.error(`share as user failed, posting as the app: ${e}`);
  }
  try {
    const comment = await reddit.submitComment({ id, text: shareText(route, stops, total, username), runAs: 'APP' });
    await link(comment.url);
    return c.json<ShareResponse>({ status: 'posted', as: 'app' });
  } catch (e) {
    console.error(`share failed: ${e}`);
    await releaseShare(store, day, userId);
    return c.json<ShareResponse>({ status: 'failed', as: null });
  }
});

/** JOIN: subscribe the player to this subreddit (from the run card), so tomorrow's train finds them. */
api.post('/join', async (c) => {
  if (!context.userId) return c.json<{ joined: boolean }>({ joined: false }, 401);
  try {
    await reddit.subscribeToCurrentSubreddit();
    return c.json<{ joined: boolean }>({ joined: true });
  } catch (e) {
    console.error(`join failed: ${e}`);
    return c.json<{ joined: boolean }>({ joined: false }, 500);
  }
});

/** Today's top 10 and your rank (an old post shows its own day's board). */
api.get('/leaderboard', async (c) => {
  const day = await postDay(utcDay(new Date()));
  const route = await routeFor(store, day);
  return c.json<Leaderboard>(await getLeaderboard(store, day, route.number, context.username ?? null, route.stops.length));
});

/** Push a changed on-shift count to everyone watching today's post (best effort). */
async function pushShift(day: string, s: ShiftCount): Promise<ShiftState> {
  const channel = shiftChannel(day);
  if (s.changed) {
    try {
      await realtime.send<ShiftMessage>(channel, { onShift: s.count });
    } catch (e) {
      console.error(`on-shift push failed: ${e}`);
    }
  }
  return { count: s.count, channel };
}

/** Who is on shift: an open game on today's post says so every PRESENCE.heartbeatMs, and
 * `{ leave: true }` when it closes. The member is the user (or an anonymous session). */
api.post('/shift', async (c) => {
  const today = utcDay(new Date());
  if ((await postDay(today)) !== today) return c.json<ShiftState | null>(null);
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    body = null;
  }
  const o = typeof body === 'object' && body !== null ? body : {};
  const session = 'session' in o && typeof o.session === 'string' && /^[a-z0-9]{6,40}$/i.test(o.session) ? o.session : null;
  const member = context.userId ?? (session ? `anon:${session}` : null);
  if (!member) return c.json<ShiftState | null>(null, 400);
  const now = Date.now();
  const s = 'leave' in o && o.leave === true ? await leaveShift(store, today, member, now) : await heartbeat(store, today, member, now);
  return c.json<ShiftState>(await pushShift(today, s));
});

/** Everything the splash's LED board shows, in one call. */
api.get('/splash', async (c) => {
  const today = utcDay(new Date());
  const day = await postDay(today);
  const route = await routeFor(store, day);
  const lb = await getLeaderboard(store, day, route.number, context.username ?? null, route.stops.length);
  const streak = context.userId ? await loadStreak(store, context.userId) : emptyStreak();
  const rank = context.userId ? await loadRank(store, context.userId, await loadStamps(store, context.userId)) : null;
  return c.json<SplashState>({
    day,
    route,
    streak: streakView(streak, today),
    topScore: lb.top[0]?.total ?? null,
    you: lb.you,
    nextDayAtMs: nextDayAtMs(today),
    rail: await railStats(store, day),
    rank,
    departed: day !== today ? { todayPostId: await getPostId(store, today) } : null,
    shift: day === today ? await pushShift(day, await shiftCount(store, day, Date.now())) : null,
  });
});

/** The player pressed START on the how-to-play card. */
api.post('/intro-seen', async (c) => {
  const { userId } = context;
  if (userId) await markIntroSeen(store, userId);
  return c.json({ ok: true });
});

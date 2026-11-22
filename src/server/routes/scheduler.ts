import { Hono } from 'hono';
import { reddit } from '@devvit/web/server';
import { addDays } from '../../shared/route-gen';
import { claimReport, routeFor, shiftReport } from '../core/community';
import { ensureRoutes, getLeaderboard, getPostId, utcDay } from '../core/daily';
import { createDailyPost } from '../core/post';
import { store } from '../store';

export const scheduler = new Hono();

/** The day that just ended gets its shift report: one comment from the app on its post. */
async function postShiftReport(day: string): Promise<string> {
  const postId = await getPostId(store, day);
  if (!postId || !postId.startsWith('t3_')) return 'no post';
  const route = await routeFor(store, day);
  const lb = await getLeaderboard(store, day, route.number, null, route.stops.length);
  const top = lb.top[0];
  const text = await shiftReport(store, day, route, top ? { username: top.username, total: top.total } : null);
  if (!text) return 'nobody drove';
  if (!(await claimReport(store, day))) return 'already posted';
  await reddit.submitComment({ id: postId as `t3_${string}`, text, runAs: 'APP' });
  return 'posted';
}

/** Midnight UTC: yesterday's shift report, 14 days of routes ahead, then post the day (once). */
scheduler.post('/daily-post', async (c) => {
  const day = utcDay(new Date());
  try {
    console.log(`shift report ${addDays(day, -1)}: ${await postShiftReport(addDays(day, -1))}`);
  } catch (error) {
    console.error(`shift report failed: ${error}`);
  }
  try {
    await ensureRoutes(store, day);
    const r = await createDailyPost(store, day);
    console.log(`daily-post ${day}: ${r.status} ${r.postId ?? ''} ${r.title}`);
    return c.json({ status: 'ok', result: r.status });
  } catch (error) {
    console.error(`daily-post ${day} failed: ${error}`);
    return c.json({ status: 'error' }, 500);
  }
});

import { Hono } from 'hono';
import { reddit } from '@devvit/web/server';
import { addDays } from '../../shared/route-gen';
import { claimReport, routeFor, shiftReport } from '../core/community';
import { ensureRoutes, getLeaderboard, getPostId, utcDay } from '../core/daily';
import { createDailyPost } from '../core/post';
import { store } from '../store';

export const scheduler = new Hono();

export type ReportStatus = 'posted' | 'no post' | 'nobody drove' | 'already posted';

/** A day's shift report: one comment from the app on its post, once per day. The midnight cron
 * posts the day that just ended; moderators can post one by hand (`again` re-posts). */
export async function postShiftReport(day: string, again = false): Promise<{ status: ReportStatus; postId: string | null }> {
  const postId = await getPostId(store, day);
  if (!postId || !postId.startsWith('t3_')) return { status: 'no post', postId: null };
  const route = await routeFor(store, day);
  const lb = await getLeaderboard(store, day, route.number, null, route.stops.length);
  const top = lb.top[0];
  const text = await shiftReport(store, day, route, top ? { username: top.username, total: top.total } : null);
  if (!text) return { status: 'nobody drove', postId };
  if (!(await claimReport(store, day)) && !again) return { status: 'already posted', postId };
  await reddit.submitComment({ id: postId as `t3_${string}`, text, runAs: 'APP' });
  return { status: 'posted', postId };
}

/** Midnight UTC: yesterday's shift report, 14 days of routes ahead, then post the day (once). */
scheduler.post('/daily-post', async (c) => {
  const day = utcDay(new Date());
  try {
    console.log(`shift report ${addDays(day, -1)}: ${(await postShiftReport(addDays(day, -1))).status}`);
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

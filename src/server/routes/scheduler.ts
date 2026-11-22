import { Hono } from 'hono';
import { createDailyPost } from '../core/post';
import { ensureRoutes, utcDay } from '../core/daily';
import { store } from '../store';

export const scheduler = new Hono();

/** Midnight UTC: keep 14 days of routes ahead, then post the day (at most once). */
scheduler.post('/daily-post', async (c) => {
  const day = utcDay(new Date());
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

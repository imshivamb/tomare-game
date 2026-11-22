import { Hono } from 'hono';
import type { TriggerResponse } from '@devvit/web/shared';
import { createDailyPost } from '../core/post';
import { ensureRoutes, utcDay } from '../core/daily';
import { store } from '../store';

export const triggers = new Hono();

/** On install: generate the next 14 days of routes and today's post (if there isn't one yet). */
triggers.post('/on-app-install', async (c) => {
  try {
    const day = utcDay(new Date());
    await ensureRoutes(store, day);
    const r = await createDailyPost(store, day);
    return c.json<TriggerResponse>({ status: 'success', message: `Routes ready; today's post: ${r.status}` }, 200);
  } catch (error) {
    console.error(`Install setup failed: ${error}`);
    return c.json<TriggerResponse>({ status: 'error', message: 'Install setup failed' }, 400);
  }
});

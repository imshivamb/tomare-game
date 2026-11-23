import { Hono } from 'hono';
import type { UiResponse } from '@devvit/web/shared';
import { getRoute, regenerateRoute } from '../core/daily';
import { store } from '../store';
import { context } from '@devvit/web/server';
import { postShiftReport } from './scheduler';

export const forms = new Hono();

/** The route preview form: show (or re-roll, then show) a day's route. */
forms.post('/route-submit', async (c) => {
  const body = await c.req.json<{ day?: string; regenerate?: boolean }>();
  const day = typeof body.day === 'string' ? body.day.trim() : '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return c.json<UiResponse>({ showToast: 'Use a day like 2026-11-22' }, 200);
  const r = body.regenerate ? await regenerateRoute(store, day) : await getRoute(store, day);
  const stops = r.stops
    .map((s) => `${s.name}${s.modifier !== 'normal' ? ` ${s.modifier}` : ''}${s.gradientPermil < 0 ? ' downhill' : ''}${s.entrySpeedKmh >= 52 ? ' express' : ''}`)
    .join(', ');
  return c.json<UiResponse>({ showToast: `${body.regenerate ? 'Regenerated. ' : ''}${r.title}: ${stops}` }, 200);
});

/** The stamp stats form is read-only: OK just closes it. */
forms.post('/stats-ok', (c) => c.json<UiResponse>({}, 200));

/** "Tomare: post shift report now": post the chosen day's report and open its post. */
forms.post('/shift-report-submit', async (c) => {
  const body = await c.req.json<{ day?: string; again?: boolean }>();
  const day = typeof body.day === 'string' ? body.day.trim() : '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return c.json<UiResponse>({ showToast: 'Use a day like 2026-11-23' }, 200);
  try {
    const r = await postShiftReport(day, body.again === true);
    const toast = {
      posted: `Shift report posted for ${day}`,
      'no post': `No Tomare post for ${day}`,
      'nobody drove': `Nobody drove on ${day} yet: no report`,
      'already posted': `Already posted for ${day}. Tick "Post again" to repeat it.`,
    }[r.status];
    const link = r.status === 'posted' && r.postId ? `https://reddit.com/r/${context.subredditName}/comments/${r.postId.replace(/^t3_/, '')}` : null;
    return c.json<UiResponse>(link ? { showToast: toast, navigateTo: link } : { showToast: toast }, 200);
  } catch (error) {
    console.error(`manual shift report ${day} failed: ${error}`);
    return c.json<UiResponse>({ showToast: `Shift report failed: ${String(error).slice(0, 80)}` }, 200);
  }
});

import { Hono } from 'hono';
import type { UiResponse } from '@devvit/web/shared';
import { getRoute, regenerateRoute } from '../core/daily';
import { store } from '../store';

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

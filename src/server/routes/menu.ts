import { Hono } from 'hono';
import type { UiResponse } from '@devvit/web/shared';
import { context } from '@devvit/web/server';
import { createDailyPost } from '../core/post';
import { ensureRoutes, formatStats, resetDaily, resetStamps, stampStats, utcDay } from '../core/daily';
import { store } from '../store';

export const menu = new Hono();

/** Today's post, by hand. Still one per day: if it exists, this just links to it. */
menu.post('/post-create', async (c) => {
  try {
    const day = utcDay(new Date());
    await ensureRoutes(store, day);
    const r = await createDailyPost(store, day);
    if (r.postId) {
      return c.json<UiResponse>(
        {
          showToast: r.status === 'created' ? `Posted: ${r.title}` : `Today's post already exists: ${r.title}`,
          navigateTo: `https://reddit.com/r/${context.subredditName}/comments/${r.postId.replace(/^t3_/, '')}`,
        },
        200,
      );
    }
    return c.json<UiResponse>({ showToast: "Today's post is being created; try again in a moment" }, 200);
  } catch (error) {
    console.error(`Error creating post: ${error}`);
    return c.json<UiResponse>({ showToast: 'Failed to create post' }, 400);
  }
});

/** Preview (or re-roll) a day's route: a form asks which day. */
menu.post('/route-preview', async (c) => {
  return c.json<UiResponse>(
    {
      showForm: {
        name: 'routeForm',
        form: {
          title: 'Tomare: daily route',
          description: 'Preview a day (UTC). Regenerating re-rolls it for everyone who has not played it yet.',
          fields: [
            { name: 'day', label: 'Day (YYYY-MM-DD)', type: 'string', defaultValue: utcDay(new Date()) },
            { name: 'regenerate', label: 'Regenerate this day', type: 'boolean', defaultValue: false },
          ],
          acceptLabel: 'Go',
        },
      },
    },
    200,
  );
});

/** Moderators: post a day's shift report now (a form asks which day; today by default). */
menu.post('/shift-report', async (c) => {
  return c.json<UiResponse>(
    {
      showForm: {
        name: 'shiftReportForm',
        form: {
          title: 'Tomare: post shift report now',
          description:
            "Comments the day's shift report on that day's post, as the app. Midnight UTC does this for the day that just ended; once a day is posted, midnight skips it.",
          fields: [
            { name: 'day', label: 'Day (YYYY-MM-DD, UTC)', type: 'string', defaultValue: utcDay(new Date()) },
            { name: 'again', label: 'Post again if already posted', type: 'boolean', defaultValue: false },
          ],
          acceptLabel: 'Post',
        },
      },
    },
    200,
  );
});

/** Dev tool (moderators): forget my daily run today, so the scored path can be tested again. */
menu.post('/reset-daily', async (c) => {
  const { userId, username } = context;
  if (!userId || !username) return c.json<UiResponse>({ showToast: 'Log in first' }, 200);
  await resetDaily(store, utcDay(new Date()), userId, username);
  return c.json<UiResponse>({ showToast: 'Tomare: your daily run is reset. Reload the post.' }, 200);
});

/** Dev tool (moderators): empty my stamp book. */
menu.post('/reset-stamps', async (c) => {
  const { userId } = context;
  if (!userId) return c.json<UiResponse>({ showToast: 'Log in first' }, 200);
  await resetStamps(store, userId);
  return c.json<UiResponse>({ showToast: 'Tomare: your stamp book is empty. Reload the post.' }, 200);
});

/** Moderators: what share of counted daily stops reached ink, silver and gold (today and all time). */
menu.post('/stamp-stats', async (c) => {
  const day = utcDay(new Date());
  const s = await stampStats(store, day);
  return c.json<UiResponse>(
    {
      showForm: {
        name: 'statsForm',
        form: {
          title: 'Tomare: stamp stats',
          description: 'Counted daily stops by the stamp level they reached. Thresholds: src/shared/rules.ts.',
          fields: [
            { name: 'today', label: `Today (${day} UTC)`, type: 'paragraph', defaultValue: formatStats(s.today), disabled: true },
            { name: 'all', label: 'All time', type: 'paragraph', defaultValue: formatStats(s.all), disabled: true },
          ],
          acceptLabel: 'OK',
        },
      },
    },
    200,
  );
});

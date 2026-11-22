import { Hono } from 'hono';
import type { UiResponse } from '@devvit/web/shared';
import { context } from '@devvit/web/server';
import { createPost } from '../core/post';
import { resetDaily, resetStamps, utcDay } from '../core/daily';
import { store } from './api';

export const menu = new Hono();

menu.post('/post-create', async (c) => {
  try {
    const post = await createPost();

    return c.json<UiResponse>(
      {
        navigateTo: `https://reddit.com/r/${context.subredditName}/comments/${post.id}`,
      },
      200
    );
  } catch (error) {
    console.error(`Error creating post: ${error}`);
    return c.json<UiResponse>(
      {
        showToast: 'Failed to create post',
      },
      400
    );
  }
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

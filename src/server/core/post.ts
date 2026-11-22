import { reddit } from '@devvit/web/server';
import { routeFor } from './community';
import { claimPostSlot, getPostId, releasePostSlot, setPostId, type Store } from './daily';

/**
 * The day's post: "Tomare! #14 · Shibuya → Shinjuku · Rain" (with its bonus, if yesterday unlocked one). At most one per UTC day, whoever
 * asks (the midnight cron, the install trigger, a moderator): the slot is claimed in Redis first.
 */
export async function createDailyPost(
  store: Store,
  day: string,
): Promise<{ status: 'created' | 'exists' | 'busy'; postId: string | null; title: string }> {
  const route = await routeFor(store, day);
  const existing = await getPostId(store, day);
  if (existing) return { status: 'exists', postId: existing, title: route.title };
  const token = `${Date.now()}-${Math.floor(Math.random() * 1e9)}`;
  if (!(await claimPostSlot(store, day, token))) {
    return { status: 'busy', postId: await getPostId(store, day), title: route.title };
  }
  try {
    const post = await reddit.submitCustomPost({ title: route.title });
    await setPostId(store, day, post.id);
    return { status: 'created', postId: post.id, title: route.title };
  } catch (e) {
    await releasePostSlot(store, day);
    throw e;
  }
}

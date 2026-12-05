import { reddit } from '@devvit/web/server';
import { addDays, type DailyRoute } from '../../shared/route-gen';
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
  if (existing) {
    await pinDay(store, day, existing);
    return { status: 'exists', postId: existing, title: route.title };
  }
  const token = `${Date.now()}-${Math.floor(Math.random() * 1e9)}`;
  if (!(await claimPostSlot(store, day, token))) {
    return { status: 'busy', postId: await getPostId(store, day), title: route.title };
  }
  try {
    const post = await reddit.submitCustomPost({ title: route.title });
    await setPostId(store, day, post.id);
    await pinDay(store, day, post.id);
    try {
      await scorecardThread(store, day, post.id, route);
    } catch (e) {
      console.error(`scorecard thread for ${day} not made yet (sharing makes it later): ${e}`);
    }
    return { status: 'created', postId: post.id, title: route.title };
  } catch (e) {
    await releasePostSlot(store, day);
    throw e;
  }
}

const threadKey = (day: string) => `scorethread:${day}`;

/** The pinned comment that opens the day's scorecards. */
export function threadText(route: DailyRoute): string {
  return (
    `**Scorecards · Tomare! #${route.number}**\n\n` +
    'Finish today\'s run and tap SHARE: your scorecard lands here as a reply. ' +
    'Which stop got you, and how close did you get to the mark?'
  );
}

/**
 * The day's scorecard thread: one pinned comment from the app on the day's post; shared
 * scorecards are replies to it (Devvit Rules: scores go under one app comment, not top level).
 * Made with the post, or by the first share if that failed. One per day, whoever gets there first.
 */
export async function scorecardThread(store: Store, day: string, postId: string, route: DailyRoute): Promise<`t1_${string}`> {
  const known = await store.get(threadKey(day));
  if (known?.startsWith('t1_')) return known as `t1_${string}`;
  const c = await reddit.submitComment({ id: postId as `t3_${string}`, text: threadText(route), runAs: 'APP' });
  try {
    await c.distinguish(true); // pinned to the top of the comments
  } catch (e) {
    console.error(`scorecard thread not pinned: ${e}`);
  }
  await store.set(threadKey(day), c.id, { nx: true });
  const won = await store.get(threadKey(day));
  if (won !== c.id) {
    // Someone else made it at the same moment: keep theirs.
    try {
      await c.delete();
    } catch (e) {
      console.error(`spare scorecard thread not deleted: ${e}`);
    }
  }
  return (won ?? c.id) as `t1_${string}`;
}

/**
 * Today's post is pinned to the top of the subreddit and yesterday's comes down, so anyone who
 * opens the subreddit (or follows an old link to it) lands on a live daily run. Best effort.
 */
export async function pinDay(store: Store, day: string, postId: string): Promise<void> {
  try {
    const prev = await getPostId(store, addDays(day, -1));
    if (prev?.startsWith('t3_') && prev !== postId) {
      await (await reddit.getPostById(prev as `t3_${string}`)).unsticky();
    }
  } catch (e) {
    console.error(`unpinning ${addDays(day, -1)} failed: ${e}`);
  }
  try {
    await (await reddit.getPostById(postId as `t3_${string}`)).sticky(1);
  } catch (e) {
    console.error(`pinning ${day} failed: ${e}`);
  }
}

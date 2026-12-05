import { expect, test } from '@playwright/test';
import { dailyState, driveToRunCard, openGame } from './fixtures';

/** The finished daily run ends on one next step: tomorrow's train and a JOIN button; the per-stop
 * maths stays folded until tapped. */
test('run card: JOIN the subreddit beside the next train; score maths folded', async ({ page }, info) => {
  // Inside Reddit the client context carries the subreddit's name.
  await page.addInitScript(() => {
    (globalThis as { devvit?: unknown }).devvit = { context: { subredditName: 'TomareGame' } };
  });
  await openGame(page, await dailyState({ mine: [] }), 'autopilot', true);
  await driveToRunCard(page, 4);
  const card = page.locator('.result .card');

  const details = card.locator('.score-details');
  await expect(details).toBeHidden();
  await card.locator('.details-toggle').click();
  await expect(details).toBeVisible();
  await expect(details.locator('.card-small')).toHaveCount(4);

  const join = card.locator('.join-btn');
  await expect(join).toHaveText('JOIN r/TomareGame');
  await expect(card.locator('.next-row .next-train')).toHaveText(/^NEXT TRAIN IN /);
  await join.click();
  await expect(join).toHaveText('JOINED ✓');
  await expect(join).toBeDisabled();
  // Joined: the button stays away next time.
  expect(await page.evaluate(() => localStorage.getItem('tomare.joined.v1'))).toBe('1');
  await page.screenshot({ path: info.outputPath('run-card-join.png'), fullPage: true });
});

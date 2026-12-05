import { expect, test } from '@playwright/test';
import { dailyState, driveToRunCard, openGame, type JourneyCall } from './fixtures';

/** A full daily run (Dec 1: four stops) reports to Devvit Journeys: ready, start on the first
 * brake, progress after each counted stop, and a completed end with the run's total. */
test('daily run reports its journey: ready, start, progress per stop, complete', async ({ page }) => {
  const calls: JourneyCall[] = [];
  await openGame(page, await dailyState({ mine: [] }), 'autopilot', true, calls);
  await driveToRunCard(page, 4);
  await expect.poll(() => calls.some((c) => c.path === 'end'), { timeout: 10_000 }).toBe(true);

  const paths = calls.map((c) => c.path);
  expect(paths[0]).toBe('app-ready');
  expect(paths.filter((p) => p === 'start')).toHaveLength(1);
  expect(paths.indexOf('start')).toBeLessThan(paths.indexOf('progress'));
  const progress = calls.filter((c) => c.path === 'progress').map((c) => c.body);
  expect(progress.map((b) => b.progress)).toEqual([0.25, 0.5, 0.75, 1]);
  expect(progress.every((b) => b.journeyId === 'journey_test_1' && b.action === 'stop')).toBe(true);
  const end = calls.find((c) => c.path === 'end')?.body;
  expect(end).toMatchObject({ journeyId: 'journey_test_1', complete: true, game: { win: true } });
  expect(Number((end?.game as { score: number }).score)).toBeGreaterThan(0);
});

/** Practice is not a journey: no start, no progress, no end. */
test('practice after the daily run sends no journey events', async ({ page }) => {
  const calls: JourneyCall[] = [];
  await openGame(page, await dailyState({ mine: [0, 0, 0, 0] }), 'autopilot', true, calls);
  await page.waitForFunction(() => document.body.dataset.phase === 'result', null, { timeout: 60_000 });
  await page.waitForTimeout(1000);
  expect(calls.map((c) => c.path)).toEqual(['app-ready']);
});

import { expect, test } from '@playwright/test';
import { dailyState, openGame, phase } from './fixtures';

// Dec 21 (a generated Monday) has a caution signal before its first stop, Hamamatsucho.
test('a caution stop: the board says so, the train comes in slow, and it drives like any stop', async ({ page }, info) => {
  const daily = await dailyState({ mine: [], day: '2026-12-21' });
  expect(daily.route.stops[0]).toMatchObject({ id: 'hamamatsucho', caution: true, entrySpeedKmh: 36 });
  await openGame(page, daily, 'test&autopilot');
  const line = page.locator('.board-caution');
  await expect(line).toHaveText('CAUTION SIGNAL · SLOW ENTRY 36 km/h');
  const a = await line.boundingBox();
  const b = await page.locator('.board').boundingBox();
  expect(a && b && a.x + a.width <= b.x + b.width).toBeTruthy();
  await page.waitForTimeout(700);
  await page.screenshot({ path: `tests/e2e/.results/caution-${info.project.name}.png` });
  // The ideal drive still lands on the mark, on time.
  await page.waitForFunction(() => document.body.dataset.phase === 'result', null, { timeout: 60_000 });
  expect(await phase(page)).toBe('result');
  await expect(page.locator('.stamp').first()).toHaveText(/PERFECT|GREAT/);
});

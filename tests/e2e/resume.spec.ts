import { expect, test } from '@playwright/test';
import { runTotal } from '../../src/shared/sim/score';
import { fromDailyStop } from '../../src/shared/daily';
import { dailyState, openGame } from './fixtures';

test.describe('resuming the daily run', () => {
  test('reopening after two counted stops carries on at stop 3 with the points and multiplier kept', async ({ page }) => {
    const daily = await dailyState({ mine: [0, 0] });
    const banked = runTotal(daily.stops.slice(0, 2).map((s) => (s ? fromDailyStop(s) : null))).total;
    await openGame(page, daily);
    await expect(page.locator('.toast')).toHaveText('RESUMING AT STOP 3');
    await expect(page.locator('.board-count')).toHaveText('STOP 3 / 4');
    await expect(page.locator('.mode-badge')).toHaveText(/DAILY RUN/);
    await expect(page.getByText(`${banked} PTS`)).toBeVisible();
    await expect(page.getByText('×3', { exact: true })).toBeVisible();
  });

  test('a fresh day starts at stop 1; a finished one is practice from stop 1', async ({ page }) => {
    await openGame(page, await dailyState({ mine: [] }));
    await expect(page.locator('.board-count')).toHaveText('STOP 1 / 4');
    await expect(page.locator('.toast')).toBeHidden();
    await page.unrouteAll();
    await openGame(page, await dailyState({ mine: [0, 0, 0, 0] }));
    await expect(page.locator('.board-count')).toHaveText('STOP 1 / 4');
    await expect(page.locator('.mode-badge')).not.toHaveText(/DAILY RUN/);
  });
});

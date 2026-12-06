import { expect, test } from '@playwright/test';
import { dailyState, openGame } from './fixtures';

/** While today's run loads, a loading screen covers the HUD (never a placeholder route), and it
 * goes once the station board is up. */
test('loading screen until the station board, never a placeholder stop count', async ({ page }) => {
  const daily = await dailyState({ mine: [] });
  let release: () => void = () => undefined;
  const held = new Promise<void>((r) => (release = r));
  await page.addInitScript(() =>
    localStorage.setItem('tomare.hints.v1', JSON.stringify({ intro: true, lever: true, mark: true })),
  );
  await page.route('**/api/**', async (r) => {
    if (r.request().url().endsWith('/api/daily')) {
      await held; // the server is slow today
      return r.fulfill({ contentType: 'application/json', body: JSON.stringify(daily) });
    }
    return r.fulfill({ status: 404, body: '' });
  });
  await page.goto('/game.html?test');
  const cover = page.locator('.boot-cover');
  await expect(cover).toBeVisible();
  await expect(cover).toContainText('LOADING');
  release();
  await expect(page.locator('.board-en')).toHaveText('Shibuya');
  await expect(cover).toHaveCount(0);
});

test('opening straight to the leaderboard also clears the loading screen', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('tomare.leaderboard.request', '1'));
  await openGame(page, await dailyState({ mine: [] }));
  await expect(page.locator('.boot-cover')).toHaveCount(0, { timeout: 10_000 });
  await expect(page.getByText(/LEADERBOARD/).first()).toBeVisible();
});

import { expect, test } from '@playwright/test';
import { dailyState, openGame, openSplash } from './fixtures';

// Generated days after the Dec 1–16 key days: Dec 18 is a Friday, Dec 19 a Saturday, Dec 20 a Sunday.
test.describe('day-of-week service', () => {
  test('the splash board names the service: weekday as usual, Saturday rapid, Sunday', async ({ page }) => {
    await openSplash(page, '2026-12-18');
    await expect(page.locator('#condition')).toHaveText(/^(CLEAR|RAIN|RUSH HOUR|EXPRESS) · 5 STOPS$/);
    await openSplash(page, '2026-12-19');
    await expect(page.locator('#condition')).toHaveText('SATURDAY RAPID · 5 STOPS');
    await openSplash(page, '2026-12-20');
    await expect(page.locator('#condition')).toHaveText(/^SUNDAY · (CLEAR|RAIN) · 6 STOPS$/);
    // The LED line stays on one line on every screen.
    const box = await page.locator('#condition').boundingBox();
    expect(box?.height ?? 99).toBeLessThan(40);
  });

  test('the Saturday rapid stops at every other station: Gotanda, then Shinagawa, passing Osaki', async ({ page }) => {
    // Dec 19: Gotanda, Shinagawa, Tamachi, Shimbashi, Tokyo. The platform sign still shows the
    // real next station, Osaki, which the rapid runs through.
    await openGame(page, await dailyState({ mine: [], day: '2026-12-19' }));
    await expect(page.locator('.board-en')).toHaveText('Gotanda');
    await expect(page.locator('.board-next-ahead')).toHaveText('大崎Osaki →');
    await expect(page.locator('.board-next-back')).toHaveText('目黒← Meguro');
  });
});

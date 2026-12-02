import { expect, test, type Locator } from '@playwright/test';
import { dailyState, openGame, withStations } from './fixtures';

async function inside(inner: Locator, outer: Locator): Promise<void> {
  const a = await inner.boundingBox();
  const b = await outer.boundingBox();
  expect(a && b).toBeTruthy();
  if (!a || !b) return;
  expect(a.x).toBeGreaterThanOrEqual(b.x);
  expect(a.x + a.width).toBeLessThanOrEqual(b.x + b.width);
}

test.describe('station name board', () => {
  test('the route runs against loop order: Ebisu behind, Harajuku ahead of Shibuya', async ({ page }) => {
    await openGame(page, await dailyState({ mine: [] }));
    await expect(page.locator('.board-en')).toHaveText('Shibuya');
    await expect(page.locator('.board-next-back')).toHaveText('恵比寿← Ebisu');
    await expect(page.locator('.board-next-ahead')).toHaveText('原宿Harajuku →');
  });

  test('the longest neighbour fits, and the board never covers the lever', async ({ page }) => {
    const daily = withStations(await dailyState({ mine: [] }), [
      { id: 'shinagawa', name: 'Shinagawa', nameJa: '品川' },
      { id: 'tamachi', name: 'Tamachi', nameJa: '田町' },
    ]);
    await openGame(page, daily);
    const board = page.locator('.board');
    await expect(page.locator('.board-next-back')).toHaveText('大崎← Osaki');
    await expect(page.locator('.board-next-ahead')).toHaveText('高輪ゲートウェイTakanawa Gateway →');
    for (const side of ['.board-next-back', '.board-next-ahead']) {
      for (const line of await page.locator(`${side} > div`).all()) await inside(line, board);
    }
    const b = await board.boundingBox();
    const lever = await page.locator('.lever').boundingBox();
    if (b && lever && b.x + b.width > lever.x) expect(b.y + b.height).toBeLessThanOrEqual(lever.y);
    await expect(board).toHaveCSS('pointer-events', 'none');
  });
});

import { expect, test } from '@playwright/test';
import { dailyState, openGame } from './fixtures';

/** Practice after today's run, braking 8 ticks late: about a metre past the mark, an OK. */
test('stop result card: the hint sits beside a narrow stamp, RETRY beside the primary button', async ({ page }, info) => {
  await openGame(page, await dailyState({ mine: [0, 0, 0, 0] }), 'autopilot=8');
  await page.waitForFunction(() => document.body.dataset.phase === 'result', null, { timeout: 60_000 });
  await page.waitForTimeout(1500); // the stamp's slam-in animation scales it while it lands
  const card = page.locator('.result .card');
  const stamp = card.locator('.tier-row .stamp');
  await expect(stamp).toHaveText('OK');
  const s = await stamp.boundingBox();
  const h = await card.locator('.tier-row .tier-hint').boundingBox();
  expect(s && h).toBeTruthy();
  if (s && h) {
    expect(h.x).toBeGreaterThan(s.x + s.width);
    expect(h.y).toBeLessThan(s.y + s.height);
  }
  const retry = await card.getByRole('button', { name: 'RETRY' }).boundingBox();
  const next = await card.getByRole('button', { name: 'NEXT STOP' }).boundingBox();
  expect(retry && next).toBeTruthy();
  if (retry && next) {
    expect(next.x).toBeGreaterThan(retry.x + retry.width);
    expect(Math.abs(retry.y + retry.height / 2 - (next.y + next.height / 2))).toBeLessThan(next.height / 2);
  }
  await page.screenshot({ path: info.outputPath('stop-card.png') });
});

/** The first counted stop, driven ideally: PERFECT and a new gold stamp in the card's corner. */
test('stop result card: on a stamp stop the hint goes under the tier, clear of the stamp', async ({ page }, info) => {
  await openGame(page, await dailyState({ mine: [] }), 'autopilot', true);
  await page.waitForFunction(() => document.body.dataset.phase === 'result', null, { timeout: 60_000 });
  const card = page.locator('.result .card');
  const eki = card.locator('.eki');
  await expect(eki).toBeVisible({ timeout: 5000 });
  await page.waitForTimeout(1500); // the slam-in animations
  const s = await card.locator('.tier-row .stamp').boundingBox();
  const h = await card.locator('.tier-row .tier-hint').boundingBox();
  const e = await eki.boundingBox();
  expect(s && h && e).toBeTruthy();
  if (s && h && e) {
    expect(h.y).toBeGreaterThanOrEqual(s.y + s.height - 1);
    const overlaps = h.x < e.x + e.width && e.x < h.x + h.width && h.y < e.y + e.height && e.y < h.y + h.height;
    expect(overlaps).toBe(false);
  }
  await page.screenshot({ path: info.outputPath('stamp-card.png') });
});

import { expect, test } from '@playwright/test';
import { dailyState, driveToRunCard, openGame } from './fixtures';

/** Today's run is done (three drivers on the railway, two rivals); then a practice run, driven
 * by the autopilot braking one tick early, so it stops just short of the marks. */
test('run card: squares, near misses, your part in the railway, next train, race a ghost', async ({ page }) => {
  const daily = await dailyState({
    others: [
      { userId: 't2_a', username: 'kenji_rides', shifts: [0, 0, 0, 0] },
      { userId: 't2_b', username: 'mika', shifts: [3, -2, 1, 0] },
    ],
    mine: [0, -1, 2, 1],
  });
  await openGame(page, daily, 'autopilot=-1');
  await driveToRunCard(page, 4);
  const card = page.locator('.result .card');

  // Each square's letters match its tier; GOOD and GREAT read differently.
  const LETTERS = { perfect: 'P', great: 'GR', good: 'GD', ok: 'OK', miss: 'M' };
  for (const sq of await card.locator('.square').all()) {
    const tier = /tier-bg-(\w+)/.exec((await sq.getAttribute('class')) ?? '')?.[1] as keyof typeof LETTERS;
    await expect(sq).toHaveText(LETTERS[tier]);
  }

  await expect(card.locator('.near-miss-line').first()).toHaveText(/^\w[\w -]*: \d+ cm off (GREAT|PERFECT)\.$/);
  await expect(card.getByText(/^YOUR RUN: \d\/4 ON TIME · \d PERFECT$/)).toBeVisible();
  await expect(card.getByText(/PUNCTUALITY .*\d+\.\d%$/)).toBeVisible();
  await expect(card.locator('.next-train')).toHaveText(/^NEXT TRAIN IN (\d+h )?\d+m$/);

  const race = card.locator('.race-btn');
  await expect(race).toHaveText(/^RACE u\/(kenji_rides|mika) AT [A-Z]+ →$/);
  const station = /AT ([A-Z]+)/.exec(await race.innerText())?.[1] ?? '';
  await race.click();
  await page.waitForFunction(() => document.body.dataset.phase === 'board' || document.body.dataset.phase === 'drive');
  await expect(page.locator('.board-en')).toHaveText(new RegExp(station, 'i'));
  await expect(page.locator('.mode-badge')).toHaveText(/PRACTICE/);
  await expect(page.locator('.rival-tag')).toHaveText(['kenji_rides', 'mika']);
});

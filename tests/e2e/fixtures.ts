import type { Page } from '@playwright/test';
import { parseLog, resolveCached, stopKey, type DailyState, type SplashState } from '../../src/shared/daily';
import type { InputLog } from '../../src/shared/sim/replay';
import { loadRank, loadRivals, railStats, routeFor } from '../../src/server/core/community';
import { loadBests, loadDailyStops, loadStamps, loadStreak, streakView, submitStop } from '../../src/server/core/daily';

import { fakeStore } from '../../src/server/core/fake-store.test-helper';

/** Dec 1, 2026: a key day, Shibuya → Harajuku → Yoyogi → Shinjuku (4 stops). */
export const DAY = '2026-12-01';
const DEFAULT_DAY = DAY;
export const ME = { userId: 't2_me', username: 'tester' };

/** The ideal drive at stop i, braking `shift` ticks late (+) or early (−). */
function drive(route: DailyState['route'], i: number, shift: number): InputLog {
  return resolveCached(route.stops[i]!).idealLog.map((e) => ({ tick: Math.max(0, e.tick + shift), notch: e.notch }));
}

/**
 * GET /api/daily as the server would answer it, built by the real server code on an in-memory
 * store: `others` drive the whole day first (they become rivals and fill the railway), then you
 * drive your counted stops (one shift per stop).
 */
export async function dailyState(o: {
  mine: number[];
  others?: { userId: string; username: string; shifts: number[] }[];
  day?: string;
}): Promise<DailyState> {
  const DAY = o.day ?? DEFAULT_DAY;
  const store = fakeStore();
  const route = await routeFor(store, DAY);
  for (const p of o.others ?? []) {
    for (const [i, k] of p.shifts.entries()) await submitStop(store, { day: DAY, ...p, index: i, log: drive(route, i, k) });
  }
  for (const [i, k] of o.mine.entries()) await submitStop(store, { day: DAY, ...ME, index: i, log: drive(route, i, k) });
  const stamps = await loadStamps(store, ME.userId);
  return {
    day: DAY,
    route,
    username: ME.username,
    stops: await loadDailyStops(store, DAY, ME.userId, route.stops.length),
    stamps,
    streak: streakView(await loadStreak(store, ME.userId), DAY),
    bests: await loadBests(store, ME.userId, route.stops.map(stopKey)),
    dev: false,
    introSeen: true,
    rivals: await loadRivals(store, DAY, route.stops.length, ME.username),
    rail: await railStats(store, DAY),
    rank: await loadRank(store, ME.userId, stamps),
    departed: null,
    shared: false,
  };
}

/** Today's route with other stations swapped in (for name boards). */
export function withStations(d: DailyState, stations: { id: string; name: string; nameJa: string }[]): DailyState {
  const stops = d.route.stops.map((s, i) => ({ ...s, ...(stations[i] ?? {}) }));
  return { ...d, route: { ...d.route, stops }, stops: stops.map(() => null) };
}

/**
 * Opens the game with GET /api/daily answered by `daily` and every other /api call failing (the
 * game treats that as offline for that call). First-run hints are marked seen.
 */
export type JourneyCall = { path: string; body: Record<string, unknown> };

export async function openGame(
  page: Page,
  daily: DailyState,
  query = 'test',
  live = false,
  journeyCalls?: JourneyCall[],
): Promise<void> {
  await page.addInitScript(() =>
    localStorage.setItem('tomare.hints.v1', JSON.stringify({ intro: true, lever: true, mark: true })),
  );
  // `live`: POST /api/daily/stop is answered by the real server code too (counted stops, stamps).
  const store = fakeStore();
  await page.route('**/api/**', async (r) => {
    const url = r.request().url();
    if (url.endsWith('/api/daily')) return r.fulfill({ contentType: 'application/json', body: JSON.stringify(daily) });
    if (live && url.endsWith('/api/join')) return r.fulfill({ contentType: 'application/json', body: '{"joined":true}' });
    // Devvit Journeys: record each call and answer like Reddit does for an unpublished build.
    const j = /\/api\/telemetry\/journey\/([\w-]+)$/.exec(url);
    if (j && journeyCalls) {
      const body = (r.request().postDataJSON() ?? {}) as Record<string, unknown>;
      journeyCalls.push({ path: j[1] ?? '', body });
      const receipt = { status: 'JOURNEY_RECEIPT_DENIED_NOT_ALLOWLISTED', message: 'not allowlisted' };
      const res = j[1] === 'start' ? { journeyId: 'journey_test_1', receipt } : { receipt };
      return r.fulfill({ contentType: 'application/json', body: JSON.stringify(res) });
    }
    if (live && url.endsWith('/api/daily/stop')) {
      const b = r.request().postDataJSON() as { index: number; log: unknown };
      await store.set(`route:${daily.day}`, JSON.stringify(daily.route));
      const log = parseLog(b.log);
      const res = log && (await submitStop(store, { day: daily.day, ...ME, index: b.index, log }));
      return res
        ? r.fulfill({ contentType: 'application/json', body: JSON.stringify(res) })
        : r.fulfill({ status: 400, body: '' });
    }
    return r.fulfill({ status: 404, body: '' });
  });
  await page.goto(`/game.html?${query}`);
}

/** The splash (inline post) with GET /api/splash answered for a fresh `day`: no runs yet. */
export async function openSplash(page: Page, day: string): Promise<void> {
  const store = fakeStore();
  const splash: SplashState = {
    day,
    route: await routeFor(store, day),
    streak: streakView(await loadStreak(store, ME.userId), day),
    topScore: null,
    you: null,
    nextDayAtMs: Date.now() + 3_600_000,
    rail: await railStats(store, day),
    rank: null,
    departed: null,
    shift: null,
  };
  await page.route('**/api/**', (r) =>
    r.request().url().endsWith('/api/splash')
      ? r.fulfill({ contentType: 'application/json', body: JSON.stringify(splash) })
      : r.fulfill({ status: 404, body: '' }),
  );
  await page.goto('/splash.html');
}

export const phase = (page: Page) => page.evaluate(() => document.body.dataset.phase ?? '');

/** Autopilot: wait for each stop's result card and press Enter, until the run card is up. */
export async function driveToRunCard(page: Page, stops: number): Promise<void> {
  for (let i = 0; i < stops; i++) {
    await page.waitForFunction(() => document.body.dataset.phase === 'result', null, { timeout: 60_000 });
    await page.waitForTimeout(2500); // the result card's reveal
    await page.keyboard.press('Enter');
    if (i < stops - 1) await page.waitForFunction(() => document.body.dataset.phase !== 'result', null, { timeout: 10_000 });
  }
  await page.waitForFunction(() => document.body.dataset.phase === 'run', null, { timeout: 10_000 });
}

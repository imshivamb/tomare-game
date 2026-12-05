import { Hono } from 'hono';
import { telemetry } from '@devvit/analytics/server/reddit';

/**
 * Devvit Journeys: the five telemetry endpoints the browser client
 * (@devvit/analytics/client/reddit) posts to, served by Hono. The SDK's own router is Express,
 * so these mirror it and call the SDK's server telemetry client. Its progress and end calls also
 * tell Reddit the player started or completed today's game (the Games tab).
 *
 * Telemetry never breaks the game: any failure answers 200 with an unspecified receipt.
 * Playtest and unpublished builds get a DENIED receipt from Reddit; that is expected.
 */
export const journey = new Hono();

const UNSPECIFIED = {
  receipt: { status: 'JOURNEY_RECEIPT_UNSPECIFIED', message: 'Telemetry unavailable.' },
} as const;

const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() !== '' ? v : undefined);

async function body(c: { req: { json: () => Promise<unknown> } }): Promise<Record<string, unknown>> {
  try {
    const b = await c.req.json();
    return typeof b === 'object' && b !== null ? (b as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

async function safe<T>(what: string, f: () => Promise<T>): Promise<T | typeof UNSPECIFIED> {
  try {
    return await f();
  } catch (e) {
    console.error(`journey ${what} failed: ${e}`);
    return UNSPECIFIED;
  }
}

journey.post('/start', async (c) => c.json(await safe('start', () => telemetry.startJourney())));

journey.post('/progress', async (c) => {
  const b = await body(c);
  const journeyId = str(b.journeyId);
  const progress = typeof b.progress === 'number' && b.progress >= 0 && b.progress <= 1 ? b.progress : null;
  if (!journeyId || progress === null) return c.json(UNSPECIFIED);
  const action = str(b.action);
  const actionDetails = str(b.actionDetails);
  return c.json(
    await safe('progress', () =>
      telemetry.journeyProgress({
        journeyId,
        progress,
        ...(action ? { action } : {}),
        ...(actionDetails ? { actionDetails } : {}),
      }),
    ),
  );
});

journey.post('/interaction', async (c) => {
  const b = await body(c);
  const action = str(b.action);
  if (!action) return c.json(UNSPECIFIED);
  return c.json(
    await safe('interaction', () =>
      telemetry.journeyInteraction({
        journeyId: str(b.journeyId) ?? '',
        action,
        actionDetails: str(b.actionDetails) ?? '',
      }),
    ),
  );
});

journey.post('/end', async (c) => {
  const b = await body(c);
  const journeyId = str(b.journeyId);
  if (!journeyId) return c.json(UNSPECIFIED);
  const g = typeof b.game === 'object' && b.game !== null ? (b.game as Record<string, unknown>) : null;
  return c.json(
    await safe('end', () =>
      telemetry.endJourney({
        journeyId,
        complete: b.complete === true,
        ...(g
          ? { game: { win: g.win === true, score: typeof g.score === 'number' && Number.isFinite(g.score) ? g.score : 0 } }
          : {}),
      }),
    ),
  );
});

journey.post('/app-ready', async (c) => c.json(await safe('app-ready', () => telemetry.appReady())));

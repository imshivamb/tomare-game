import { telemetry } from '@devvit/analytics/client/reddit';

/**
 * Devvit Journeys for the daily run: start on the first brake of a daily stop (a committed
 * action, never a view), progress after each counted stop, end when the run is complete. This
 * is what lets Reddit's Games tab show today's game as started or completed. Practice is not a
 * journey. Fire and forget: telemetry never blocks or breaks the game.
 */
let started = false;
let ended = false;

const quiet = (p: Promise<unknown>) => void p.catch(() => undefined);

export const journey = {
  appReady(): void {
    quiet(telemetry.appReady());
  },
  /** The first brake input of a daily stop. */
  start(): void {
    if (started || ended) return;
    started = true;
    quiet(telemetry.startJourney());
  },
  /** A counted daily stop: `done` of `count` stops are now banked. */
  stop(done: number, count: number, tier: string): void {
    if (ended || count <= 0) return;
    started = true;
    quiet(telemetry.progress({ progress: Math.min(1, done / count), action: 'stop', actionDetails: tier }));
  },
  /** The daily run is finished; a win is an A or S grade. */
  end(total: number, grade: string): void {
    if (ended) return;
    ended = true;
    quiet(telemetry.endJourney({ complete: true, game: { win: grade === 'S' || grade === 'A', score: total } }));
  },
  interaction(action: 'share' | 'race_ghost' | 'leaderboard' | 'stamp_book' | 'join'): void {
    quiet(telemetry.interaction({ action }));
  },
};

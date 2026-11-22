import { clampNotch } from './sim/notches';
import { runLog, validateLog, type InputLog } from './sim/replay';
import { resolveStop, STAGE1_ROUTE } from './sim/route';
import { scoreStop, type StopScore, type Tier } from './sim/score';
import type { Stop } from './sim/stop';
import type { StampBook } from './stamps';

/**
 * The daily run: the first attempt at each stop of today's route counts (in order), and only that
 * earns stamps and a leaderboard place. Everything else is practice. Pure parts shared by the
 * server (which decides) and the client (which shows it).
 */

/** What the server keeps per counted stop. */
export type DailyStop = { tier: Tier; offsetCm: number; lateS: number; points: number };

export type DailyState = {
  /** UTC day, YYYY-MM-DD. */
  day: string;
  /** null = not logged in (practice only). */
  username: string | null;
  /** Counted result per stop of today's route; null = not driven on the daily run yet. */
  stops: (DailyStop | null)[];
  stamps: StampBook;
  /** Moderators get the dev tools (theme toggle). */
  dev: boolean;
  /** The how-to-play card was seen on any device. */
  introSeen: boolean;
};

export type SubmitRequest = { index: number; log: InputLog };
export type SubmitResponse = {
  /** False when this stop was already counted today (or out of order): practice. */
  counted: boolean;
  /** The server's own replay of the log. */
  score: StopScore;
  stamp: { stationId: string; isNew: boolean } | null;
  stamps: StampBook;
  /** Set when this finished the daily run: the total that went on the leaderboard. */
  leaderboardTotal: number | null;
};

/** The stop index that counts next on the daily run, or null when the daily run is done. */
export function nextDailyIndex(stops: readonly (DailyStop | null)[]): number | null {
  const i = stops.findIndex((s) => s === null);
  return i < 0 ? null : i;
}

/** Cosmetic lighting from the player's local hour: night 18:00–06:00. */
export function isNightHour(hour: number): boolean {
  return hour >= 18 || hour < 6;
}

/** Untrusted JSON → an input log, or null. */
export function parseLog(x: unknown): InputLog | null {
  if (!Array.isArray(x) || x.length > 2000) return null;
  const log: InputLog = [];
  for (const e of x) {
    if (typeof e !== 'object' || e === null || !('tick' in e) || !('notch' in e)) return null;
    const { tick, notch } = e;
    if (typeof tick !== 'number' || typeof notch !== 'number') return null;
    const n = clampNotch(notch);
    if (n !== notch) return null;
    log.push({ tick, notch: n });
  }
  return validateLog(log) ? log : null;
}

const resolved: Stop[] = [];
export function routeStop(index: number): Stop | null {
  const def = STAGE1_ROUTE[index];
  if (!def) return null;
  return (resolved[index] ??= resolveStop(def));
}

/** The authoritative score: replay the log on the shared sim. */
export function replayStop(index: number, log: InputLog): StopScore | null {
  const stop = routeStop(index);
  if (!stop) return null;
  return scoreStop(runLog(stop.conditions, stop, log), stop);
}

export function toDailyStop(s: StopScore): DailyStop {
  return { tier: s.tier, offsetCm: s.offsetCm, lateS: s.lateS, points: s.points };
}

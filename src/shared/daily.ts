import type { Grade, StopHistory } from './progress';
import type { Level } from './rules';
import type { DailyRoute } from './route-gen';
import { clampNotch } from './sim/notches';
import { runLog, validateLog, type InputLog } from './sim/replay';
import { resolveStop } from './sim/route';
import { scoreStop, type StopScore, type Tier } from './sim/score';
import type { Stop, StopDef } from './sim/stop';
import type { StampBook } from './stamps';

/**
 * The daily run: today's 5-stop route; the first attempt at each stop counts (in order), and only
 * that earns or upgrades stamps, the streak and a leaderboard place. Everything else is practice.
 * Pure parts shared by the server (which decides) and the client (which shows it).
 */

/** What the server keeps per counted stop. */
export type DailyStop = { tier: Tier; offsetCm: number; lateS: number; points: number };

export type StreakView = { current: number; best: number; passAvailable: boolean };

export type DailyState = {
  /** UTC day, YYYY-MM-DD. */
  day: string;
  route: DailyRoute;
  /** null = not logged in (practice only). */
  username: string | null;
  /** Counted result per stop of today's route; null = not driven on the daily run yet. */
  stops: (DailyStop | null)[];
  stamps: StampBook;
  streak: StreakView;
  /** Personal bests for today's stops, keyed by stopKey(). */
  bests: Record<string, StopHistory>;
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
  /** Set when this counted stop reached a level: the stamp moment (new, upgraded or repeated). */
  stamp: { stationId: string; level: Level; isNew: boolean; upgraded: boolean } | null;
  stamps: StampBook;
  /** Set when this finished the daily run: the total that went on the leaderboard. */
  leaderboardTotal: number | null;
  /** Set when this finished the daily run. */
  streak: (StreakView & { milestone: number | null }) | null;
};

export type LeaderRow = { rank: number; username: string; total: number; grade: Grade };
export type Leaderboard = { day: string; number: number; top: LeaderRow[]; you: LeaderRow | null; players: number };

/** The splash's LED board in one call. */
export type SplashState = {
  day: string;
  route: DailyRoute;
  streak: StreakView;
  topScore: number | null;
  /** Set once you've finished today's daily run. */
  you: LeaderRow | null;
  /** UTC midnight, ms since epoch: the next train. */
  nextDayAtMs: number;
};

/** The stop index that counts next on the daily run, or null when the daily run is done. */
export function nextDailyIndex(stops: readonly (DailyStop | null)[]): number | null {
  const i = stops.findIndex((s) => s === null);
  return i < 0 ? null : i;
}

/** Personal bests and their ghost logs are per stop variant: the same station on a different
 * day (other weather, gradient, entry speed, platform) is a different stop. */
export function stopKey(d: StopDef): string {
  return [d.id, d.modifier, d.gradientPermil, d.entrySpeedKmh, d.cruiseS, d.platformLengthM, d.overrunLimitM].join('|');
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

const resolved = new Map<string, Stop>();
/** Resolve a stop (ideal drive, timetable); cached, since the ideal drive is the costly part. */
export function resolveCached(def: StopDef): Stop {
  const k = stopKey(def);
  let s = resolved.get(k);
  if (!s) {
    s = resolveStop(def);
    resolved.set(k, s);
  }
  return s;
}

/** The authoritative score: replay the log on the shared sim. */
export function replayStop(def: StopDef, log: InputLog): StopScore {
  const stop = resolveCached(def);
  return scoreStop(runLog(stop.conditions, stop, log), stop);
}

export function toDailyStop(s: StopScore): DailyStop {
  return { tier: s.tier, offsetCm: s.offsetCm, lateS: s.lateS, points: s.points };
}

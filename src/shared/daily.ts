import type { Grade, StopHistory } from './progress';
import { COMMUNITY, levelOfTier, type Bonus, type Level, type Rank } from './rules';
import type { DailyRoute } from './route-gen';
import { clampNotch } from './sim/notches';
import { runLog, validateLog, type InputLog } from './sim/replay';
import { resolveStop } from './sim/route';
import { SCORE, scoreStop, type StopScore, type Tier } from './sim/score';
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

/** One of today's best counted drives at a stop, replayed as a ghost train (server-verified log). */
export type Rival = { username: string; points: number; tier: Tier; log: InputLog };

/** The shared railway: today's subreddit-wide numbers and the community goal. */
export type RailStats = {
  /** Drivers who finished today's daily run. */
  drivers: number;
  /** Counted daily stops so far. */
  stops: number;
  /** Share of daily stops on time (within COMMUNITY.onTimeS); null before the first stop. */
  onTimePct: number | null;
  /** Counted daily stops on time (onTimePct is this over stops, rounded). */
  onTime: number;
  perfects: number;
  /** Today's goal and the bonus it unlocks for tomorrow. */
  goal: { target: number; perfects: number; met: boolean; bonus: Bonus };
  /** The bonus running today (unlocked yesterday), if any. */
  today: Bonus | null;
};

export type RankView = {
  rank: Rank;
  /** Completed daily runs. */
  runs: number;
  stops: number;
  golds: number;
  next: { rank: Rank; runs: number; stops: number; golds: number } | null;
};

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
  /** Per stop: today's best drives (others', up to 3), raced as ghost trains. */
  rivals: Rival[][];
  rail: RailStats;
  rank: RankView | null;
  /** Set on an old post: its day has gone, so this is practice only. */
  departed: { todayPostId: string | null } | null;
  /** The scorecard was already shared to today's post. */
  shared: boolean;
};

/** `day` is set by old posts (practice on their own day's route). */
export type SubmitRequest = { index: number; log: InputLog; day?: string };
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
  /** Set when this finished the daily run: the shared railway with your run in it. */
  rail: RailStats | null;
  /** Set on a counted stop: your driver rank, and whether this stop promoted you. */
  rank: (RankView & { changed: boolean }) | null;
};

export type ShareResponse = { status: 'posted' | 'already' | 'not-finished' | 'failed'; as: 'user' | 'app' | null };

/** `comment`: the player's shared scorecard comment today (a reddit.com URL), if they shared. */
export type LeaderRow = { rank: number; username: string; total: number; grade: Grade; comment?: string };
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
  rail: RailStats;
  rank: RankView | null;
  /** Set on an old post: practice only, with a way to today's post. */
  departed: { todayPostId: string | null } | null;
  /** Drivers on shift now (today's post only), and the realtime channel that updates it. */
  shift: ShiftState | null;
};

/** Drivers on shift now: how many have today's game open, and the realtime channel for updates. */
export type ShiftState = { count: number; channel: string };
/** What the realtime channel carries. */
export type ShiftMessage = { onShift: number };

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

/**
 * A counted stop back as a score, for resuming a daily run on another visit. The server keeps
 * only tier, distance, time and points, so the rest is derived (fails from the tier and the side
 * of the mark, comfort from the bonus) or left neutral (jerk, slip, near miss).
 */
export function fromDailyStop(d: DailyStop): StopScore {
  const missed = d.tier === 'MISS';
  const basePoints = SCORE.points[d.tier];
  const comfortBonus = Math.max(0, d.points - basePoints);
  return {
    offsetCm: d.offsetCm,
    lateS: d.lateS,
    tier: d.tier,
    level: levelOfTier(d.tier),
    distanceTier: d.tier,
    timeCapped: false,
    fails: missed ? [d.offsetCm > 0 ? 'overrun' : 'short'] : [],
    fell: false,
    comfort: Math.round(comfortBonus / SCORE.comfortBonusPerPct),
    kickKmhs: 0,
    finalJerk: 0,
    runJerk: 0,
    slipS: 0,
    basePoints,
    comfortBonus,
    points: d.points,
    nearMiss: null,
  };
}

/** A counted daily stop is on time when it made the platform within COMMUNITY.onTimeS. */
export function isOnTime(s: Pick<DailyStop, 'tier' | 'lateS'>): boolean {
  return s.tier !== 'MISS' && Math.abs(s.lateS) <= COMMUNITY.onTimeS;
}

/** What your finished daily run did for the shared railway (which already includes it). */
export type RailShare = {
  stops: number;
  onTime: number;
  perfects: number;
  /** Today's punctuality without your stops (null when yours were the first), and with them. */
  beforePct: number | null;
  afterPct: number | null;
};

export function railShare(rail: RailStats, yours: readonly (DailyStop | null)[]): RailShare {
  const mine = yours.filter((s): s is DailyStop => s !== null);
  const onTime = mine.filter(isOnTime).length;
  const pct = (on: number, of: number) => (of > 0 ? Math.round((1000 * on) / of) / 10 : null);
  const otherStops = rail.stops - mine.length;
  return {
    stops: mine.length,
    onTime,
    perfects: mine.filter((s) => s.tier === 'PERFECT').length,
    beforePct: otherStops > 0 ? pct(rail.onTime - onTime, otherStops) : null,
    afterPct: pct(rail.onTime, rail.stops),
  };
}

/** Milliseconds until the next day's train: midnight UTC, when the new route goes up. */
export function msToNextTrain(nowMs: number): number {
  const DAY = 86_400_000;
  return DAY - (((nowMs % DAY) + DAY) % DAY);
}

/** "7h 12m", "12m", "under 1m". */
export function fmtWait(ms: number): string {
  const m = Math.floor(ms / 60_000);
  if (m < 1) return 'under 1m';
  const h = Math.floor(m / 60);
  return h > 0 ? `${h}h ${m % 60}m` : `${m}m`;
}

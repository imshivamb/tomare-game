import {
  nextDailyIndex,
  replayStop,
  stopKey,
  toDailyStop,
  type DailyStop,
  type LeaderRow,
  type Leaderboard,
  type StreakView,
  type SubmitResponse,
} from '../../shared/daily';
import { runGrade, recordStop, SIM_VERSION, type StopHistory } from '../../shared/progress';
import { addDays, generateRoute, type DailyRoute } from '../../shared/route-gen';
import type { InputLog } from '../../shared/sim/replay';
import { validateLog } from '../../shared/sim/replay';
import { multipliers, TIERS } from '../../shared/sim/score';
import { addStamp, emptyStampBook, type StampBook } from '../../shared/stamps';
import {
  emptyStreak,
  liveStreak,
  passAvailable,
  recordCompletion,
  type StreakState,
} from '../../shared/streak';

/**
 * Daily run storage. Keys:
 *   route:{day}           DailyRoute JSON (generated ahead, regenerable by moderators)
 *   daily:{day}:{userId}  hash, field = stop index, value = DailyStop JSON (expires after 3 days)
 *   stamps:{userId}       hash, field = station id, value = { count, best } JSON
 *   bests:{userId}        hash, field = stopKey, value = StopHistory JSON (+ simVersion)
 *   streak:{userId}       StreakState JSON
 *   lb:{day}              sorted set, member = username, score = run total (finished daily runs)
 *   post:{day}            the day's post id (one post per day, set with NX)
 *   user:{userId}         hash: introSeen
 * The store is an interface so the logic is tested with an in-memory fake.
 */
export type Store = {
  get(key: string): Promise<string | undefined>;
  set(key: string, value: string, opts?: { nx?: boolean }): Promise<unknown>;
  hGetAll(key: string): Promise<Record<string, string>>;
  hSet(key: string, values: Record<string, string>): Promise<number>;
  del(...keys: string[]): Promise<void>;
  expire(key: string, seconds: number): Promise<void>;
  zAdd(key: string, ...members: { member: string; score: number }[]): Promise<number>;
  zRem(key: string, members: string[]): Promise<number>;
  /** Highest scores first. */
  zTop(key: string, count: number): Promise<{ member: string; score: number }[]>;
  zScore(key: string, member: string): Promise<number | undefined>;
  /** How many members score strictly higher. */
  zCountAbove(key: string, score: number): Promise<number>;
  zCard(key: string): Promise<number>;
};

const DAILY_TTL_S = 3 * 24 * 3600;
const HORIZON_DAYS = 14;
const routeKey = (day: string) => `route:${day}`;
const dailyKey = (day: string, userId: string) => `daily:${day}:${userId}`;
const stampsKey = (userId: string) => `stamps:${userId}`;
const bestsKey = (userId: string) => `bests:${userId}`;
const streakKey = (userId: string) => `streak:${userId}`;
const lbKey = (day: string) => `lb:${day}`;
const postKey = (day: string) => `post:${day}`;
const userKey = (userId: string) => `user:${userId}`;

export function utcDay(now: Date): string {
  return now.toISOString().slice(0, 10);
}

function parseJson(s: string | undefined): unknown {
  try {
    return s === undefined ? null : JSON.parse(s);
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------- routes

function isRoute(v: unknown): v is DailyRoute {
  return typeof v === 'object' && v !== null && 'stops' in v && Array.isArray(v.stops) && 'title' in v;
}

/** Today's (or any day's) route: stored, or generated and stored on first use. */
export async function getRoute(store: Store, day: string): Promise<DailyRoute> {
  const v = parseJson(await store.get(routeKey(day)));
  if (isRoute(v)) return v;
  const r = generateRoute(day);
  await store.set(routeKey(day), JSON.stringify(r), { nx: true });
  return r;
}

/** Generate the routes for today and the next 14 days (existing ones are kept). */
export async function ensureRoutes(store: Store, today: string): Promise<DailyRoute[]> {
  const out: DailyRoute[] = [];
  for (let i = 0; i <= HORIZON_DAYS; i++) out.push(await getRoute(store, addDays(today, i)));
  return out;
}

/** Moderator tool: re-roll a day (bumps the salt). */
export async function regenerateRoute(store: Store, day: string): Promise<DailyRoute> {
  const cur = await getRoute(store, day);
  const r = generateRoute(day, cur.salt + 1);
  await store.set(routeKey(day), JSON.stringify(r));
  return r;
}

// ---------------------------------------------------------------- per user

function parseDailyStop(v: unknown): DailyStop | null {
  if (typeof v !== 'object' || v === null) return null;
  if (!('tier' in v) || !('offsetCm' in v) || !('lateS' in v) || !('points' in v)) return null;
  const { tier, offsetCm, lateS, points } = v;
  const t = TIERS.find((x) => x === tier);
  if (!t || typeof offsetCm !== 'number' || typeof lateS !== 'number' || typeof points !== 'number') return null;
  return { tier: t, offsetCm, lateS, points };
}

export async function loadDailyStops(
  store: Store,
  day: string,
  userId: string,
  count: number,
): Promise<(DailyStop | null)[]> {
  const h = await store.hGetAll(dailyKey(day, userId));
  return Array.from({ length: count }, (_, i) => parseDailyStop(parseJson(h[String(i)])));
}

export async function loadStamps(store: Store, userId: string): Promise<StampBook> {
  const h = await store.hGetAll(stampsKey(userId));
  const book = emptyStampBook();
  for (const [id, raw] of Object.entries(h)) {
    const v = parseJson(raw);
    if (typeof v === 'object' && v !== null && 'count' in v && 'best' in v) {
      const { count, best } = v;
      if (typeof count === 'number' && (best === 'PERFECT' || best === 'GREAT')) book.stamps[id] = { count, best };
    }
  }
  return book;
}

export async function loadStreak(store: Store, userId: string): Promise<StreakState> {
  const v = parseJson(await store.get(streakKey(userId)));
  if (typeof v !== 'object' || v === null || !('current' in v) || !('best' in v)) return emptyStreak();
  const { current, best } = v;
  const lastDay = 'lastDay' in v && typeof v.lastDay === 'string' ? v.lastDay : null;
  const passWeek = 'passWeek' in v && typeof v.passWeek === 'string' ? v.passWeek : null;
  if (typeof current !== 'number' || typeof best !== 'number') return emptyStreak();
  return { current, best, lastDay, passWeek };
}

export function streakView(s: StreakState, today: string): StreakView {
  return { current: liveStreak(s, today), best: s.best, passAvailable: passAvailable(s, today) };
}

function parseHistory(v: unknown): StopHistory | null {
  if (typeof v !== 'object' || v === null || !('points' in v) || !('best' in v)) return null;
  if (!('simVersion' in v) || v.simVersion !== SIM_VERSION || !Array.isArray(v.points)) return null;
  const best = v.best;
  if (best !== null && (typeof best !== 'object' || !('log' in best) || !Array.isArray(best.log))) return null;
  const h = v as StopHistory;
  if (h.best && !validateLog(h.best.log)) return null;
  return h;
}

/** Personal bests for the given stop keys (the ghosts and comparisons for today's stops). */
export async function loadBests(store: Store, userId: string, keys: string[]): Promise<Record<string, StopHistory>> {
  const h = await store.hGetAll(bestsKey(userId));
  const out: Record<string, StopHistory> = {};
  for (const k of keys) {
    const v = parseHistory(parseJson(h[k]));
    if (v) out[k] = v;
  }
  return out;
}

/**
 * Score a finished attempt from its input log. Every attempt updates your personal best for that
 * stop. It counts for the daily run only if it is the next uncounted stop of today's route; then
 * its result is saved, a GREAT or better adds the station's stamp, and the last stop puts the run
 * total on the day's leaderboard and extends the streak.
 */
export async function submitStop(
  store: Store,
  a: { day: string; userId: string; username: string; index: number; log: InputLog },
): Promise<SubmitResponse | null> {
  const route = await getRoute(store, a.day);
  const def = route.stops[a.index];
  if (!def) return null;
  const score = replayStop(def, a.log);

  // Personal best (practice included: the server replayed it, so it's real).
  const bk = stopKey(def);
  const prevBest = (await loadBests(store, a.userId, [bk]))[bk];
  const hist = recordStop(prevBest, score, a.log);
  await store.hSet(bestsKey(a.userId), { [bk]: JSON.stringify({ ...hist, simVersion: SIM_VERSION }) });

  const stops = await loadDailyStops(store, a.day, a.userId, route.stops.length);
  let stamps = await loadStamps(store, a.userId);
  if (nextDailyIndex(stops) !== a.index) {
    return { counted: false, score, stamp: null, stamps, leaderboardTotal: null, streak: null };
  }
  const key = dailyKey(a.day, a.userId);
  await store.hSet(key, { [String(a.index)]: JSON.stringify(toDailyStop(score)) });
  await store.expire(key, DAILY_TTL_S);

  let stamp: SubmitResponse['stamp'] = null;
  const st = addStamp(stamps, def.id, score.tier);
  if (st.earned) {
    stamps = st.book;
    await store.hSet(stampsKey(a.userId), { [def.id]: JSON.stringify(st.book.stamps[def.id]) });
    stamp = { stationId: def.id, isNew: st.isNew };
  }

  let leaderboardTotal: number | null = null;
  let streak: SubmitResponse['streak'] = null;
  stops[a.index] = toDailyStop(score);
  if (nextDailyIndex(stops) === null) {
    leaderboardTotal = dailyTotal(stops);
    await store.zAdd(lbKey(a.day), { member: a.username, score: leaderboardTotal });
    const r = recordCompletion(await loadStreak(store, a.userId), a.day);
    await store.set(streakKey(a.userId), JSON.stringify(r.state));
    streak = { ...streakView(r.state, a.day), milestone: r.milestone };
  }
  return { counted: true, score, stamp, stamps, leaderboardTotal, streak };
}

/** Points per stop times the run multiplier (from the tiers before it). */
export function dailyTotal(stops: readonly (DailyStop | null)[]): number {
  const mults = multipliers(stops.map((s) => (s ? s.tier : null)));
  return stops.reduce((sum, s, i) => sum + (s ? s.points * (mults[i] ?? 1) : 0), 0);
}

// ---------------------------------------------------------------- leaderboard

function row(rank: number, username: string, total: number): LeaderRow {
  return { rank, username, total, grade: runGrade(total) };
}

/** Today's top 10 and your rank (1 = best; ties share a rank). */
export async function getLeaderboard(store: Store, day: string, number: number, username: string | null): Promise<Leaderboard> {
  const key = lbKey(day);
  const top = await store.zTop(key, 10);
  const rows: LeaderRow[] = [];
  for (const m of top) rows.push(row(1 + (await store.zCountAbove(key, m.score)), m.member, m.score));
  let you: LeaderRow | null = null;
  if (username) {
    const s = await store.zScore(key, username);
    if (s !== undefined) you = row(1 + (await store.zCountAbove(key, s)), username, s);
  }
  return { day, number, top: rows, you, players: await store.zCard(key) };
}

// ---------------------------------------------------------------- posts, intro, dev tools

/**
 * Claim the day's post slot. True only for the first caller: one post per day, never more.
 * Written with NX and read back, so it doesn't depend on what SET NX returns.
 */
export async function claimPostSlot(store: Store, day: string, token: string): Promise<boolean> {
  const mine = `pending:${token}`;
  await store.set(postKey(day), mine, { nx: true });
  return (await store.get(postKey(day))) === mine;
}

export async function setPostId(store: Store, day: string, postId: string): Promise<void> {
  await store.set(postKey(day), postId);
}

export async function getPostId(store: Store, day: string): Promise<string | null> {
  const v = await store.get(postKey(day));
  return v && !v.startsWith('pending:') ? v : null;
}

export async function releasePostSlot(store: Store, day: string): Promise<void> {
  await store.del(postKey(day));
}

/** The how-to-play card: remembered per user so returning players skip it on any device. */
export async function loadIntroSeen(store: Store, userId: string): Promise<boolean> {
  return (await store.hGetAll(userKey(userId))).introSeen === '1';
}

export async function markIntroSeen(store: Store, userId: string): Promise<void> {
  await store.hSet(userKey(userId), { introSeen: '1' });
}

/** Dev/mod tool: forget today's daily run (and its leaderboard entry) so it can be played again. */
export async function resetDaily(store: Store, day: string, userId: string, username: string): Promise<void> {
  await store.del(dailyKey(day, userId));
  await store.zRem(lbKey(day), [username]);
}

/** Dev/mod tool: empty the stamp book. */
export async function resetStamps(store: Store, userId: string): Promise<void> {
  await store.del(stampsKey(userId));
}

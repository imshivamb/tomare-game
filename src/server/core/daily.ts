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
import { LEVELS, RULES, type Level } from '../../shared/rules';
import {
  shareLinks,
  railStats,
  recordDriverStop,
  recordRailDriver,
  recordRailStop,
  recordRival,
  routeFor,
  setPostDay,
} from './community';
import { addStamp, emptyStampBook, parseStampEntry, type StampBook } from '../../shared/stamps';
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
 *   stamps:{userId}       hash, field = station id, value = { level, count } JSON
 *   stats:stops           hash: counters of all counted daily stops (total, none, ink, silver, gold)
 *   stats:stops:{day}     the same for one day
 *   stoplog:{day}         hash, field = userId:index, value = { username, station, cm, lateS, tier, level } JSON
 * The community keys (rivals, the shared railway, bonuses, ranks) are in community.ts.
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
  hIncrBy(key: string, field: string, by: number): Promise<number>;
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
  /** Remove members scoring below `score`. */
  zRemBelow(key: string, score: number): Promise<void>;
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
const STATS_KEY = 'stats:stops';
const statsDayKey = (day: string) => `stats:stops:${day}`;
const stopLogKey = (day: string) => `stoplog:${day}`;
const STATS_TTL_S = 60 * 24 * 3600;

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
    const e = parseStampEntry(parseJson(raw));
    if (e) book.stamps[id] = e;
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
 * its result is saved and logged for the stamp stats, a level (ink, silver, gold) adds to the
 * station's stamp and upgrades it if better, and the last stop puts the run
 * total on the day's leaderboard and extends the streak.
 */
export async function submitStop(
  store: Store,
  a: { day: string; userId: string; username: string; index: number; log: InputLog; practiceOnly?: boolean },
): Promise<SubmitResponse | null> {
  const route = await routeFor(store, a.day);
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
  if (a.practiceOnly || nextDailyIndex(stops) !== a.index) {
    return { counted: false, score, stamp: null, stamps, leaderboardTotal: null, streak: null, rail: null, rank: null };
  }
  const key = dailyKey(a.day, a.userId);
  await store.hSet(key, { [String(a.index)]: JSON.stringify(toDailyStop(score)) });
  await store.expire(key, DAILY_TTL_S);

  await logDailyStop(store, a.day, `${a.userId}:${a.index}`, {
    username: a.username,
    station: def.id,
    cm: score.offsetCm,
    lateS: score.lateS,
    tier: score.tier,
    level: score.level,
  });

  // The shared railway: today's numbers, this drive as a ghost for others, your driver rank.
  await recordRival(store, a.day, a.index, a.username, score, a.log);
  await recordRailStop(store, a.day, score);

  let stamp: SubmitResponse['stamp'] = null;
  const before = stamps;
  const st = addStamp(stamps, def.id, score.level);
  if (st.level) {
    stamps = st.book;
    await store.hSet(stampsKey(a.userId), { [def.id]: JSON.stringify(st.book.stamps[def.id]) });
    stamp = { stationId: def.id, level: st.level, isNew: st.isNew, upgraded: st.upgraded };
  }
  stops[a.index] = toDailyStop(score);
  const completed = nextDailyIndex(stops) === null;
  const rank = await recordDriverStop(store, a.userId, before, stamps, completed);

  let leaderboardTotal: number | null = null;
  let streak: SubmitResponse['streak'] = null;
  let rail: SubmitResponse['rail'] = null;
  if (completed) {
    leaderboardTotal = dailyTotal(stops);
    await store.zAdd(lbKey(a.day), { member: a.username, score: leaderboardTotal });
    const r = recordCompletion(await loadStreak(store, a.userId), a.day);
    await store.set(streakKey(a.userId), JSON.stringify(r.state));
    streak = { ...streakView(r.state, a.day), milestone: r.milestone };
    await recordRailDriver(store, a.day);
    rail = await railStats(store, a.day);
  }
  return { counted: true, score, stamp, stamps, leaderboardTotal, streak, rail, rank };
}

/** Points per stop times the run multiplier (from the tiers before it). */
export function dailyTotal(stops: readonly (DailyStop | null)[]): number {
  const mults = multipliers(stops.map((s) => (s ? s.tier : null)));
  return stops.reduce((sum, s, i) => sum + (s ? s.points * (mults[i] ?? 1) : 0), 0);
}

// ---------------------------------------------------------------- stamp stats

type StopLog = { username: string; station: string; cm: number; lateS: number; tier: string; level: Level | null };

/** Every counted daily stop: its result in the day's log, and the level counters (all time and per day). */
async function logDailyStop(store: Store, day: string, field: string, e: StopLog): Promise<void> {
  await store.hSet(stopLogKey(day), { [field]: JSON.stringify(e) });
  await store.expire(stopLogKey(day), STATS_TTL_S);
  for (const k of [STATS_KEY, statsDayKey(day)]) {
    await store.hIncrBy(k, 'total', 1);
    await store.hIncrBy(k, e.level ?? 'none', 1);
  }
  await store.expire(statsDayKey(day), STATS_TTL_S);
}

export type LevelCounts = { total: number; none: number } & Record<Level, number>;
export type StampStats = { all: LevelCounts; today: LevelCounts };

async function readCounts(store: Store, key: string): Promise<LevelCounts> {
  const h = await store.hGetAll(key);
  const n = (f: string) => Number(h[f] ?? 0) || 0;
  return { total: n('total'), none: n('none'), ink: n('ink'), silver: n('silver'), gold: n('gold') };
}

export async function stampStats(store: Store, day: string): Promise<StampStats> {
  return { all: await readCounts(store, STATS_KEY), today: await readCounts(store, statsDayKey(day)) };
}

/**
 * "214 daily stops: ink or better 54% (target 50–60), silver or better 23% (20–30), gold 6% (5–10).
 * Exactly: none 46%, ink 31%, silver 17%, gold 6%."
 */
export function formatStats(c: LevelCounts): string {
  if (c.total === 0) return 'No daily stops yet.';
  const pct = (x: number) => `${Math.round((100 * x) / c.total)}%`;
  const atLeast = (l: Level) => LEVELS.slice(LEVELS.indexOf(l)).reduce((sum, x) => sum + c[x], 0);
  const t = (l: Level) => `${RULES.target[l][0]}–${RULES.target[l][1]}`;
  return (
    `${c.total} daily ${c.total === 1 ? 'stop' : 'stops'}: ` +
    `ink or better ${pct(atLeast('ink'))} (target ${t('ink')}), ` +
    `silver or better ${pct(atLeast('silver'))} (${t('silver')}), ` +
    `gold ${pct(c.gold)} (${t('gold')}). ` +
    `Exactly: none ${pct(c.none)}, ink ${pct(c.ink)}, silver ${pct(c.silver)}, gold ${pct(c.gold)}.`
  );
}

// ---------------------------------------------------------------- leaderboard

function row(rank: number, username: string, total: number, stops: number, comment?: string): LeaderRow {
  const r: LeaderRow = { rank, username, total, grade: runGrade(total, stops) };
  return comment ? { ...r, comment } : r;
}

/** Today's top 10 and your rank (1 = best; ties share a rank); names link to shared scorecards. */
export async function getLeaderboard(
  store: Store,
  day: string,
  number: number,
  username: string | null,
  stops = 5,
): Promise<Leaderboard> {
  const key = lbKey(day);
  const top = await store.zTop(key, 10);
  const links = await shareLinks(store, day);
  const rows: LeaderRow[] = [];
  for (const m of top) rows.push(row(1 + (await store.zCountAbove(key, m.score)), m.member, m.score, stops, links[m.member]));
  let you: LeaderRow | null = null;
  if (username) {
    const s = await store.zScore(key, username);
    if (s !== undefined) you = row(1 + (await store.zCountAbove(key, s)), username, s, stops, links[username]);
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

/** The day's post id, and the post's day (old posts play their own day). */
export async function setPostId(store: Store, day: string, postId: string): Promise<void> {
  await store.set(postKey(day), postId);
  await setPostDay(store, postId, day);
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

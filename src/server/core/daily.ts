import {
  nextDailyIndex,
  replayStop,
  toDailyStop,
  type DailyStop,
  type SubmitResponse,
} from '../../shared/daily';
import type { InputLog } from '../../shared/sim/replay';
import { STAGE1_ROUTE } from '../../shared/sim/route';
import { multipliers, TIERS } from '../../shared/sim/score';
import { addStamp, emptyStampBook, type StampBook } from '../../shared/stamps';

/**
 * Daily run storage. Keys:
 *   daily:{day}:{userId}  hash, field = stop index, value = DailyStop JSON (expires after 3 days)
 *   stamps:{userId}       hash, field = station id, value = { count, best } JSON
 *   lb:{day}              sorted set, member = username, score = run total (finished daily runs)
 * The store is an interface so the logic is tested with an in-memory fake.
 */
export type Store = {
  hGetAll(key: string): Promise<Record<string, string>>;
  hSet(key: string, values: Record<string, string>): Promise<number>;
  del(...keys: string[]): Promise<void>;
  expire(key: string, seconds: number): Promise<void>;
  zAdd(key: string, ...members: { member: string; score: number }[]): Promise<number>;
  zRem(key: string, members: string[]): Promise<number>;
};

const DAILY_TTL_S = 3 * 24 * 3600;
const dailyKey = (day: string, userId: string) => `daily:${day}:${userId}`;
const stampsKey = (userId: string) => `stamps:${userId}`;
const lbKey = (day: string) => `lb:${day}`;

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

function parseDailyStop(v: unknown): DailyStop | null {
  if (typeof v !== 'object' || v === null) return null;
  if (!('tier' in v) || !('offsetCm' in v) || !('lateS' in v) || !('points' in v)) return null;
  const { tier, offsetCm, lateS, points } = v;
  const t = TIERS.find((x) => x === tier);
  if (!t || typeof offsetCm !== 'number' || typeof lateS !== 'number' || typeof points !== 'number') return null;
  return { tier: t, offsetCm, lateS, points };
}

export async function loadDailyStops(store: Store, day: string, userId: string): Promise<(DailyStop | null)[]> {
  const h = await store.hGetAll(dailyKey(day, userId));
  return STAGE1_ROUTE.map((_, i) => {
    return parseDailyStop(parseJson(h[String(i)]));
  });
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

/**
 * Score a finished stop from its input log. It counts only if it is the next uncounted stop of
 * today's daily run; then its result is saved, a GREAT or better adds the station's stamp, and the
 * last stop puts the run total on the day's leaderboard.
 */
export async function submitStop(
  store: Store,
  a: { day: string; userId: string; username: string; index: number; log: InputLog },
): Promise<SubmitResponse | null> {
  const score = replayStop(a.index, a.log);
  const def = STAGE1_ROUTE[a.index];
  if (!score || !def) return null;
  const stops = await loadDailyStops(store, a.day, a.userId);
  let stamps = await loadStamps(store, a.userId);
  if (nextDailyIndex(stops) !== a.index) {
    return { counted: false, score, stamp: null, stamps, leaderboardTotal: null };
  }
  const key = dailyKey(a.day, a.userId);
  await store.hSet(key, { [String(a.index)]: JSON.stringify(toDailyStop(score)) });
  await store.expire(key, DAILY_TTL_S);

  let stamp: SubmitResponse['stamp'] = null;
  const st = addStamp(stamps, def.id, score.tier);
  if (st.earned) {
    stamps = st.book;
    const entry = st.book.stamps[def.id];
    await store.hSet(stampsKey(a.userId), { [def.id]: JSON.stringify(entry) });
    stamp = { stationId: def.id, isNew: st.isNew };
  }

  let leaderboardTotal: number | null = null;
  stops[a.index] = toDailyStop(score);
  if (nextDailyIndex(stops) === null) {
    // Points per stop times the run multiplier (from the tiers before it).
    const mults = multipliers(stops.map((s) => (s ? s.tier : null)));
    leaderboardTotal = stops.reduce((sum, s, i) => sum + (s ? s.points * (mults[i] ?? 1) : 0), 0);
    await store.zAdd(lbKey(a.day), { member: a.username, score: leaderboardTotal });
  }
  return { counted: true, score, stamp, stamps, leaderboardTotal };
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

const userKey = (userId: string) => `user:${userId}`;

/** The how-to-play card: remembered per user so returning players skip it on any device. */
export async function loadIntroSeen(store: Store, userId: string): Promise<boolean> {
  return (await store.hGetAll(userKey(userId))).introSeen === '1';
}

export async function markIntroSeen(store: Store, userId: string): Promise<void> {
  await store.hSet(userKey(userId), { introSeen: '1' });
}

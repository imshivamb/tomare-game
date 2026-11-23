import type { DailyStop, RailStats, RankView, Rival } from '../../shared/daily';
import { runGrade } from '../../shared/progress';
import { addDays, dayNumber, withBonus, type DailyRoute } from '../../shared/route-gen';
import { BONUS_NAME, bonusFor, goalTarget, nextRank, rankFor, COMMUNITY, type Bonus } from '../../shared/rules';
import { validateLog, type InputLog } from '../../shared/sim/replay';
import { TIERS, type StopScore } from '../../shared/sim/score';
import type { StampBook } from '../../shared/stamps';
import { getRoute, type Store } from './daily';

/**
 * Stage 4, the community layer (store only; the Reddit calls live in the routes). Keys:
 *   postday:{postId}          the day a post belongs to (old posts play their own day)
 *   rivals:{day}:{index}      sorted set, member = username, score = points of their counted drive
 *   rivallog:{day}:{index}    hash, username = { points, tier, log } (the server-replayed log)
 *   rail:{day}                hash: drivers, stops, ontime, perfects (the shared railway)
 *   bonus:{day}               the bonus a day runs with, set the day before when the goal is met
 *   driver:{userId}           hash: stops (counted daily stops), runs (completed daily runs), for the driver rank
 *   shared:{day}:{userId}     one scorecard share per user per day
 *   report:{day}              the shift report was posted
 *   sharelinks:{day}          hash, username = URL of their shared scorecard comment
 */
const TTL_S = 3 * 24 * 3600;
const postDayKey = (postId: string) => `postday:${postId}`;
const rivalsKey = (day: string, i: number) => `rivals:${day}:${i}`;
const rivalLogKey = (day: string, i: number) => `rivallog:${day}:${i}`;
const railKey = (day: string) => `rail:${day}`;
const bonusKey = (day: string) => `bonus:${day}`;
const driverKey = (userId: string) => `driver:${userId}`;
const sharedKey = (day: string, userId: string) => `shared:${day}:${userId}`;
const reportKey = (day: string) => `report:${day}`;

function json(s: string | undefined): unknown {
  try {
    return s === undefined ? null : JSON.parse(s);
  } catch {
    return null;
  }
}

/** Claim a once-only slot: written with NX and read back (so it doesn't depend on SET's reply).
 * Each call has its own token, so only the first caller ever reads back its own. */
async function claim(store: Store, key: string, who: string): Promise<boolean> {
  const mine = `claimed:${who}:${Date.now()}:${Math.random()}`;
  await store.set(key, mine, { nx: true });
  return (await store.get(key)) === mine;
}

// ---------------------------------------------------------------- routes with bonuses, post days

export async function bonusOf(store: Store, day: string): Promise<Bonus | null> {
  const v = await store.get(bonusKey(day));
  return v === 'night' || v === 'extra' ? v : null;
}

/** The route a day is played on: its stored route, plus the bonus yesterday's goal unlocked. */
export async function routeFor(store: Store, day: string): Promise<DailyRoute> {
  const route = await getRoute(store, day);
  const bonus = await bonusOf(store, day);
  return bonus ? withBonus(route, bonus) : route;
}

export async function setPostDay(store: Store, postId: string, day: string): Promise<void> {
  await store.set(postDayKey(postId), day);
}

/** The day a post plays (null for posts made before posts were tied to their day). */
export async function getPostDay(store: Store, postId: string): Promise<string | null> {
  const v = await store.get(postDayKey(postId));
  return v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null;
}

// ---------------------------------------------------------------- rivals (ghosts of real players)

export async function recordRival(
  store: Store,
  day: string,
  index: number,
  username: string,
  score: StopScore,
  log: InputLog,
): Promise<void> {
  await store.zAdd(rivalsKey(day, index), { member: username, score: score.points });
  await store.hSet(rivalLogKey(day, index), {
    [username]: JSON.stringify({ points: score.points, tier: score.tier, log }),
  });
  await store.expire(rivalsKey(day, index), TTL_S);
  await store.expire(rivalLogKey(day, index), TTL_S);
}

/** Per stop, today's best counted drives by other players (up to COMMUNITY.rivals). */
export async function loadRivals(store: Store, day: string, stops: number, you: string | null): Promise<Rival[][]> {
  const out: Rival[][] = [];
  for (let i = 0; i < stops; i++) {
    const top = (await store.zTop(rivalsKey(day, i), COMMUNITY.rivals + 1)).filter((m) => m.member !== you);
    const logs = top.length ? await store.hGetAll(rivalLogKey(day, i)) : {};
    const row: Rival[] = [];
    for (const m of top.slice(0, COMMUNITY.rivals)) {
      const v = json(logs[m.member]);
      if (typeof v !== 'object' || v === null || !('log' in v) || !('tier' in v) || !Array.isArray(v.log)) continue;
      const tier = TIERS.find((t) => t === v.tier);
      const log = v.log as InputLog;
      if (!tier || !validateLog(log)) continue;
      row.push({ username: m.member, points: m.score, tier, log });
    }
    out.push(row);
  }
  return out;
}

// ---------------------------------------------------------------- the shared railway

/** The bonus `day` would get if the day before meets its goal (no night run on a night day). */
export async function bonusForDay(store: Store, day: string): Promise<Bonus> {
  return bonusFor(dayNumber(day), (await getRoute(store, day)).lighting === 'night');
}

/** A counted daily stop joins the subreddit's numbers; reaching the goal unlocks tomorrow's bonus.
 * The goal grows with today's drivers (goalTarget); once met, tomorrow's bonus stays. */
export async function recordRailStop(store: Store, day: string, score: StopScore): Promise<void> {
  const k = railKey(day);
  await store.hIncrBy(k, 'stops', 1);
  if (score.tier !== 'MISS' && Math.abs(score.lateS) <= COMMUNITY.onTimeS) await store.hIncrBy(k, 'ontime', 1);
  if (score.tier === 'PERFECT') {
    const perfects = await store.hIncrBy(k, 'perfects', 1);
    const drivers = Number((await store.hGetAll(k)).drivers ?? 0) || 0;
    if (perfects >= goalTarget(drivers)) {
      const tomorrow = addDays(day, 1);
      await store.set(bonusKey(tomorrow), await bonusForDay(store, tomorrow), { nx: true });
    }
  }
  await store.expire(k, 30 * 24 * 3600);
}

export async function recordRailDriver(store: Store, day: string): Promise<void> {
  await store.hIncrBy(railKey(day), 'drivers', 1);
}

export async function railStats(store: Store, day: string): Promise<RailStats> {
  const h = await store.hGetAll(railKey(day));
  const n = (f: string) => Number(h[f] ?? 0) || 0;
  const stops = n('stops');
  const perfects = n('perfects');
  const drivers = n('drivers');
  const tomorrow = addDays(day, 1);
  const unlocked = await bonusOf(store, tomorrow);
  return {
    drivers,
    stops,
    onTimePct: stops ? Math.round((100 * n('ontime')) / stops) : null,
    perfects,
    goal: {
      target: goalTarget(drivers),
      perfects,
      // Met when the target was reached at the time (more drivers later raise it, never undo it).
      met: unlocked !== null || perfects >= goalTarget(drivers),
      bonus: unlocked ?? (await bonusForDay(store, tomorrow)),
    },
    today: (await routeFor(store, day)).bonus ?? null,
  };
}

// ---------------------------------------------------------------- driver rank

export function rankView(runs: number, stops: number, stamps: StampBook): RankView {
  const golds = Object.values(stamps.stamps).filter((e) => e.level === 'gold').length;
  return { rank: rankFor(runs, stops, golds), runs, stops, golds, next: nextRank(runs, stops, golds) };
}

export async function loadRank(store: Store, userId: string, stamps: StampBook): Promise<RankView> {
  const h = await store.hGetAll(driverKey(userId));
  return rankView(Number(h.runs ?? 0) || 0, Number(h.stops ?? 0) || 0, stamps);
}

/** A counted daily stop (and, on the last one, a completed run): toward the next rank.
 * `before` = the stamp book before this stop. */
export async function recordDriverStop(
  store: Store,
  userId: string,
  before: StampBook,
  after: StampBook,
  completedRun: boolean,
): Promise<RankView & { changed: boolean }> {
  const k = driverKey(userId);
  const stops = await store.hIncrBy(k, 'stops', 1);
  const runs = completedRun ? await store.hIncrBy(k, 'runs', 1) : Number((await store.hGetAll(k)).runs ?? 0) || 0;
  const was = rankView(completedRun ? runs - 1 : runs, stops - 1, before);
  const now = rankView(runs, stops, after);
  return { ...now, changed: now.rank !== was.rank };
}

// ---------------------------------------------------------------- sharing and the shift report

export function claimShare(store: Store, day: string, userId: string): Promise<boolean> {
  return claim(store, sharedKey(day, userId), userId);
}

export async function hasShared(store: Store, day: string, userId: string): Promise<boolean> {
  return (await store.get(sharedKey(day, userId))) !== undefined;
}

export async function releaseShare(store: Store, day: string, userId: string): Promise<void> {
  await store.del(sharedKey(day, userId));
}

const shareLinksKey = (day: string) => `sharelinks:${day}`;

/** Remember where a player's shared scorecard is, for the leaderboard to link to. */
export async function recordShareLink(store: Store, day: string, username: string, url: string): Promise<void> {
  if (!/^https:\/\/(www\.)?reddit\.com\//.test(url)) return;
  await store.hSet(shareLinksKey(day), { [username]: url });
  await store.expire(shareLinksKey(day), TTL_S);
}

export async function shareLinks(store: Store, day: string): Promise<Record<string, string>> {
  return store.hGetAll(shareLinksKey(day));
}

export function claimReport(store: Store, day: string): Promise<boolean> {
  return claim(store, reportKey(day), 'report');
}

/** The spoiler-free scorecard of a finished daily run: squares like the copied one (green GREAT
 * or better, yellow GOOD/OK, red MISS), the total and grade; no distances, so nothing to copy. */
export function shareText(route: DailyRoute, stops: readonly (DailyStop | null)[], total: number, who: string | null): string {
  const cells = stops.map((s) =>
    !s ? '⬛' : s.tier === 'PERFECT' || s.tier === 'GREAT' ? '🟩' : s.tier === 'MISS' ? '🟥' : '🟨',
  );
  const head = who ? `u/${who} drove ` : '';
  return `${head}Tomare! #${route.number}\n\n${cells.join('')} ${total.toLocaleString('en-US')} pts · ${runGrade(total, route.stops.length)}`;
}

type LogEntry = { user: string; cm: number; tier: string; level: string | null };

function logEntries(h: Record<string, string>): LogEntry[] {
  const out: LogEntry[] = [];
  for (const raw of Object.values(h)) {
    const v = json(raw);
    if (typeof v !== 'object' || v === null || !('cm' in v) || !('tier' in v)) continue;
    const user = 'username' in v && typeof v.username === 'string' ? v.username : null;
    if (!user || typeof v.cm !== 'number' || typeof v.tier !== 'string') continue;
    const level = 'level' in v && typeof v.level === 'string' ? v.level : null;
    out.push({ user, cm: v.cm, tier: v.tier, level });
  }
  return out;
}

/**
 * The day's shift report, posted once by the app at day end: on-time %, the best driver, most
 * golds, the longest overrun, and the community goal. Null when nobody drove.
 */
export async function shiftReport(
  store: Store,
  day: string,
  route: DailyRoute,
  best: { username: string; total: number } | null,
): Promise<string | null> {
  const rail = await railStats(store, day);
  const entries = logEntries(await store.hGetAll(`stoplog:${day}`));
  if (rail.stops === 0 && entries.length === 0) return null;
  const golds = new Map<string, number>();
  for (const e of entries) if (e.level === 'gold') golds.set(e.user, (golds.get(e.user) ?? 0) + 1);
  const topGold = [...golds.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
  const overruns = entries.filter((e) => e.tier === 'MISS' && e.cm > 0).sort((a, b) => b.cm - a.cm);
  const worst = overruns[0];
  const lines = [
    `**Shift report · ${route.title}**`,
    '',
    `${rail.drivers} ${rail.drivers === 1 ? 'driver' : 'drivers'} · ${rail.stops} stops · on time ${rail.onTimePct ?? 0}% · ${rail.perfects} PERFECT`,
    '',
  ];
  if (best) lines.push(`- Best driver: u/${best.username}, ${best.total.toLocaleString('en-US')} pts (${runGrade(best.total, route.stops.length)})`);
  if (topGold) lines.push(`- Most golds: u/${topGold[0]}, ${topGold[1]} of ${route.stops.length}`);
  if (worst) lines.push(`- Longest overrun: u/${worst.user}, ${(worst.cm / 100).toFixed(1)} m past the mark`);
  lines.push(
    '',
    rail.goal.met
      ? `Community goal met (${rail.perfects}/${rail.goal.target} PERFECT): tomorrow is a ${BONUS_NAME[rail.goal.bonus]}.`
      : `Community goal missed: ${rail.perfects}/${rail.goal.target} PERFECT.`,
  );
  return lines.join('\n');
}

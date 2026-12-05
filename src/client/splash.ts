import { navigateToPost, requestExpandedMode } from '@devvit/web/client';
import type { SplashState } from '../shared/daily';
import { BONUS_NAME } from '../shared/rules';
import { generateRoute, weekday, type DailyRoute } from '../shared/route-gen';
import { applyCssTokens } from '../shared/theme';
import { requestIntro, requestLeaderboard } from './hints';
import { followShift } from './shift';

/** The inline splash: today's LED departure board and a big DEPART. */
applyCssTokens(document.documentElement);

const $ = (id: string) => document.getElementById(id);
const text = (id: string, t: string) => {
  const e = $(id);
  if (e) e.textContent = t;
};

$('start-button')?.addEventListener('click', (e) => requestExpandedMode(e, 'game'));
$('help-button')?.addEventListener('click', (e) => {
  requestIntro();
  requestExpandedMode(e, 'game');
});
$('lb-button')?.addEventListener('click', (e) => {
  requestLeaderboard();
  requestExpandedMode(e, 'game');
});

const DAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

/** "SAT 5 DEC" for a YYYY-MM-DD day (the route's UTC day). */
function fmtDay(day: string): string {
  const [, m, d] = day.split('-').map(Number);
  return `${DAYS[weekday(day)] ?? ''} ${d ?? ''} ${MONTHS[(m ?? 1) - 1] ?? ''}`;
}

function showRoute(r: DailyRoute): void {
  text('day', `#${r.number}`);
  text('date', fmtDay(r.day));
  const first = r.stops[0];
  const last = r.stops[r.stops.length - 1];
  text('route', first && last ? `${first.name.toUpperCase()} → ${last.name.toUpperCase()}` : 'YAMANOTE');
  // Each name in one piece; lines break only at the separators (6 names wrap on a narrow phone).
  const st = $('stations');
  if (st) {
    st.replaceChildren();
    r.stops.forEach((s, i) => {
      const span = document.createElement('span');
      span.textContent = i < r.stops.length - 1 ? `${s.nameJa} ·` : s.nameJa;
      st.append(span, i < r.stops.length - 1 ? ' ' : '');
    });
  }
  // Saturday's rapid is always express, so its name replaces the condition; Sunday adds its name.
  const what =
    r.service === 'Saturday rapid' ? 'SATURDAY RAPID' : r.service === 'Sunday service' ? `SUNDAY · ${r.condition}` : r.condition;
  text('condition', `${what.toUpperCase()} · ${r.stops.length} STOPS`);
}

/** "7h 12m" until the next UTC day. */
function untilNext(ms: number): string {
  const m = Math.max(0, Math.ceil((ms - Date.now()) / 60000));
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`;
}

async function load(): Promise<void> {
  showRoute(generateRoute(new Date().toISOString().slice(0, 10)));
  let s: SplashState | null = null;
  try {
    const r = await fetch('/api/splash');
    if (r.ok) s = (await r.json()) as SplashState;
  } catch {
    s = null;
  }
  if (!s) return; // offline: the locally generated route stays up
  if (s.route) showRoute(s.route);
  text('streak', s.streak.current > 0 ? `${s.streak.current} DAY${s.streak.current === 1 ? '' : 'S'}` : 'START ONE TODAY');
  text('top', s.topScore === null ? 'NO RUNS YET' : String(s.topScore));
  if (s.rank) {
    $('rank-row')?.classList.remove('hidden');
    text('rank', s.rank.rank.toUpperCase());
  }
  if (s.departed) {
    // An old post: its own day, practice only; today's run is on today's post.
    const d = s.departed;
    const b = $('departed');
    b?.classList.remove('hidden');
    b?.addEventListener('click', () => {
      if (d.todayPostId?.startsWith('t3_')) navigateToPost(d.todayPostId as `t3_${string}`);
    });
    text('top-label', 'TOP THAT DAY');
    text('start-button', 'PRACTICE');
    return;
  }
  const r = s.rail;
  $('rail')?.classList.remove('hidden');
  if (s.shift) {
    // Drivers on shift now, live over realtime.
    followShift(s.shift, (n) => {
      $('rail-shift')?.classList.remove('hidden');
      text('rail-shift', `ON SHIFT NOW ${n} ${n === 1 ? 'DRIVER' : 'DRIVERS'}`);
    });
  }
  text('rail-today', `TODAY ${r.drivers} ${r.drivers === 1 ? 'DRIVER' : 'DRIVERS'} · ON TIME ${r.onTimePct ?? '--'}% · ${r.perfects} PERFECT`);
  if (r.today) {
    $('rail-bonus')?.classList.remove('hidden');
    text('rail-bonus', `RUNNING TODAY: ${BONUS_NAME[r.today]}`);
  }
  text(
    'rail-goal',
    r.goal.met
      ? `GOAL MET! TOMORROW: ${BONUS_NAME[r.goal.bonus]}`
      : `GOAL ${r.goal.perfects}/${r.goal.target} PERFECT → TOMORROW: ${BONUS_NAME[r.goal.bonus]}`,
  );
  $('rail-goal')?.classList.toggle('led-amber', r.goal.met);
  if (s.you) {
    // Played today: your rank, and when the next train leaves.
    $('you-row')?.classList.remove('hidden');
    text('you', `#${s.you.rank} · ${s.you.total} · ${s.you.grade}`);
    const next = $('next');
    next?.classList.remove('hidden');
    const tick = () => text('next', `NEXT TRAIN IN ${untilNext(s.nextDayAtMs)}`);
    tick();
    window.setInterval(tick, 30000);
    text('start-button', 'PRACTICE');
  }
}

void load();

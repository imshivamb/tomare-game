import type { DailyState, Leaderboard, ShareResponse, SplashState, SubmitResponse } from '../shared/daily';
import type { InputLog } from '../shared/sim/replay';

/**
 * Talks to the Devvit server for the daily run. Any failure (offline, no server in a local
 * preview) returns null and the game falls back to practice, saying so.
 */
const TIMEOUT_MS = 6000;

async function call<T>(path: string, init?: RequestInit): Promise<T | null> {
  const ctl = new AbortController();
  const t = window.setTimeout(() => ctl.abort(), TIMEOUT_MS);
  try {
    const r = await fetch(path, { ...init, signal: ctl.signal });
    if (!r.ok) return null;
    const v: unknown = await r.json();
    return typeof v === 'object' && v !== null ? (v as T) : null;
  } catch {
    return null;
  } finally {
    window.clearTimeout(t);
  }
}

export function fetchDaily(): Promise<DailyState | null> {
  return call<DailyState>('/api/daily');
}

/** `day` is set on an old post: practice on its own day's route. */
export function submitStop(index: number, log: InputLog, day?: string): Promise<SubmitResponse | null> {
  return call<SubmitResponse>('/api/daily/stop', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(day ? { index, log, day } : { index, log }),
  });
}

/** Post the finished run's scorecard as a reply to today's pinned scorecards comment. */
export function shareToComments(): Promise<ShareResponse | null> {
  return call<ShareResponse>('/api/share', { method: 'POST' });
}

/** Subscribe the player to this subreddit (the run card's JOIN). */
export function joinSubreddit(): Promise<{ joined: boolean } | null> {
  return call<{ joined: boolean }>('/api/join', { method: 'POST' });
}

export function fetchSplash(): Promise<SplashState | null> {
  return call<SplashState>('/api/splash');
}

export function markIntroSeenOnServer(): void {
  void call<{ ok: boolean }>('/api/intro-seen', { method: 'POST' });
}

export function fetchLeaderboard(): Promise<Leaderboard | null> {
  return call<Leaderboard>('/api/leaderboard');
}

import { connectRealtime } from '@devvit/web/client';
import type { ShiftMessage, ShiftState } from '../shared/daily';

/**
 * Drivers on shift now. The game (`beat: true`) tells the server it's open every 20 s while
 * visible and says goodbye when hidden or closed; the splash only listens. Both get live
 * updates over Devvit realtime, with each heartbeat's reply as a fallback. Any failure just
 * leaves the count as it was (or hidden): it's decoration, never in the way of the game.
 */
const HEARTBEAT_MS = 20_000;
const session = Array.from({ length: 16 }, () => Math.floor(Math.random() * 36).toString(36)).join('');

async function post(leave: boolean): Promise<ShiftState | null> {
  try {
    const r = await fetch('/api/shift', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(leave ? { session, leave: true } : { session }),
      keepalive: leave,
    });
    if (!r.ok) return null;
    const v: unknown = await r.json();
    return typeof v === 'object' && v !== null && 'count' in v && 'channel' in v ? (v as ShiftState) : null;
  } catch {
    return null;
  }
}

function listen(channel: string, onCount: (n: number) => void): void {
  try {
    connectRealtime<ShiftMessage>({
      channel,
      onMessage: (m) => {
        if (typeof m?.onShift === 'number') onCount(m.onShift);
      },
    });
  } catch (e) {
    console.warn('on-shift realtime unavailable', e);
  }
}

/** The splash: show the count it was given and follow it live. */
export function followShift(s: ShiftState, onCount: (n: number) => void): void {
  onCount(s.count);
  listen(s.channel, onCount);
}

/** The game: be on shift while open, and follow the count live. */
export function joinShift(onCount: (n: number) => void): void {
  let channel: string | null = null;
  let timer: number | null = null;
  const beat = async () => {
    const s = await post(false);
    if (!s) return;
    onCount(s.count);
    if (channel === null) {
      channel = s.channel;
      listen(channel, onCount);
    }
  };
  const start = () => {
    if (timer !== null) return;
    void beat();
    timer = window.setInterval(() => void beat(), HEARTBEAT_MS);
  };
  const stop = () => {
    if (timer === null) return;
    window.clearInterval(timer);
    timer = null;
    void post(true);
  };
  document.addEventListener('visibilitychange', () => (document.visibilityState === 'visible' ? start() : stop()));
  window.addEventListener('pagehide', stop);
  if (document.visibilityState === 'visible') start();
}

import { emptyProgress, SIM_VERSION, type Progress } from '../shared/progress';
import { emptyStampBook, type StampBook } from '../shared/stamps';
import { validateLog } from '../shared/sim/replay';

/**
 * Personal bests in localStorage for now (Redis later). Every access is guarded: private windows,
 * blocked storage or previews just mean no bests, never a crash.
 */
const KEY = 'tomare.progress.v1';

export function loadProgress(): Progress {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return emptyProgress();
    const p: unknown = JSON.parse(raw);
    if (!isProgress(p) || p.simVersion !== SIM_VERSION) return emptyProgress();
    // Drop any best whose drive log is malformed (it would make a broken ghost).
    for (const h of Object.values(p.stops)) {
      if (h.best && !validateLog(h.best.log)) h.best = null;
    }
    return p;
  } catch {
    return emptyProgress();
  }
}

export function saveProgress(p: Progress): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    // Storage full or blocked: bests just won't persist.
  }
}

function isProgress(x: unknown): x is Progress {
  if (typeof x !== 'object' || x === null) return false;
  if (!('simVersion' in x) || !('stops' in x) || !('run' in x)) return false;
  return typeof x.stops === 'object' && x.stops !== null && typeof x.run === 'object' && x.run !== null;
}

const STAMPS_KEY = 'tomare.stamps.v1';

export function loadStamps(): StampBook {
  try {
    const raw = window.localStorage.getItem(STAMPS_KEY);
    if (!raw) return emptyStampBook();
    const b: unknown = JSON.parse(raw);
    if (typeof b !== 'object' || b === null || !('stamps' in b)) return emptyStampBook();
    const stamps = b.stamps;
    if (typeof stamps !== 'object' || stamps === null) return emptyStampBook();
    const book = emptyStampBook();
    for (const [id, e] of Object.entries(stamps)) {
      if (typeof e === 'object' && e !== null && 'count' in e && 'best' in e && typeof e.count === 'number') {
        const best = e.best;
        if (best === 'PERFECT' || best === 'GREAT') book.stamps[id] = { count: e.count, best };
      }
    }
    return book;
  } catch {
    return emptyStampBook();
  }
}

export function saveStamps(b: StampBook): void {
  try {
    window.localStorage.setItem(STAMPS_KEY, JSON.stringify(b));
  } catch {
    // Not persisted.
  }
}

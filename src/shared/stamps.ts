import type { Tier } from './sim/score';

/**
 * Eki stamps: a GREAT or better at a stop earns its stamp. Pure; the client stores the book
 * (localStorage for now, Redis later). Independent of SIM_VERSION: a physics change never wipes stamps.
 */
export type StampEntry = { count: number; best: Tier };
export type StampBook = { version: 1; stamps: Record<string, StampEntry> };

const RANK: Record<Tier, number> = { PERFECT: 4, GREAT: 3, GOOD: 2, OK: 1, MISS: 0 };

export function emptyStampBook(): StampBook {
  return { version: 1, stamps: {} };
}

export function earnsStamp(tier: Tier): boolean {
  return RANK[tier] >= RANK.GREAT;
}

/** Adds a stamp for `stopId` if the tier earns one. `isNew` = the first time this stamp is earned. */
export function addStamp(
  book: StampBook,
  stopId: string,
  tier: Tier,
): { book: StampBook; earned: boolean; isNew: boolean } {
  if (!earnsStamp(tier)) return { book, earned: false, isNew: false };
  const prev = book.stamps[stopId];
  const entry: StampEntry = prev
    ? { count: prev.count + 1, best: RANK[tier] > RANK[prev.best] ? tier : prev.best }
    : { count: 1, best: tier };
  return { book: { ...book, stamps: { ...book.stamps, [stopId]: entry } }, earned: true, isNew: !prev };
}

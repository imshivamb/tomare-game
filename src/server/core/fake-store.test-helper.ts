import type { Store } from './daily';

/** In-memory stand-in for Devvit Redis (only what the game uses). */
export function fakeStore(): Store & { z: Map<string, Map<string, number>> } {
  const kv = new Map<string, string>();
  const h = new Map<string, Map<string, string>>();
  const z = new Map<string, Map<string, number>>();
  const zs = (k: string) => [...(z.get(k) ?? new Map<string, number>()).entries()];
  return {
    z,
    get: async (k) => kv.get(k),
    set: async (k, v, o) => {
      if (o?.nx && kv.has(k)) return undefined;
      kv.set(k, v);
      return 'OK';
    },
    hGetAll: async (k) => Object.fromEntries(h.get(k) ?? []),
    hSet: async (k, v) => {
      const m = h.get(k) ?? new Map<string, string>();
      for (const [f, s] of Object.entries(v)) m.set(f, s);
      h.set(k, m);
      return Object.keys(v).length;
    },
    hIncrBy: async (k, f, by) => {
      const m = h.get(k) ?? new Map<string, string>();
      const n = Number(m.get(f) ?? 0) + by;
      m.set(f, String(n));
      h.set(k, m);
      return n;
    },
    del: async (...ks) => {
      for (const k of ks) {
        kv.delete(k);
        h.delete(k);
        z.delete(k);
      }
    },
    expire: async () => {},
    zAdd: async (k, ...ms) => {
      const s = z.get(k) ?? new Map<string, number>();
      for (const m of ms) s.set(m.member, m.score);
      z.set(k, s);
      return ms.length;
    },
    zRem: async (k, ms) => {
      for (const m of ms) z.get(k)?.delete(m);
      return ms.length;
    },
    zTop: async (k, n) =>
      zs(k)
        .sort((a, b) => b[1] - a[1])
        .slice(0, n)
        .map(([member, score]) => ({ member, score })),
    zScore: async (k, m) => z.get(k)?.get(m),
    zCountAbove: async (k, s) => zs(k).filter(([, v]) => v > s).length,
    zCard: async (k) => z.get(k)?.size ?? 0,
    zRemBelow: async (k, s) => {
      for (const [m, v] of zs(k)) if (v < s) z.get(k)?.delete(m);
    },
  };
}


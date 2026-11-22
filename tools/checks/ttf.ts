import { readFileSync } from 'node:fs';

/**
 * Just enough of a TrueType reader to lay out text exactly as the browser will: per character, the
 * advance width and the ink's vertical extent (glyph yMin/yMax), from cmap, hmtx, loca and glyf.
 */
export type Glyph = { advance: number; yMin: number; yMax: number };
export type Font = { unitsPerEm: number; glyph(ch: string): Glyph | null };

export function loadTtf(path: string): Font {
  const buf = readFileSync(path);
  const v = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const tables = new Map<string, number>();
  const numTables = v.getUint16(4);
  for (let i = 0; i < numTables; i++) {
    const r = 12 + 16 * i;
    tables.set(buf.toString('latin1', r, r + 4), v.getUint32(r + 8));
  }
  const t = (tag: string) => {
    const o = tables.get(tag);
    if (o === undefined) throw new Error(`no ${tag} table`);
    return o;
  };
  const head = t('head');
  const unitsPerEm = v.getUint16(head + 18);
  const longLoca = v.getInt16(head + 50) === 1;
  const numHMetrics = v.getUint16(t('hhea') + 34);
  const hmtx = t('hmtx');
  const loca = t('loca');
  const glyf = t('glyf');

  // cmap: format 12 (full Unicode) if present, else format 4.
  const cmap = t('cmap');
  const map = new Map<number, number>();
  const nSub = v.getUint16(cmap + 2);
  const subs: number[] = [];
  for (let i = 0; i < nSub; i++) subs.push(cmap + v.getUint32(cmap + 4 + 8 * i + 4));
  const f12 = subs.find((o) => v.getUint16(o) === 12);
  const f4 = subs.find((o) => v.getUint16(o) === 4);
  if (f12 !== undefined) {
    const n = v.getUint32(f12 + 12);
    for (let i = 0; i < n; i++) {
      const g = f12 + 16 + 12 * i;
      const start = v.getUint32(g);
      const end = v.getUint32(g + 4);
      const gid = v.getUint32(g + 8);
      for (let c = start; c <= end; c++) map.set(c, gid + c - start);
    }
  } else if (f4 !== undefined) {
    const segX2 = v.getUint16(f4 + 6);
    const ends = f4 + 14;
    const starts = ends + segX2 + 2;
    const deltas = starts + segX2;
    const ranges = deltas + segX2;
    for (let s = 0; s < segX2 / 2; s++) {
      const end = v.getUint16(ends + 2 * s);
      const start = v.getUint16(starts + 2 * s);
      const delta = v.getInt16(deltas + 2 * s);
      const ro = v.getUint16(ranges + 2 * s);
      for (let c = start; c <= end && c !== 0xffff; c++) {
        let gid: number;
        if (ro === 0) gid = (c + delta) & 0xffff;
        else {
          const gi = v.getUint16(ranges + 2 * s + ro + 2 * (c - start));
          gid = gi === 0 ? 0 : (gi + delta) & 0xffff;
        }
        if (gid) map.set(c, gid);
      }
    }
  } else throw new Error('no usable cmap');

  const glyphAt = (gid: number) => (longLoca ? v.getUint32(loca + 4 * gid) : 2 * v.getUint16(loca + 2 * gid));
  return {
    unitsPerEm,
    glyph(ch) {
      const cp = ch.codePointAt(0);
      const gid = cp === undefined ? undefined : map.get(cp);
      if (gid === undefined) return null;
      const advance = v.getUint16(hmtx + 4 * Math.min(gid, numHMetrics - 1));
      const off = glyphAt(gid);
      const empty = glyphAt(gid + 1) === off; // a space has no outline
      return {
        advance,
        yMin: empty ? 0 : v.getInt16(glyf + off + 4),
        yMax: empty ? 0 : v.getInt16(glyf + off + 8),
      };
    },
  };
}

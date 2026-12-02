import { describe, expect, it } from 'vitest';
import { STAGE1_ROUTE } from './sim/route';
import { boardNeighbours, station, YAMANOTE } from './stations';

describe('Yamanote station data', () => {
  it('has all 30 stations in loop order JY01..JY30', () => {
    expect(YAMANOTE).toHaveLength(30);
    YAMANOTE.forEach((s, i) => expect(s.code).toBe(`JY${String(i + 1).padStart(2, '0')}`));
    expect(YAMANOTE[0]?.id).toBe('tokyo');
    expect(YAMANOTE[29]?.id).toBe('yurakucho');
  });

  it('ids are unique and prev/next close the loop', () => {
    expect(new Set(YAMANOTE.map((s) => s.id)).size).toBe(30);
    for (const s of YAMANOTE) {
      expect(station(s.next)?.prev).toBe(s.id);
      expect(station(s.prev)?.next).toBe(s.id);
    }
    expect(station('yurakucho')?.next).toBe('tokyo');
    expect(station('tokyo')?.prev).toBe('yurakucho');
  });

  it('every station has names, a landmark, a stamp and a 7-person crowd', () => {
    for (const s of YAMANOTE) {
      expect(s.name && s.kana && s.kanji && s.landmark.real && s.stamp).toBeTruthy();
      expect(s.crowd).toHaveLength(7);
    }
  });

  it('the Stage 1 run uses stations from the list with the same names', () => {
    for (const d of STAGE1_ROUTE) {
      const s = station(d.id);
      expect(s?.name).toBe(d.name);
      expect(s?.kanji).toBe(d.nameJa);
    }
  });
});

describe('name board neighbours', () => {
  const ids = (b: ReturnType<typeof boardNeighbours>) => (b ? [b.back.id, b.ahead.id] : null);
  const route = ['shibuya', 'harajuku', 'yoyogi', 'shinjuku'];

  it('behind on the left, ahead on the right, in the direction the route runs', () => {
    expect(ids(boardNeighbours(route, 0))).toEqual(['ebisu', 'harajuku']);
    expect(ids(boardNeighbours(route, 2))).toEqual(['harajuku', 'shinjuku']);
    expect(ids(boardNeighbours(route, 3))).toEqual(['yoyogi', 'shinokubo']);
    const back = [...route].reverse();
    expect(ids(boardNeighbours(back, 0))).toEqual(['shinokubo', 'yoyogi']);
    expect(ids(boardNeighbours(back, 3))).toEqual(['harajuku', 'ebisu']);
  });

  it('wraps round the loop and survives odd input', () => {
    expect(ids(boardNeighbours(['yurakucho', 'tokyo', 'kanda'], 1))).toEqual(['yurakucho', 'kanda']);
    expect(ids(boardNeighbours(['tokyo'], 0))).toEqual(['yurakucho', 'kanda']);
    expect(boardNeighbours(['nowhere'], 0)).toBeNull();
  });
});

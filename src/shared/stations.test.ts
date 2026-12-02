import { describe, expect, it } from 'vitest';
import { STAGE1_ROUTE } from './sim/route';
import { station, YAMANOTE } from './stations';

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

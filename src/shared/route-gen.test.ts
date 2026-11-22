import { describe, expect, it } from 'vitest';
import { addDays, dayNumber, dayOrdinal, dayFromOrdinal, generateRoute, ROUTE_LENGTH } from './route-gen';
import { idealDrive } from './sim/ideal';
import { resolveStop } from './sim/route';
import { runLog } from './sim/replay';
import { scoreStop } from './sim/score';
import { station, YAMANOTE } from './stations';

describe('calendar maths', () => {
  it('round-trips days and counts from the epoch', () => {
    for (const d of ['1970-01-01', '2024-02-29', '2026-11-22', '2027-01-01', '2100-03-01']) {
      expect(dayFromOrdinal(dayOrdinal(d))).toBe(d);
    }
    expect(dayOrdinal('1970-01-02')).toBe(1);
    expect(dayNumber('2026-11-09')).toBe(1);
    expect(dayNumber('2026-11-22')).toBe(14);
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2028-03-01', -1)).toBe('2028-02-29');
  });
});

describe('daily route generation', () => {
  it('is deterministic per day and salt, and differs between days', () => {
    expect(generateRoute('2026-11-22')).toEqual(generateRoute('2026-11-22'));
    expect(generateRoute('2026-11-22', 1)).not.toEqual(generateRoute('2026-11-22'));
    const ids = new Set(Array.from({ length: 10 }, (_, i) => generateRoute(addDays('2026-11-22', i)).stops[0]?.id));
    expect(ids.size).toBeGreaterThan(5);
  });

  it('is 5 consecutive stations in loop order, wrapping round the loop', () => {
    for (let i = 0; i < 60; i++) {
      const r = generateRoute(addDays('2026-11-22', i));
      expect(r.stops).toHaveLength(ROUTE_LENGTH);
      r.stops.forEach((s, k) => {
        const prev = r.stops[k - 1];
        if (prev) expect(station(prev.id)?.next).toBe(s.id);
        expect(station(s.id)?.kanji).toBe(s.nameJa);
      });
    }
  });

  it('titles the day: number, first → last, condition', () => {
    const r = generateRoute('2026-11-22');
    expect(r.title).toBe(`Tomare! #14 · ${r.stops[0]?.name} → ${r.stops[4]?.name} · ${r.condition}`);
    expect(['Clear', 'Rain', 'Rush hour', 'Express']).toContain(r.condition);
    expect(r.condition === 'Rain').toBe(r.stops.some((s) => s.modifier === 'wet'));
  });

  it('mixes every modifier over a few weeks', () => {
    const all = Array.from({ length: 60 }, (_, i) => generateRoute(addDays('2026-11-22', i)).stops).flat();
    expect(all.some((s) => s.modifier === 'wet')).toBe(true);
    expect(all.some((s) => s.modifier === 'rush')).toBe(true);
    expect(all.some((s) => s.gradientPermil < 0)).toBe(true);
    expect(all.some((s) => s.entrySpeedKmh >= 52)).toBe(true);
    expect(new Set(all.map((s) => s.id)).size).toBe(YAMANOTE.length);
  });

  it('every generated stop is drivable: the ideal drive stops on time within 15 cm', () => {
    // The ideal drive sets the timetable and the pace ghost. It lands PERFECT on almost every
    // stop (199 of 200 over 40 days; one wet uphill stop lands 12 cm off).
    for (let i = 0; i < 12; i++) {
      for (const def of generateRoute(addDays('2026-11-22', i)).stops) {
        const stop = resolveStop(def);
        const s = scoreStop(runLog(stop.conditions, stop, idealDrive(stop.conditions, stop.markM).log), stop);
        const what = `${def.id} ${def.modifier} ${def.gradientPermil}‰ ${def.entrySpeedKmh} km/h`;
        expect(['PERFECT', 'GREAT'], what).toContain(s.tier);
        expect(Math.abs(s.offsetCm), what).toBeLessThanOrEqual(15);
        expect(s.lateS, what).toBe(0);
        expect(stop.markM).toBeLessThan(400);
      }
    }
  }, 60000);
});

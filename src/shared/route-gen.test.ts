import { describe, expect, it } from 'vitest';
import {
  addDays,
  dayNumber,
  dayOrdinal,
  dayFromOrdinal,
  generateRoute,
  ROUTE_LENGTH,
  stretch,
  SUNDAY_LENGTH,
  weekday,
} from './route-gen';
import { ICONIC, ROUTE_OVERRIDES } from './route-overrides';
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

  it('follows the day of the week: 5 stations in loop order, Saturday every other one, Sunday 6', () => {
    for (let i = 0; i < 60; i++) {
      const r = generateRoute(addDays('2026-11-22', i));
      if (r.featured) continue;
      const wd = weekday(r.day);
      expect(r.service).toBe(wd === 6 ? 'Saturday rapid' : wd === 0 ? 'Sunday service' : 'Weekday');
      expect(r.stops).toHaveLength(wd === 0 ? SUNDAY_LENGTH : ROUTE_LENGTH);
      r.stops.forEach((s, k) => {
        const prev = station(r.stops[k - 1]?.id ?? '');
        if (prev) expect(wd === 6 ? station(prev.next)?.next : prev.next).toBe(s.id);
        expect(station(s.id)?.kanji).toBe(s.nameJa);
      });
      if (wd === 6) expect(r.condition).toBe('Express');
      if (wd === 0) expect(r.stops.every((s) => s.modifier !== 'rush' && s.entrySpeedKmh < 52)).toBe(true);
    }
    expect(weekday('2026-12-19')).toBe(6);
    expect(weekday('2026-12-20')).toBe(0);
  });

  it('titles the day: number, first → last, condition', () => {
    const r = generateRoute('2026-11-22');
    // 2026-11-22 is a Sunday.
    expect(r.title).toBe(`Tomare! #14 · ${r.stops[0]?.name} → ${r.stops[5]?.name} · Sunday · ${r.condition}`);
    const sat = generateRoute('2026-11-21');
    expect(sat.title).toBe(`Tomare! #13 · ${sat.stops[0]?.name} → ${sat.stops[4]?.name} · Saturday rapid`);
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

const ids = (day: string) => generateRoute(day).stops.map((s) => s.id);
const days = (from: string, n: number) => Array.from({ length: n }, (_, i) => addDays(from, i));

describe('hand-picked routes for key days', () => {
  it('a stretch runs along the loop the short way, or through `via`', () => {
    expect(stretch('shibuya', 'shinjuku').map((s) => s.id)).toEqual(['shibuya', 'harajuku', 'yoyogi', 'shinjuku']);
    expect(stretch('tokyo', 'ueno', 'akihabara').map((s) => s.id)).toEqual([
      'tokyo',
      'kanda',
      'akihabara',
      'okachimachi',
      'ueno',
    ]);
    expect(stretch('shinagawa', 'tokyo', 'hamamatsucho')).toHaveLength(7);
    // consecutive stations either way round
    for (const o of Object.values(ROUTE_OVERRIDES)) {
      const st = stretch(o.from, o.to, o.via);
      st.slice(1).forEach((s, k) => expect([st[k]?.next, st[k]?.prev]).toContain(s.id));
    }
  });

  it('Dec 1–8 rotate the four famous stretches', () => {
    const want = [
      ['shibuya', 'shinjuku'],
      ['tokyo', 'ueno'],
      ['harajuku', 'ikebukuro'],
      ['shinagawa', 'shibuya'],
    ];
    days('2026-12-01', 8).forEach((d, i) => {
      const r = generateRoute(d);
      const [from, to] = want[i % 4] ?? [];
      expect([r.stops[0]?.id, r.stops[r.stops.length - 1]?.id], d).toEqual([from, to]);
      expect(r.featured).toBe(true);
    });
    expect(ids('2026-12-02')).toContain('akihabara');
    expect(generateRoute('2026-12-01').title).toBe('Tomare! #23 · Shibuya → Shinjuku · Clear');
  });

  it('Dec 9–16: famous stretches with at least 2 iconic stations, one rain, one night, one rush hour', () => {
    const week = days('2026-12-09', 8).map((d) => generateRoute(d));
    for (const r of week) {
      expect(r.featured, r.day).toBe(true);
      expect(r.stops.filter((s) => ICONIC.has(s.id)).length, r.title).toBeGreaterThanOrEqual(2);
    }
    const cond = week.map((r) => r.condition);
    expect(cond.filter((c) => c === 'Rain')).toHaveLength(1);
    expect(cond.filter((c) => c === 'Night')).toHaveLength(1);
    expect(cond.filter((c) => c === 'Rush hour')).toHaveLength(1);
    expect(new Set(cond).size).toBeGreaterThanOrEqual(4);
    const rain = week.find((r) => r.condition === 'Rain');
    expect(rain?.stops.every((s) => s.modifier === 'wet')).toBe(true);
    const rush = week.find((r) => r.condition === 'Rush hour');
    expect(rush?.stops.every((s) => s.modifier === 'rush')).toBe(true);
    expect(week.find((r) => r.condition === 'Night')?.lighting).toBe('night');
    expect(week.filter((r) => r.lighting === 'night')).toHaveLength(1);
  });

  it('overrides win; the days around them stay generated; regenerating keeps the stretch', () => {
    expect(generateRoute('2026-11-30').featured).toBeUndefined();
    expect(generateRoute('2026-11-30').stops).toHaveLength(ROUTE_LENGTH);
    expect(generateRoute('2026-12-17').featured).toBeUndefined();
    const a = generateRoute('2026-12-03');
    const b = generateRoute('2026-12-03', 1);
    expect(b.stops.map((s) => s.id)).toEqual(a.stops.map((s) => s.id));
    expect(b.condition).toBe(a.condition);
  });

  it('every key-day stop is drivable: the ideal drive stops on time within 15 cm', () => {
    for (const d of Object.keys(ROUTE_OVERRIDES)) {
      for (const def of generateRoute(d).stops) {
        const stop = resolveStop(def);
        const s = scoreStop(runLog(stop.conditions, stop, idealDrive(stop.conditions, stop.markM).log), stop);
        const what = `${d} ${def.id} ${def.modifier} ${def.gradientPermil}‰ ${def.entrySpeedKmh} km/h`;
        expect(['PERFECT', 'GREAT'], what).toContain(s.tier);
        expect(Math.abs(s.offsetCm), what).toBeLessThanOrEqual(15);
        expect(s.lateS, what).toBe(0);
      }
    }
  }, 120000);
});

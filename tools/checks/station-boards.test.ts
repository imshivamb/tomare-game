import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BOARD, layoutBoard, type BoardLayout } from '../../src/client/station-board';
import { YAMANOTE } from '../../src/shared/stations';
import { loadTtf } from './ttf';

/**
 * Lays out the in-scene name board of every station with DotGothic16's real metrics (the font the
 * game subsets and ships) and fails if any text spills out of the board, sideways or vertically.
 */
const font = loadTtf(join(import.meta.dirname, '..', 'fonts', 'DotGothic16-Regular.ttf'));
const px = (units: number) => (units * BOARD.fontPx) / font.unitsPerEm;
const glyph = (ch: string) => {
  const g = font.glyph(ch);
  if (!g) throw new Error(`DotGothic16 has no glyph for ${JSON.stringify(ch)}`);
  return g;
};
const measure = (s: string) => [...s].reduce((w, ch) => w + px(glyph(ch).advance), 0);

/** Every way a board's text can overflow, as readable strings. */
function overflows(b: BoardLayout): string[] {
  const out: string[] = [];
  const a = b.textArea;
  let prevBottom = -Infinity;
  for (const l of b.lines) {
    if (l.x < a.x) out.push(`"${l.text}" starts at x ${l.x}, left edge ${a.x}`);
    if (l.x + l.w > a.x + a.w) out.push(`"${l.text}" ends at x ${l.x + l.w}, right edge ${a.x + a.w}`);
    // Ink of every glyph, in board pixels (y grows down).
    let top = Infinity;
    let bottom = -Infinity;
    for (const ch of l.text) {
      const g = glyph(ch);
      if (g.yMax === g.yMin) continue;
      top = Math.min(top, l.y + BOARD.baseline - px(g.yMax));
      bottom = Math.max(bottom, l.y + BOARD.baseline - px(g.yMin));
    }
    // The canvas line box is 16 px tall: ink outside it is cut off.
    if (top < l.y - 0.01) out.push(`"${l.text}" ink starts ${(l.y - top).toFixed(2)} px above its line`);
    if (bottom > l.y + BOARD.line + 0.01) out.push(`"${l.text}" ink ends ${(bottom - l.y - BOARD.line).toFixed(2)} px below its line`);
    if (top < b.paper.y) out.push(`"${l.text}" rises above the paper`);
    if (bottom > b.stripeY) out.push(`"${l.text}" runs into the band at y ${b.stripeY}`);
    if (top < prevBottom) out.push(`"${l.text}" overlaps the line above`);
    prevBottom = bottom;
  }
  if (b.w > BOARD.maxW) out.push(`board ${b.w} px wide, max ${BOARD.maxW}`);
  return out;
}

describe('station name boards', () => {
  it('all 30 boards: no text overflows horizontally or vertically', () => {
    const bad: Record<string, string[]> = {};
    for (const s of YAMANOTE) {
      const o = overflows(layoutBoard(s.kanji, s.name, measure));
      if (o.length) bad[s.name] = o;
    }
    expect(bad).toEqual({});
  });

  it('every board clears the train roof and keeps its two lines', () => {
    for (const s of YAMANOTE) {
      const b = layoutBoard(s.kanji, s.name, measure);
      expect(b.lines.map((l) => l.text)).toEqual([s.kanji, s.name]);
      expect(BOARD.bottomY).toBeLessThan(170);
      expect(BOARD.bottomY - b.h).toBeGreaterThanOrEqual(111); // not above the canopy
    }
  });

  it('the longest names widen the board instead of spilling', () => {
    const b = layoutBoard('高輪ゲートウェイ', 'Takanawa Gateway', measure);
    expect(b.w).toBe(138);
    expect(overflows(b)).toEqual([]);
  });

  it('a name too long even for the widest board splits onto two balanced lines', () => {
    const b = layoutBoard('高輪ゲートウェイ高輪', 'Takanawa Gateway Terminal', measure);
    expect(b.lines.map((l) => l.text)).toEqual(['高輪', 'ゲートウェイ高輪', 'Takanawa', 'Gateway Terminal']);
    expect(overflows(b)).toEqual([]);
  });
});

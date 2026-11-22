/**
 * The hanging station name board in the scene: kanji over the English name, DotGothic16 at 16 px
 * (the smallest allowed size, so long names never shrink). Pure layout, shared by the scene (which
 * measures with the canvas) and tools/checks/station-boards.test.ts (which measures with the font file).
 *
 * Fitting: the board widens to fit its longest line, up to maxW; a line still too wide splits onto
 * two lines at a space, a hyphen, or where kanji meet kana ("Takanawa / Gateway"), and the board
 * grows taller (upwards, from a fixed bottom edge above the train roof).
 */
export const BOARD = {
  fontPx: 16,
  /** Baseline inside a 16 px line. DotGothic16's ink runs from 13.6 px above the baseline to 1.44 px
   * below it, so at 13.6 every glyph sits on whole pixel rows 0–14 and nothing is cut off. */
  baseline: 13.6,
  line: 16,
  lineGap: 1,
  padX: 4,
  padTop: 2,
  padBottom: 1,
  /** Hanger rows above the frame. */
  hooks: 2,
  frame: 1,
  /** The line-colour band near the bottom, with one paper row under it. */
  stripe: 3,
  minW: 84,
  maxW: 144,
  /** Scene y of the board's bottom edge: clear of the train roof (y 170). */
  bottomY: 169,
} as const;

export type Box = { x: number; y: number; w: number; h: number };
export type BoardLine = { text: string; x: number; y: number; w: number };
export type BoardLayout = {
  w: number;
  h: number;
  /** Inside the frame. */
  paper: Box;
  /** Where text may go: inside the padding, above the band. */
  textArea: Box;
  stripeY: number;
  /** Each line: left x, top y (16 px line box), measured width. */
  lines: BoardLine[];
};

const isKana = (c: string) => /[぀-ヿ]/.test(c);
const isIdeo = (c: string) => /[一-鿿]/.test(c);

/** Ways to split a name onto two lines, best first by the widest half. */
export function splitName(s: string, measure: (s: string) => number): [string, string] | null {
  const cands: [string, string][] = [];
  for (let i = 1; i < s.length; i++) {
    const a = s[i - 1] ?? '';
    const b = s[i] ?? '';
    if (b === ' ') cands.push([s.slice(0, i), s.slice(i + 1)]);
    else if (a === '-') cands.push([s.slice(0, i), s.slice(i)]);
    else if ((isIdeo(a) && isKana(b)) || (isKana(a) && isIdeo(b))) cands.push([s.slice(0, i), s.slice(i)]);
  }
  const widest = (c: [string, string]) => Math.max(measure(c[0]), measure(c[1]));
  cands.sort((p, q) => widest(p) - widest(q));
  return cands[0] ?? null;
}

export function layoutBoard(nameJa: string, name: string, measure: (s: string) => number): BoardLayout {
  const B = BOARD;
  const maxText = B.maxW - 2 * (B.frame + B.padX);
  const texts: string[] = [];
  for (const s of [nameJa, name]) {
    const split = measure(s) > maxText ? splitName(s, measure) : null;
    texts.push(...(split ?? [s]));
  }
  const widths = texts.map(measure);
  const textW = Math.max(...widths);
  const raw = Math.max(B.minW, Math.min(B.maxW, textW + 2 * (B.frame + B.padX)));
  const w = raw + (raw % 2);
  const n = texts.length;
  const textH = n * B.line + (n - 1) * B.lineGap;
  const h = B.hooks + B.frame + B.padTop + textH + B.padBottom + B.stripe + 1 + B.frame;
  const paper = { x: B.frame, y: B.hooks + B.frame, w: w - 2 * B.frame, h: h - B.hooks - 2 * B.frame };
  const stripeY = h - B.frame - 1 - B.stripe;
  const textArea = { x: B.frame + B.padX, y: paper.y + B.padTop, w: w - 2 * (B.frame + B.padX), h: textH };
  const lines = texts.map((text, i) => {
    const lw = widths[i] ?? 0;
    return { text, w: lw, x: Math.floor((w - lw) / 2), y: textArea.y + i * (B.line + B.lineGap) };
  });
  return { w, h, paper, textArea, stripeY, lines };
}

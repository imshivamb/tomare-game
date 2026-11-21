import { NOTCH_LABELS, clampNotch, type Notch } from '../shared/sim/notches';
import type { RunTotal, StopScore, Tier } from '../shared/sim/score';
import type { Modifier, Stop } from '../shared/sim/stop';

/**
 * Stage 1 HTML overlay: plain brake lever, readouts, station board, payoff text, result cards.
 * Pixel-UI styling comes in the art-direction stage; this is deliberately plain.
 */

type Handlers = {
  onNotch: (n: Notch) => void;
  onNext: () => void;
  onRetryStop: () => void;
  onRunAgain: () => void;
  onMuteToggle: () => boolean;
  /** First touch anywhere (unlock audio). */
  onFirstInput: () => void;
};

export type DriveReadouts = {
  speedKmh: number;
  /** Shown only while the brake guide is up (null hides it). */
  toMarkM: number | null;
  /** The brake guide's verdict, fading out with the guide zone. */
  guide: string | null;
  guideAlpha: number;
  /** Seconds to the timetabled arrival; negative = late. */
  dueInS: number;
  slipping: boolean;
};

export type RunInfo = { stopIndex: number; stopCount: number; mult: number; total: number };

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  cls: string,
  parent?: HTMLElement,
  text?: string,
): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.className = cls;
  if (text !== undefined) e.textContent = text;
  if (parent) parent.appendChild(e);
  return e;
}

/** "+2.3 s" / "−1.1 s" (true minus sign). */
export function fmtS(s: number): string {
  if (s === 0) return '0.0 s';
  return `${s > 0 ? '+' : '−'}${Math.abs(s).toFixed(1)} s`;
}

/** "+4 cm" / "−1.25 m". */
export function fmtCm(cm: number): string {
  const sign = cm > 0 ? '+' : cm < 0 ? '−' : '';
  const a = Math.abs(cm);
  return a >= 100 ? `${sign}${(a / 100).toFixed(2)} m` : `${sign}${a} cm`;
}

export function nearMissText(sc: StopScore): string | null {
  const nm = sc.nearMiss;
  if (!nm) return null;
  return nm.unit === 'cm' ? `${nm.by} cm off ${nm.tier}` : `${nm.by.toFixed(1)} s off ${nm.tier}`;
}

export class Hud {
  private readonly root: HTMLElement;
  private readonly notchEls: HTMLElement[] = [];
  private readonly speed: HTMLElement;
  private readonly dist: HTMLElement;
  private readonly notchLabel: HTMLElement;
  private readonly clock: HTMLElement;
  private readonly slip: HTMLElement;
  private readonly guideLine: HTMLElement;
  private readonly runLine: HTMLElement;
  private readonly mult: HTMLElement;
  private readonly board: HTMLElement;
  private readonly flashEl: HTMLElement;
  private readonly tierEl: HTMLElement;
  private readonly offset: HTMLElement;
  private readonly banner: HTMLElement;
  private readonly result: HTMLElement;
  private readonly lever: HTMLElement;
  private dragging: number | null = null;
  private unlocked = false;

  constructor(
    parent: HTMLElement,
    private readonly h: Handlers,
  ) {
    this.root = el('div', 'hud', parent);

    const read = el('div', 'readouts', this.root);
    this.runLine = el('div', 'readout run-line', read, '');
    const sp = el('div', 'readout readout-speed', read);
    this.speed = el('span', 'big', sp, '0');
    el('span', 'unit', sp, ' km/h');
    this.notchLabel = el('div', 'readout', read, 'N');
    this.clock = el('div', 'readout clock', read, '');
    this.dist = el('div', 'readout', read, '');
    this.guideLine = el('div', 'readout guide-line', read, '');
    this.slip = el('div', 'readout slip hidden', read, 'WHEEL SLIP');

    this.mult = el('div', 'mult', this.root, '×1');

    const mute = el('button', 'mute', this.root, 'Sound: on');
    mute.addEventListener('click', () => {
      const m = this.h.onMuteToggle();
      mute.textContent = m ? 'Sound: off' : 'Sound: on';
    });

    // Lever: N at the top, EB at the bottom, on the right edge for the thumb.
    this.lever = el('div', 'lever', this.root);
    NOTCH_LABELS.forEach((label, i) => {
      this.notchEls.push(el('div', i === 8 ? 'notch notch-eb' : 'notch', this.lever, label));
    });
    this.lever.addEventListener('pointerdown', (e) => {
      this.firstInput();
      this.dragging = e.pointerId;
      this.lever.setPointerCapture(e.pointerId);
      this.pick(e.clientY);
      e.preventDefault();
    });
    this.lever.addEventListener('pointermove', (e) => {
      if (this.dragging === e.pointerId) this.pick(e.clientY);
    });
    const end = (e: PointerEvent) => {
      if (this.dragging === e.pointerId) this.dragging = null;
    };
    this.lever.addEventListener('pointerup', end);
    this.lever.addEventListener('pointercancel', end);

    this.board = el('div', 'board hidden', this.root);
    this.flashEl = el('div', 'flash', this.root);
    this.tierEl = el('div', 'tier hidden', this.root);
    this.offset = el('div', 'offset hidden', this.root);
    this.banner = el('div', 'banner hidden', this.root);
    this.result = el('div', 'result hidden', this.root);

    parent.addEventListener('pointerdown', () => this.firstInput(), { capture: true });
    window.addEventListener('keydown', () => this.firstInput(), { capture: true });
  }

  private firstInput(): void {
    if (this.unlocked) return;
    this.unlocked = true;
    this.h.onFirstInput();
  }

  private pick(clientY: number): void {
    const r = this.lever.getBoundingClientRect();
    this.h.onNotch(clampNotch(Math.floor(((clientY - r.top) / r.height) * NOTCH_LABELS.length)));
  }

  get resultOpen(): boolean {
    return !this.result.classList.contains('hidden');
  }

  setNotch(n: Notch): void {
    this.notchEls.forEach((e, i) => e.classList.toggle('active', i === n));
    this.notchLabel.textContent = NOTCH_LABELS[n];
    // One frame of shake on the lever only.
    this.lever.classList.remove('kick');
    void this.lever.offsetWidth;
    this.lever.classList.add('kick');
  }

  setDrive(r: DriveReadouts): void {
    this.speed.textContent =
      r.speedKmh < 1 && r.speedKmh > 0 ? '<1' : String(Math.round(r.speedKmh));
    this.dist.textContent = r.toMarkM === null ? '' : `Mark in ${Math.round(r.toMarkM)} m`;
    this.guideLine.textContent = r.guide ?? '';
    this.guideLine.style.opacity = String(r.guideAlpha);
    const d = r.dueInS;
    this.clock.textContent = d >= 0 ? `Arrive in ${d.toFixed(1)} s` : `Late ${fmtS(-d)}`;
    this.clock.classList.toggle('warn', d < 5);
    this.slip.classList.toggle('hidden', !r.slipping);
  }

  setRun(info: RunInfo): void {
    this.runLine.textContent = `Stop ${info.stopIndex + 1}/${info.stopCount} · ${info.total} pts`;
    this.mult.textContent = `×${info.mult}`;
    this.mult.classList.toggle('mult-hot', info.mult > 1);
  }

  bumpMult(broken: boolean): void {
    this.mult.classList.remove('mult-bump', 'mult-break');
    void this.mult.offsetWidth;
    this.mult.classList.add(broken ? 'mult-break' : 'mult-bump');
  }

  showBoard(stop: Stop, mod: Modifier, index: number, count: number, atStake: number): void {
    const b = this.board;
    b.replaceChildren();
    el('div', 'board-count', b, `STOP ${index + 1} / ${count}`);
    el('div', 'board-ja', b, stop.nameJa);
    el('div', 'board-en', b, stop.name);
    const m = el('div', 'board-mod', b);
    el('span', `mod-icon mod-${mod.id}`, m, mod.icon);
    el('span', 'mod-label', m, mod.label);
    if (stop.conditions.gradientPermil !== 0) {
      const g = stop.conditions.gradientPermil;
      el('div', 'board-grade', b, g < 0 ? `Downhill ${-g}‰` : `Uphill ${g}‰`);
    }
    if (atStake > 1) el('div', 'board-stake', b, `×${atStake} AT STAKE`);
    b.classList.remove('hidden');
  }

  hideBoard(): void {
    this.board.classList.add('hidden');
  }

  flash(): void {
    this.flashEl.classList.remove('flash-on');
    void this.flashEl.offsetWidth;
    this.flashEl.classList.add('flash-on');
  }

  showOffset(text: string): void {
    this.offset.textContent = text;
    this.offset.classList.remove('hidden');
  }

  showTier(tier: Tier, near: string | null): void {
    this.tierEl.replaceChildren();
    el('div', `tier-word tier-${tier.toLowerCase()}`, this.tierEl, tier);
    if (near) el('div', 'tier-near', this.tierEl, near);
    this.tierEl.classList.remove('hidden');
  }

  showBanner(title: string, sub: string): void {
    this.banner.replaceChildren();
    el('div', 'banner-title', this.banner, title);
    el('div', 'banner-sub', this.banner, sub);
    this.banner.classList.remove('hidden');
  }

  showStopResult(args: {
    stop: Stop;
    score: StopScore;
    mult: number;
    guide: string | null;
    isLast: boolean;
    run: RunTotal;
  }): void {
    const { stop, score: sc, mult, guide, isLast, run } = args;
    const b = this.result;
    b.replaceChildren();
    el('div', 'result-station', b, `${stop.nameJa} ${stop.name}`);
    el('div', `result-tier tier-${sc.tier.toLowerCase()}`, b, sc.tier);
    const near = nearMissText(sc);
    if (near) el('div', 'result-near', b, near);
    if (sc.timeCapped) {
      el(
        'div',
        'result-note',
        b,
        sc.lateS > 5 ? 'More than 5 s late: capped at OK.' : 'Outside ±1 s: capped at GOOD.',
      );
    }

    const rows: [string, string][] = [
      ['Stop', sc.fails.includes('overrun') ? 'Overrun' : fmtCm(sc.offsetCm)],
      ['Arrival', fmtS(sc.lateS)],
      ['Comfort', sc.fell ? 'Passengers fell' : `${sc.comfort}%`],
    ];
    if (sc.slipS > 0) rows.push(['Wheel slip', `${sc.slipS.toFixed(1)} s`]);
    if (guide) rows.push(['Guide', guide]);
    for (const [label, value] of rows) {
      const r = el('div', 'result-row', b);
      el('span', 'result-label', r, label);
      el('span', 'result-value', r, value);
    }
    const pts = el('div', 'result-row result-points', b);
    el('span', 'result-label', pts, 'Points');
    el(
      'span',
      'result-value',
      pts,
      `${sc.basePoints} + ${sc.comfortBonus} comfort ×${mult} = ${sc.points * mult}`,
    );
    if (sc.comfort < 70 && !sc.fell && sc.tier !== 'MISS') {
      el('div', 'result-hint', b, 'Ease the notches down just before you stop (B5 → B3 → B1).');
    }

    if (isLast) {
      const sum = el('div', 'run-summary', b);
      run.perStop.forEach((p, i) => {
        el('div', 'run-row', sum, `Stop ${i + 1}: ${p.points} ×${p.mult} = ${p.total}`);
      });
      el('div', 'run-total', sum, `TOTAL ${run.total}`);
    }

    const btns = el('div', 'result-buttons', b);
    if (isLast) {
      el('button', 'btn-primary', btns, 'Run again').addEventListener('click', () =>
        this.h.onRunAgain(),
      );
    } else {
      el('button', 'btn-primary', btns, 'Next stop').addEventListener('click', () =>
        this.h.onNext(),
      );
    }
    el('button', 'btn-secondary', btns, 'Retry stop').addEventListener('click', () =>
      this.h.onRetryStop(),
    );
    b.classList.remove('hidden');
  }

  reset(): void {
    for (const e of [this.tierEl, this.offset, this.banner, this.result, this.board]) {
      e.classList.add('hidden');
    }
    this.flashEl.classList.remove('flash-on');
    this.setNotch(0);
  }
}

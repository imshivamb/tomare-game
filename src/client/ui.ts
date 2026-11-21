import { NOTCH_LABELS, clampNotch, type Notch } from '../shared/sim/notches';
import type { Fail, StopScore } from '../shared/sim/score';
import type { Station } from '../shared/sim/station';

/**
 * Stage 1 HTML overlay: plain brake lever, readouts, photo-finish counter, result card and Retry.
 * Styling per ART.md comes later; this is deliberately plain.
 */

type Handlers = {
  /** Driver moved the lever on screen. */
  onNotch: (n: Notch) => void;
  onRetry: () => void;
  onMuteToggle: () => boolean;
  /** First touch anywhere (unlock audio). */
  onFirstInput: () => void;
};

export type Readouts = {
  speedKmh: number;
  toMarkM: number;
  notch: Notch;
  elapsedS: number;
  dueS: number;
};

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

const FAIL_TEXT = {
  overrun: ['OVERRUN', 'Sorry for the inconvenience.'],
  short: ['STOPPED SHORT', 'The doors open onto gravel.'],
  late: ['LATE', 'More than 15 s behind the timetable.'],
  fell: ['PASSENGERS FELL', 'Ease off the brake just before you stop.'],
} as const;

export class Hud {
  private readonly root: HTMLElement;
  private readonly notchEls: HTMLElement[] = [];
  private readonly speed: HTMLElement;
  private readonly dist: HTMLElement;
  private readonly notchLabel: HTMLElement;
  private readonly clock: HTMLElement;
  private readonly photo: HTMLElement;
  private readonly banner: HTMLElement;
  private readonly result: HTMLElement;
  private readonly resultBody: HTMLElement;
  private readonly lever: HTMLElement;
  private dragging: number | null = null;
  private unlocked = false;

  constructor(
    parent: HTMLElement,
    private readonly h: Handlers,
  ) {
    this.root = el('div', 'hud', parent);

    const read = el('div', 'readouts', this.root);
    const sp = el('div', 'readout readout-speed', read);
    this.speed = el('span', 'big', sp, '0');
    el('span', 'unit', sp, ' km/h');
    this.dist = el('div', 'readout', read, '');
    this.notchLabel = el('div', 'readout', read, 'N');
    this.clock = el('div', 'readout', read, '');

    const mute = el('button', 'mute', this.root, 'Sound: on');
    mute.addEventListener('click', () => {
      const m = this.h.onMuteToggle();
      mute.textContent = m ? 'Sound: off' : 'Sound: on';
    });

    // Lever: N at the top, EB at the bottom, on the right edge for the thumb.
    this.lever = el('div', 'lever', this.root);
    NOTCH_LABELS.forEach((label, i) => {
      const n = el('div', i === 8 ? 'notch notch-eb' : 'notch', this.lever, label);
      n.dataset.notch = String(i);
      this.notchEls.push(n);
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

    this.photo = el('div', 'photo hidden', this.root);
    this.banner = el('div', 'banner hidden', this.root);

    this.result = el('div', 'result hidden', this.root);
    this.resultBody = el('div', 'result-body', this.result);
    const retry = el('button', 'retry', this.result, 'Retry');
    retry.addEventListener('click', () => this.h.onRetry());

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
    const i = clampNotch(Math.floor(((clientY - r.top) / r.height) * NOTCH_LABELS.length));
    this.h.onNotch(i);
  }

  setNotch(n: Notch): void {
    this.notchEls.forEach((e, i) => e.classList.toggle('active', i === n));
    this.notchLabel.textContent = NOTCH_LABELS[n];
  }

  setReadouts(r: Readouts): void {
    this.speed.textContent = r.speedKmh < 1 && r.speedKmh > 0 ? '<1' : String(Math.round(r.speedKmh));
    const d = r.toMarkM;
    this.dist.textContent =
      d >= 0 ? `Mark in ${Math.round(d)} m` : `Past mark ${Math.round(-d)} m`;
    const left = r.dueS - r.elapsedS;
    this.clock.textContent =
      left >= 0 ? `Due in ${left.toFixed(1)} s` : `Late ${(-left).toFixed(1)} s`;
  }

  showPhoto(text: string): void {
    this.photo.textContent = text;
    this.photo.classList.remove('hidden');
  }

  showBanner(title: string, sub: string): void {
    this.banner.replaceChildren();
    el('div', 'banner-title', this.banner, title);
    el('div', 'banner-sub', this.banner, sub);
    this.banner.classList.remove('hidden');
  }

  /** First fail sets the subtitle; every fail is named in the title (e.g. STOPPED SHORT · PASSENGERS FELL). */
  failBanner(fails: readonly Fail[]): void {
    const first = fails[0];
    if (!first) return;
    this.showBanner(fails.map((f) => FAIL_TEXT[f][0]).join(' · '), FAIL_TEXT[first][1]);
  }

  showResult(sc: StopScore, station: Station): void {
    const b = this.resultBody;
    b.replaceChildren();
    el('div', 'result-station', b, `${station.nameJa} ${station.name}`);
    const medal = sc.medal === 'gold' ? 'GOLD STOP' : sc.medal === 'silver' ? 'SILVER STOP' : '';
    if (medal) el('div', `result-medal medal-${sc.medal}`, b, medal);
    const rows: [string, string, number][] = [
      ['Precision', `${sc.offsetCm > 0 ? '+' : ''}${fmtCm(sc.offsetCm)}`, sc.precision],
      ['Punctuality', `${sc.lateS > 0 ? '+' : ''}${sc.lateS.toFixed(1)} s`, sc.punctuality],
      ['Comfort', `${sc.stopJerkKmhs.toFixed(1)} km/h/s at stop`, sc.comfort],
    ];
    for (const [label, value, pts] of rows) {
      const r = el('div', 'result-row', b);
      el('span', 'result-label', r, label);
      el('span', 'result-value', r, value);
      el('span', 'result-pts', r, String(pts));
    }
    const tot = el('div', 'result-row result-total', b);
    el('span', 'result-label', tot, 'Total');
    el('span', 'result-value', tot, '');
    el('span', 'result-pts', tot, `${sc.total} / 300`);
    if (sc.comfort < 70 && !sc.fails.includes('overrun') && !sc.fails.includes('short')) {
      el('div', 'result-hint', b, 'Ease off the brake just before you stop.');
    }
    this.result.classList.remove('hidden');
  }

  reset(): void {
    this.photo.classList.add('hidden');
    this.banner.classList.add('hidden');
    this.result.classList.add('hidden');
    this.setNotch(0);
  }
}

export function fmtCm(cm: number): string {
  const a = Math.abs(cm);
  return a >= 100 ? `${(cm / 100).toFixed(2)} m` : `${cm} cm`;
}

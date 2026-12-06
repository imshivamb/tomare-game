import { NOTCH_LABELS, clampNotch, type Notch } from '../shared/sim/notches';
import type { Leaderboard, RailShare, RailStats, RankView, StreakView } from '../shared/daily';
import type { Grade, RunComparison, StopComparison } from '../shared/progress';
import { EXPRESS_KMH } from '../shared/route-gen';
import type { RunTotal, StopScore, Tier } from '../shared/sim/score';
import type { Station } from '../shared/stations';
import type { Modifier, Stop } from '../shared/sim/stop';
import { BONUS_NAME, LEVEL_NAME, RULES, type Level } from '../shared/rules';
import { stampDetail, stampHeadline, type StampEntry } from '../shared/stamps';
import { PALETTE } from '../shared/theme';
import { assetUrl, themedKey } from './art';

/** Whether a stop counts: the daily run (scored), practice, offline, or logged out. */
export type Mode = 'daily' | 'practice' | 'departed' | 'offline' | 'guest';

const MODE_BADGE: Record<Mode, string> = {
  daily: 'DAILY RUN: counts!',
  practice: 'PRACTICE',
  departed: 'PRACTICE: PAST DAY',
  offline: 'PRACTICE (offline)',
  guest: 'PRACTICE (log in for the daily run)',
};

const ONLY_DAILY = 'Stamps and leaderboard only count on your daily run.';

/**
 * HTML overlay: brake lever, LED readouts, track strip, station board, payoff slams, result cards.
 * Colours and type come from CSS variables set by applyCssTokens (src/shared/theme.ts).
 */

type Handlers = {
  onNotch: (n: Notch) => void;
  onNext: () => void;
  onRetryStop: () => void;
  onShowRun: () => void;
  onRunAgain: () => void;
  onShare: () => void;
  /** Practice: which of today's rival ghosts to race (returns the new label). */
  onRivalCycle: () => string;
  /** An old post's banner: go to today's post. */
  onTodayPost: () => void;
  /** The run card's "Practice this stop →". */
  onPracticeStop: (index: number) => void;
  /** Practise a stop with the ghosts racing from the first try. */
  onRaceGhost: (index: number) => void;
  /** A leaderboard name: open that player's shared scorecard comment. */
  onOpenComment: (url: string) => void;
  onStampBook: () => void;
  /** Dev toggle: cycle the forced lighting; returns the new label. */
  onLightCycle: () => string;
  /** The "?" button: open the how-to-play card. */
  onHelp: () => void;
  onLeaderboard: () => void;
  /** The run card's JOIN: subscribe to the subreddit; resolves true when joined. */
  onJoin: () => Promise<boolean>;
  /** The subreddit's name for the JOIN button, or null to leave the button out. */
  joinName: () => string | null;
  onMuteToggle: () => boolean;
  /** First touch anywhere (unlock audio). */
  onFirstInput: () => void;
  sfx: { countTick: () => void; stampThud: () => void; gradeS: () => void };
};

export type DriveReadouts = {
  speedKmh: number;
  /** Seconds to the timetabled arrival; negative = late. */
  dueInS: number;
  slipping: boolean;
  /** The brake guide's verdict, fading out with the guide. */
  guide: string | null;
  guideAlpha: number;
  /** Metres to the mark while the guide is up; null hides it. */
  toMarkM: number | null;
};

/** Track strip, all in metres along the approach. */
export type StripState = {
  rangeM: number;
  trainFromM: number;
  trainToM: number;
  markM: number;
  platformFromM: number;
  platformToM: number;
  zone: { fromM: number; toM: number } | null;
  zoneAlpha: number;
};

export type RunInfo = {
  stopIndex: number;
  /** Tier per stop so far (null = not driven yet); its length is the stop count. */
  tiers: (Tier | null)[];
  mult: number;
  total: number;
  stake: boolean;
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

function restart(e: HTMLElement, cls: string): void {
  e.classList.remove(cls);
  void e.offsetWidth;
  e.classList.add(cls);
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

/** Silver and gold stamps: the station's stamp art re-inked in the level's colour. */
const LEVEL_INK: Record<'silver' | 'gold', string> = { silver: PALETTE['steel-500'], gold: PALETTE['result-gold'] };
const reinked = new Map<string, string>();

/** Show a station's stamp at a level: ink is the art as drawn (the station's red or indigo). */
export function setStampImage(img: HTMLImageElement, url: string, level: Level | null): void {
  img.src = url;
  img.alt = '';
  if (level !== 'silver' && level !== 'gold') return;
  const key = `${level}|${url}`;
  img.dataset.stampKey = key;
  const done = reinked.get(key);
  if (done) {
    img.src = done;
    return;
  }
  const src = new Image();
  src.onload = () => {
    const c = document.createElement('canvas');
    c.width = src.naturalWidth;
    c.height = src.naturalHeight;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(src, 0, 0);
    ctx.globalCompositeOperation = 'source-in';
    ctx.fillStyle = LEVEL_INK[level];
    ctx.fillRect(0, 0, c.width, c.height);
    const data = c.toDataURL();
    reinked.set(key, data);
    if (img.dataset.stampKey === key) img.src = data;
  };
  src.src = url;
}

/** A small pixel hand pointing at the lever handle (drawn from rects; colours from CSS). */
function pixelHand(): SVGSVGElement {
  const NS = 'http://www.w3.org/2000/svg';
  const rows = [
    '....XX......',
    '...XOOX.....',
    '...XOOX.....',
    '...XOOXXX...',
    'XXXXOOXOOXX.',
    'XOOXOOXOOXOX',
    'XOOOOOOOOOOX',
    '.XOOOOOOOOOX',
    '..XOOOOOOOX.',
    '...XXXXXXX..',
  ];
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', `0 0 12 ${rows.length}`);
  svg.setAttribute('class', 'pixel-hand');
  rows.forEach((r, y) =>
    [...r].forEach((c, x) => {
      if (c === '.') return;
      const px = document.createElementNS(NS, 'rect');
      px.setAttribute('x', String(x));
      px.setAttribute('y', String(y));
      px.setAttribute('width', '1');
      px.setAttribute('height', '1');
      px.setAttribute('class', c === 'X' ? 'hand-ink' : 'hand-skin');
      svg.append(px);
    }),
  );
  return svg;
}

/** "Senior Driver at 50 stops and 3 golds: 12 stops, 1 gold to go." */
export function rankNext(r: RankView): string {
  const n = r.next;
  if (!n) return `${r.stops} daily stops · ${r.golds} gold stamps · top rank`;
  const need: string[] = [];
  if (n.runs > r.runs) need.push(n.runs - r.runs === 1 && r.runs === 0 ? 'finish a daily run' : `${n.runs - r.runs} more daily runs`);
  if (n.stops > r.stops) need.push(`${n.stops - r.stops} more daily ${n.stops - r.stops === 1 ? 'stop' : 'stops'}`);
  if (n.golds > r.golds) need.push(`${n.golds - r.golds} more gold ${n.golds - r.golds === 1 ? 'stamp' : 'stamps'}`);
  return `${n.rank.toUpperCase()}: ${need.join(', ')}`;
}

/** Drivers on shift now, as last heard (null: unknown, rows stay hidden). */
let onShiftNow: number | null = null;
const shiftText = (n: number) => `ON SHIFT NOW ${n} ${n === 1 ? 'DRIVER' : 'DRIVERS'}`;

/** The shared railway as LED rows: who's on shift now, today's numbers, the goal and what it unlocks. */
export function railRows(parent: HTMLElement, r: RailStats): void {
  const led = el('div', 'rail', parent);
  el('div', `led-row led-amber on-shift-row${onShiftNow === null ? ' hidden' : ''}`, led, onShiftNow === null ? '' : shiftText(onShiftNow));
  el('div', 'led-row', led, `TODAY ${r.drivers} ${r.drivers === 1 ? 'DRIVER' : 'DRIVERS'} · ON TIME ${r.onTimePct ?? '--'}% · ${r.perfects} PERFECT`);
  if (r.today) el('div', 'led-row led-amber', led, `RUNNING TODAY: ${BONUS_NAME[r.today]}`);
  el(
    'div',
    r.goal.met ? 'led-row led-amber' : 'led-row',
    led,
    r.goal.met
      ? `GOAL MET! TOMORROW: ${BONUS_NAME[r.goal.bonus]}`
      : `GOAL ${r.goal.perfects}/${r.goal.target} PERFECT → TOMORROW: ${BONUS_NAME[r.goal.bonus]}`,
  );
}

/** Run card squares: GOOD and GREAT need two letters to tell apart. */
export const TIER_SHORT: Record<Tier, string> = { PERFECT: 'P', GREAT: 'GR', GOOD: 'GD', OK: 'OK', MISS: 'M' };

/** Under the railway board: your finished run's part in today's numbers. */
function railYouRows(parent: HTMLElement, y: RailShare): void {
  const box = el('div', 'rail rail-you', parent);
  el('div', 'led-row led-amber', box, `YOUR RUN: ${y.onTime}/${y.stops} ON TIME · ${y.perfects} PERFECT`);
  if (y.afterPct === null) return;
  const after = `${y.afterPct.toFixed(1)}%`;
  const line =
    y.beforePct === null
      ? `YOU OPENED TODAY'S PUNCTUALITY AT ${after}`
      : y.afterPct > y.beforePct
        ? `YOU RAISED PUNCTUALITY ${y.beforePct.toFixed(1)}% → ${after}`
        : y.afterPct < y.beforePct
          ? `PUNCTUALITY ${y.beforePct.toFixed(1)}% → ${after}`
          : `YOU KEPT PUNCTUALITY AT ${after}`;
  el('div', 'led-row', box, line);
}

/** Speed dial: 0..60 km/h over a 240° sweep (−120° … +120°, 0° = up). */
const DIAL_MAX = 60;
function dialAngle(kmh: number): number {
  return -120 + (Math.max(0, Math.min(DIAL_MAX, kmh)) / DIAL_MAX) * 240;
}

/** Dial face: ticks every 5 km/h, long ticks and labels every 20. Colours from CSS classes. */
function dialFace(): SVGSVGElement {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 96 96');
  svg.setAttribute('class', 'dial-face');
  for (let v = 0; v <= DIAL_MAX; v += 5) {
    const a = (dialAngle(v) * Math.PI) / 180;
    const major = v % 20 === 0;
    const r0 = major ? 34 : 38;
    const line = document.createElementNS(NS, 'line');
    line.setAttribute('x1', String(48 + Math.sin(a) * r0));
    line.setAttribute('y1', String(48 - Math.cos(a) * r0));
    line.setAttribute('x2', String(48 + Math.sin(a) * 43));
    line.setAttribute('y2', String(48 - Math.cos(a) * 43));
    line.setAttribute('class', major ? 'tick tick-major' : 'tick');
    svg.appendChild(line);
  }
  return svg;
}

const pct = (m: number, range: number) => Math.max(0, Math.min(100, (m / range) * 100));

export class Hud {
  private readonly overlay: HTMLElement;
  private readonly panel: HTMLElement;
  private readonly notchEls: HTMLElement[] = [];
  private readonly speed: HTMLElement;
  private readonly notchLabel: HTMLElement;
  private readonly needle: HTMLElement;
  private readonly ledName: HTMLElement;
  private readonly shiftRow: HTMLElement;
  private readonly shiftCount: HTMLElement;
  private readonly ledDue: HTMLElement;
  private readonly handle: HTMLElement;
  private readonly clock: HTMLElement;
  private readonly dist: HTMLElement;
  private readonly slip: HTMLElement;
  private readonly guideLine: HTMLElement;
  private readonly runLine: HTMLElement;
  private readonly mult: HTMLElement;
  private readonly strip: Record<'platform' | 'zone' | 'mark' | 'train', HTMLElement>;
  private readonly progressLabel: HTMLElement;
  private readonly progressDots: HTMLElement;
  private readonly modeTag: HTMLElement;
  private readonly devLight: HTMLElement;
  private readonly board: HTMLElement;
  private readonly flashEl: HTMLElement;
  private readonly tierEl: HTMLElement;
  private readonly offset: HTMLElement;
  private readonly banner: HTMLElement;
  private readonly call: HTMLElement;
  private readonly best: HTMLElement;
  private readonly result: HTMLElement;
  private readonly toastEl: HTMLElement;
  private readonly rivalChip: HTMLElement;
  private readonly departed: HTMLElement;
  private readonly verdict: HTMLElement;
  private rivalTags: HTMLElement[] = [];
  private readonly lever: HTMLElement;
  private readonly leverHint: HTMLElement;
  private book: HTMLElement | null = null;
  private lb: HTMLElement | null = null;
  private intro: { el: HTMLElement; start: () => void } | null = null;
  private dragging: number | null = null;
  private unlocked = false;
  private timeouts: number[] = [];
  private frames: number[] = [];

  constructor(
    app: HTMLElement,
    private readonly h: Handlers,
  ) {
    // Over the scene: board and payoff.
    this.overlay = el('div', 'overlay', app);
    this.board = el('div', 'board hidden', this.overlay);
    this.flashEl = el('div', 'flash', this.overlay);
    this.offset = el('div', 'offset hidden', this.overlay);
    this.tierEl = el('div', 'tier hidden', this.overlay);
    this.best = el('div', 'newbest hidden', this.overlay);
    this.banner = el('div', 'banner hidden', this.overlay);
    this.call = el('div', 'call hidden', this.overlay, 'Yoshi!');
    // After every stop: distance and time, big, and what went wrong, before the result card.
    this.verdict = el('div', 'verdict hidden', this.overlay);
    // An old post: its train has left; today's run is on today's post.
    this.departed = el('button', 'departed hidden', this.overlay);
    el('span', '', this.departed, 'This train has departed · ');
    el('span', 'departed-link', this.departed, 'Play today’s run →');
    this.departed.addEventListener('click', () => this.h.onTodayPost());

    // The HUD: over the scene in landscape, below it on portrait phones.
    this.panel = el('div', 'hud', app);
    const stripEl = el('div', 'strip', this.panel);
    const prog = el('div', 'progress', stripEl);
    this.progressLabel = el('span', 'progress-label', prog, 'STOP 1 / 3');
    this.progressDots = el('span', 'progress-dots', prog);
    this.modeTag = el('span', 'mode-tag', prog, '');
    const track = el('div', 'strip-track', stripEl);
    this.strip = {
      platform: el('div', 'strip-platform', track),
      zone: el('div', 'strip-zone hidden', track),
      mark: el('div', 'strip-mark', track),
      train: el('div', 'strip-train', track),
    };
    el('i', '', this.strip.zone);
    el('i', '', this.strip.zone);
    el('i', '', this.strip.zone);

    // Under the strip: the guide's verdict and the slip warning.
    const mid = el('div', 'hud-mid', this.panel);
    this.guideLine = el('div', 'guide-line', mid, '');
    this.slip = el('div', 'slip-warn hidden', mid, 'WHEEL SLIP');

    // Top-left: the round speed dial (needle + the number, the biggest thing in the HUD).
    const left = el('div', 'chips chips-left', this.panel);
    const dial = el('div', 'dial', left);
    dial.appendChild(dialFace());
    this.needle = el('div', 'dial-needle', dial);
    this.speed = el('div', 'dial-speed', dial, '0');
    el('div', 'dial-unit', dial, 'km/h');
    this.notchLabel = el('div', 'dial-notch', dial, 'N');
    this.runLine = el('div', 'chip chip-dim', left, '');

    // Top-right: the LED departure board (station, timetable, countdown, distance), multiplier.
    const right = el('div', 'chips chips-right', this.panel);
    const led = el('div', 'led', right);
    this.ledName = el('div', 'led-row led-name', led, '');
    const due = el('div', 'led-row', led);
    this.ledDue = el('span', 'led-dim', due, '');
    this.clock = el('span', 'led-clock', due, '');
    this.dist = el('div', 'led-row', led, '');
    // Drivers on shift now (today's post only): hidden until the server answers.
    this.shiftRow = el('div', 'led-row hidden', led);
    el('span', 'led-dim', this.shiftRow, 'ON SHIFT');
    this.shiftCount = el('span', 'led-name', this.shiftRow, '');
    this.mult = el('div', 'chip mult', right, '\u00d71');

    const mute = el('button', 'mute', this.panel, 'SOUND ON');
    mute.addEventListener('click', () => {
      mute.textContent = this.h.onMuteToggle() ? 'SOUND OFF' : 'SOUND ON';
    });
    // Dev tools (moderators or ?dev): force Day / Rain / Night.
    el('button', 'mute help', this.panel, '?').addEventListener('click', () => this.h.onHelp());
    this.rivalChip = el('button', 'mute rival-chip hidden', this.panel, 'RACE: ALL');
    this.rivalChip.addEventListener('click', () => {
      const label = this.h.onRivalCycle();
      this.rivalChip.textContent = `RACE: ${label}`;
      this.toast(`RACE: ${label} (from your next try)`);
    });
    this.devLight = el('button', 'mute dev-light hidden', this.panel, 'LIGHT: AUTO');
    this.devLight.addEventListener('click', () => {
      const label = this.h.onLightCycle();
      this.devLight.textContent = `LIGHT: ${label}`;
      this.toast(`LIGHT: ${label} (from the next stop)`);
    });

    // Lever: N at the top, EB at the bottom, on the right edge for the thumb.
    this.lever = el('div', 'lever', this.panel);
    NOTCH_LABELS.forEach((label, i) => {
      const row = el('div', i === 8 ? 'notch notch-eb' : 'notch', this.lever);
      this.notchEls.push(el('span', 'notch-label', row, label));
    });
    el('div', 'lever-slot', this.lever);
    this.handle = el('div', 'lever-handle', this.lever);
    for (let i = 0; i < 3; i++) el('i', '', this.handle);
    // First-ever stop: a hand moves a ghost of the handle down one notch, until your first input.
    this.leverHint = el('div', 'lever-hint hidden', this.lever);
    const ghost = el('div', 'lever-handle lever-ghost', this.leverHint);
    for (let i = 0; i < 3; i++) el('i', '', ghost);
    ghost.append(pixelHand());
    // The few words that say what the hand means, beside it.
    const say = el('div', 'lever-say', this.leverHint);
    el('div', '', say, 'DRAG DOWN');
    el('div', '', say, 'TO BRAKE');
    this.lever.addEventListener('pointerdown', (e) => {
      this.firstInput();
      this.dragging = e.pointerId;
      this.lever.classList.add('held');
      this.lever.setPointerCapture(e.pointerId);
      this.pick(e.clientY);
      e.preventDefault();
    });
    this.lever.addEventListener('pointermove', (e) => {
      if (this.dragging === e.pointerId) this.pick(e.clientY);
    });
    const end = (e: PointerEvent) => {
      if (this.dragging !== e.pointerId) return;
      this.dragging = null;
      this.lever.classList.remove('held');
    };
    this.lever.addEventListener('pointerup', end);
    this.lever.addEventListener('pointercancel', end);

    this.result = el('div', 'result hidden', app);
    this.toastEl = el('div', 'toast hidden', app);

    app.addEventListener('pointerdown', () => this.firstInput(), { capture: true });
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

  private later(ms: number, fn: () => void): void {
    this.timeouts.push(window.setTimeout(fn, ms));
  }

  /** Counts a number up with soft ticks. */
  private countUp(e: HTMLElement, to: number, ms: number, fmt: (v: number) => string): void {
    const start = performance.now();
    let shown = '';
    let lastTick = 0;
    const frame = (now: number) => {
      const t = Math.min(1, (now - start) / ms);
      const eased = 1 - (1 - t) * (1 - t);
      const text = fmt(t >= 1 ? to : to * eased);
      if (text !== shown) {
        e.textContent = text;
        shown = text;
        if (now - lastTick > 45) {
          lastTick = now;
          this.h.sfx.countTick();
        }
      }
      if (t < 1) this.frames.push(window.requestAnimationFrame(frame));
    };
    e.textContent = fmt(0);
    this.frames.push(window.requestAnimationFrame(frame));
  }

  get resultOpen(): boolean {
    return !this.result.classList.contains('hidden');
  }

  /** Pulsing "drag down" chevrons beside the lever (first time only, no text). */
  showLeverHint(on: boolean): void {
    this.leverHint.classList.toggle('hidden', !on);
    this.lever.classList.toggle('hinting', on);
  }

  setNotch(n: Notch): void {
    this.notchEls.forEach((e, i) => e.classList.toggle('active', i === n));
    this.handle.style.top = `${(n / NOTCH_LABELS.length) * 100}%`;
    this.handle.classList.toggle('handle-eb', n === 8);
    this.notchLabel.textContent = NOTCH_LABELS[n];
    restart(this.lever, 'kick'); // 1 frame, 1 px, on the lever only
  }

  setDrive(r: DriveReadouts): void {
    this.speed.textContent =
      r.speedKmh < 1 && r.speedKmh > 0 ? '<1' : String(Math.round(r.speedKmh));
    this.needle.style.transform = `rotate(${Math.round(dialAngle(r.speedKmh))}deg)`;
    const d = r.dueInS;
    this.clock.textContent = d >= 0 ? `${d.toFixed(1)} s` : `LATE ${fmtS(-d)}`;
    this.dist.textContent = r.toMarkM === null ? 'MARK  --' : `MARK  ${Math.round(r.toMarkM)} m`;
    this.clock.classList.toggle('warn', d < 5);
    this.slip.classList.toggle('hidden', !r.slipping);
    this.guideLine.textContent = r.guide ?? '';
    this.guideLine.style.opacity = String(r.guideAlpha);
  }

  setStrip(s: StripState): void {
    const R = s.rangeM;
    const place = (e: HTMLElement, from: number, to: number) => {
      const a = pct(from, R);
      e.style.left = `${a}%`;
      e.style.width = `${Math.max(0, pct(to, R) - a)}%`;
    };
    place(this.strip.platform, s.platformFromM, s.platformToM);
    place(this.strip.train, s.trainFromM, s.trainToM);
    this.strip.mark.style.left = `${pct(s.markM, R)}%`;
    if (s.zone && s.zoneAlpha > 0.01) {
      place(this.strip.zone, s.zone.fromM, s.zone.toM);
      this.strip.zone.style.opacity = String(s.zoneAlpha);
      this.strip.zone.classList.remove('hidden');
    } else {
      this.strip.zone.classList.add('hidden');
    }
  }

  setRun(info: RunInfo): void {
    const n = info.tiers.length;
    this.progressLabel.textContent = `STOP ${info.stopIndex + 1} / ${n}`;
    this.progressDots.replaceChildren();
    info.tiers.forEach((t, i) => {
      const cls = t ? `dot tier-bg-${t.toLowerCase()}` : i === info.stopIndex ? 'dot dot-now' : 'dot';
      el('i', cls, this.progressDots);
    });
    this.runLine.textContent = `${info.total} PTS`;
    this.mult.textContent = `×${info.mult}`;
    this.mult.classList.toggle('mult-hot', info.mult > 1);
    this.mult.classList.toggle('mult-stake', info.stake && info.mult > 1);
  }

  bumpMult(broken: boolean): void {
    this.mult.classList.remove('mult-bump', 'mult-break');
    restart(this.mult, broken ? 'mult-break' : 'mult-bump');
  }

  showDevTools(on: boolean, label = 'AUTO'): void {
    this.devLight.classList.toggle('hidden', !on);
    this.devLight.textContent = `LIGHT: ${label}`;
  }

  /** "DAILY" / "PRACTICE" tag in the top bar for the whole stop. */
  setMode(mode: Mode): void {
    this.modeTag.textContent = mode === 'daily' ? 'DAILY' : 'PRACTICE';
    this.modeTag.classList.toggle('mode-daily', mode === 'daily');
  }

  /** The LED board's station and timetable rows. */
  setStation(stop: Stop): void {
    this.ledName.textContent = `${stop.nameJa} ${stop.name.toUpperCase()}`;
    this.ledDue.textContent = `ARR ${stop.timetableS.toFixed(1)}`;
  }

  showBoard(
    stop: Stop,
    mod: Modifier,
    index: number,
    count: number,
    atStake: number,
    mode: Mode,
    bonusStop = false,
    neighbours: { back: Station; ahead: Station } | null = null,
  ): void {
    this.hideBoot();
    this.setStation(stop);
    const b = this.board;
    b.replaceChildren();
    el('div', 'board-count', b, `STOP ${index + 1} / ${count}`);
    if (bonusStop) el('div', 'board-bonus', b, 'BONUS STOP · unlocked by yesterday’s drivers');
    el('div', 'board-ja', b, stop.nameJa);
    el('div', 'board-en', b, stop.name);
    const m = el('div', 'board-mod', b);
    el('span', `mod-icon mod-${mod.id}`, m, mod.icon);
    el('span', 'mod-label', m, mod.label);
    if (stop.entrySpeedKmh >= EXPRESS_KMH) el('div', 'board-grade', b, `EXPRESS ENTRY ${stop.entrySpeedKmh} km/h`);
    if (stop.caution) el('div', 'board-grade board-caution', b, `CAUTION SIGNAL · SLOW ENTRY ${stop.entrySpeedKmh} km/h`);
    if (stop.conditions.gradientPermil !== 0) {
      const g = stop.conditions.gradientPermil;
      el('div', 'board-grade', b, g < 0 ? `DOWNHILL ${-g}‰` : `UPHILL ${g}‰`);
    }
    if (atStake > 1) el('div', 'board-stake', b, `×${atStake} AT STAKE`);
    el('div', mode === 'daily' ? 'mode-badge mode-daily' : 'mode-badge', b, MODE_BADGE[mode]);
    b.classList.toggle('board-signed', !!neighbours);
    if (neighbours) {
      // The classic platform sign: the line band, the station behind on the left, ahead on the right.
      const row = el('div', 'board-next', b);
      for (const [side, st] of [['back', neighbours.back], ['ahead', neighbours.ahead]] as const) {
        const cell = el('div', `board-next-${side}`, row);
        el('div', '', cell, st.kanji);
        el('div', 'board-next-en', cell, side === 'back' ? `\u2190 ${st.name}` : `${st.name} \u2192`);
      }
    }
    b.classList.remove('hidden');
  }

  hideBoard(): void {
    this.board.classList.add('hidden');
  }

  flash(): void {
    restart(this.flashEl, 'flash-on');
  }

  /** The cm offset ticking up in the scene. */
  showOffset(text: string): void {
    this.offset.textContent = text;
    // Metre values ("−6.34 m") are wider: one size down so they never reach the corner widgets.
    this.offset.classList.toggle('long', text.endsWith(' m'));
    this.offset.classList.remove('hidden');
  }

  /** Tier and cm slam down with a squash (GREAT or better gets the big one). */
  slamTier(tier: Tier, near: string | null, big: boolean): void {
    this.tierEl.replaceChildren();
    el('div', `tier-word tier-${tier.toLowerCase()} ${big ? 'slam-big' : 'slam'}`, this.tierEl, tier);
    if (near) el('div', 'near', this.tierEl, near);
    this.tierEl.classList.remove('hidden');
    if (big) restart(this.offset, 'squash');
  }

  showBanner(title: string, sub: string): void {
    this.banner.replaceChildren();
    el('div', 'banner-title', this.banner, title);
    el('div', 'banner-sub', this.banner, sub);
    this.banner.classList.remove('hidden');
  }

  /** Attendant's call, positioned in CSS px over the scene. */
  showCall(x: number, y: number): void {
    this.call.style.left = `${Math.round(x)}px`;
    this.call.style.top = `${Math.round(y)}px`;
    this.call.classList.remove('hidden');
  }

  showNewBest(improvement: string | null): void {
    this.best.replaceChildren();
    el('div', 'newbest-word', this.best, 'NEW BEST!');
    if (improvement) el('div', 'newbest-sub', this.best, improvement);
    this.best.classList.remove('hidden');
  }

  /** "+42 cm · +1.3 s" and "braked too late", over the scene until the result card. */
  showVerdict(cm: string, time: string, why: string, good: boolean): void {
    this.verdict.replaceChildren();
    const nums = el('div', 'verdict-nums', this.verdict);
    el('span', '', nums, cm);
    el('span', 'verdict-dot', nums, ' · ');
    el('span', '', nums, time);
    el('div', good ? 'verdict-why verdict-good' : 'verdict-why', this.verdict, why);
    this.verdict.classList.remove('hidden');
    restart(this.verdict, 'slam');
  }

  /** An old post's banner (null hides it). */
  showDeparted(show: boolean): void {
    this.departed.classList.toggle('hidden', !show);
  }

  /** Practice: the rival picker, when there are rivals to race (null hides it). */
  setRivalChip(label: string | null): void {
    this.rivalChip.classList.toggle('hidden', label === null);
    if (label !== null) this.rivalChip.textContent = `RACE: ${label}`;
  }

  /** Username tags over the rival ghost trains. */
  setRivalTags(names: string[]): void {
    for (const t of this.rivalTags) t.remove();
    this.rivalTags = names.map((n) => el('div', 'rival-tag', this.overlay, n));
  }

  /** Each tag's position in CSS px over the scene; null hides it (its train is off screen). */
  placeRivalTags(pos: ({ x: number; y: number } | null)[]): void {
    this.rivalTags.forEach((t, i) => {
      const p = pos[i];
      t.classList.toggle('hidden', !p);
      if (p) t.style.transform = `translate(${Math.round(p.x)}px, ${Math.round(p.y)}px) translate(-50%, -100%)`;
    });
  }

  toast(text: string): void {
    this.toastEl.textContent = text;
    this.toastEl.classList.remove('hidden');
    restart(this.toastEl, 'toast-on');
    this.later(1800, () => this.toastEl.classList.add('hidden'));
  }

  // ---- result cards ----

  showStopResult(a: {
    stop: Stop;
    index: number;
    count: number;
    score: StopScore;
    mult: number;
    guide: string | null;
    compare: StopComparison;
    isLast: boolean;
    /** The level earned and what the next one needed (src/shared/stamps.ts levelLines). */
    tierHint: string[];
    daily: {
      mode: Mode;
      /** true = saved to the daily run; false = practice; null = daily but the server didn't answer. */
      counted: boolean | null;
      /** Stamp the server saved (a level on the daily run): new, upgraded or repeated. */
      stamp: { url: string; level: Level; isNew: boolean; upgraded: boolean; name: string } | null;
      /** Practice only: the stamp level this stop would have earned on the daily run. */
      wouldStamp: { url: string; level: Level; name: string } | null;
    };
  }): void {
    const { score: sc } = a;
    this.clearPayoff();
    const r = this.result;
    r.replaceChildren();
    const card = el('div', 'card', r);
    el('div', 'card-head', card, `STOP ${a.index + 1}/${a.count}  ${a.stop.nameJa} ${a.stop.name}`);

    const d = a.daily;
    el(
      'div',
      d.counted === true ? 'mode-line mode-daily' : 'mode-line',
      card,
      d.counted === true
        ? 'DAILY RUN: saved'
        : d.counted === null
          ? 'DAILY RUN: not saved (no connection). Retry to count it.'
          : MODE_BADGE[d.mode === 'daily' ? 'practice' : d.mode],
    );
    // The tier stamp with what it earned beside it (below it when the stamp is too wide). An eki
    // stamp lands in the top-right corner, so on a stamp stop the words go below the tier instead.
    const tierRow = el('div', d.stamp ? 'tier-row tier-row-stacked' : 'tier-row', card);
    el('div', `stamp tier-bg-${sc.tier.toLowerCase()}`, tierRow, sc.tier);
    const hint = el('div', 'tier-hint', tierRow);
    a.tierHint.forEach((line, i) => el('div', i === 0 ? 'tier-earned' : 'tier-next', hint, line));
    if (d.counted !== true) el('div', 'card-small', card, ONLY_DAILY);
    if (d.wouldStamp) {
      const w = el('div', 'would-stamp', card);
      setStampImage(el('img', 'would-img', w), d.wouldStamp.url, d.wouldStamp.level);
      el('span', '', w, `Would have earned a ${LEVEL_NAME[d.wouldStamp.level]} ${d.wouldStamp.name} stamp`);
    }
    if (d.stamp) {
      const st = d.stamp;
      const eki = el('div', `eki eki-${st.level} hidden`, card);
      setStampImage(el('img', 'eki-img', eki), st.url, st.level);
      el('div', 'eki-new', eki, stampHeadline(st));
      this.later(900, () => {
        eki.classList.remove('hidden');
        restart(eki, st.upgraded ? 'eki-up' : 'eki-slam');
        this.h.sfx.stampThud();
        if (st.upgraded) this.later(380, () => (st.level === 'gold' ? this.h.sfx.gradeS() : this.h.sfx.stampThud()));
      });
    }
    const near = nearMissText(sc);
    if (near) el('div', 'near', card, near);
    if (a.compare.newBest) {
      const nb = el('div', 'card-best', card);
      el('div', 'card-best-word', nb, 'NEW BEST!');
      if (a.compare.improvement) el('div', '', nb, a.compare.improvement);
    }
    let note: HTMLElement | null = null;
    if (a.compare.kind === 'better' || a.compare.kind === 'matched') {
      note = el('div', `card-compare compare-${a.compare.kind}`, card, a.compare.line ?? '');
    }

    const stats = el('div', 'stats', card);
    const stat = (label: string, cls = '') => {
      const s = el('div', 'stat', stats);
      el('div', 'stat-label', s, label);
      return el('div', `stat-value ${cls}`, s);
    };
    const dist = stat('STOP', Math.abs(sc.offsetCm) >= 100 ? 'stat-big long' : 'stat-big');
    const time = stat('ARRIVAL');
    const comfortBox = stat('COMFORT');

    if (sc.fails.includes('overrun')) dist.textContent = 'OVERRUN';
    else {
      const sign = sc.offsetCm < 0 ? -1 : 1;
      this.countUp(dist, Math.abs(sc.offsetCm), 600, (v) => fmtCm(sign * Math.round(v)));
    }
    const lateSign = sc.lateS < 0 ? -1 : 1;
    this.later(250, () =>
      this.countUp(time, Math.abs(sc.lateS), 450, (v) => fmtS((lateSign * Math.round(v * 10)) / 10)),
    );
    if (sc.fell) {
      comfortBox.textContent = 'PASSENGERS FELL';
      comfortBox.classList.add('bad-text');
    } else {
      const meter = el('div', 'meter', comfortBox);
      const lit = Math.round(sc.comfort / 10);
      const level = sc.comfort >= 70 ? 'good' : sc.comfort >= 40 ? 'mid' : 'bad';
      for (let i = 0; i < 10; i++) {
        const cell = el('i', '', meter);
        if (i < lit) this.later(500 + i * 40, () => cell.classList.add('on', level));
      }
    }

    if (a.guide) el('div', 'card-small', card, `GUIDE  ${a.guide}`);
    const pts = el('div', 'card-points', card);
    this.later(700, () =>
      this.countUp(
        pts,
        sc.points * a.mult,
        600,
        (v) => `${sc.basePoints} + ${sc.comfortBonus} ×${a.mult} = ${Math.round(v)}`,
      ),
    );
    if (a.compare.kind === 'off' && a.compare.line) el('div', 'card-small', card, a.compare.line);
    if (note) card.insertBefore(note, stats);
    if (sc.comfort < 70 && !sc.fell && sc.tier !== 'MISS') {
      el('div', 'card-small', card, 'EASE THE NOTCHES DOWN JUST BEFORE YOU STOP: B5 → B3 → B1');
    }

    // One row at the very bottom: RETRY small on the left, the big primary under the right thumb.
    const row = el('div', 'buttons-row', card);
    el('button', 'btn-small', row, 'RETRY').addEventListener('click', () => this.h.onRetryStop());
    const primary = el('button', 'btn btn-primary', row, a.isLast ? 'RUN RESULT' : 'NEXT STOP');
    primary.addEventListener('click', () => (a.isLast ? this.h.onShowRun() : this.h.onNext()));
    r.classList.remove('hidden');
    r.scrollTop = 0;
  }

  showRunResult(a: {
    stops: { stop: Stop; score: StopScore | null }[];
    /** "Missed the Shibuya gold stamp by 4 cm." (closest first). */
    nearMisses: string[];
    /** What your finished daily run did for today's railway. */
    railYou: RailShare | null;
    /** Time to tomorrow's route, e.g. "7h 12m"; null on an old post. */
    nextTrain: string | null;
    /** Which stop "race a ghost" opens, and the rival raced there (null: your own ghosts). */
    race: { index: number; rival: string | null } | null;
    run: RunTotal;
    peakMult: number;
    grade: Grade;
    compare: RunComparison | null;
    title: string;
    daily: {
      counted: number;
      leaderboardTotal: number | null;
      streak: (StreakView & { milestone: number | null }) | null;
      /** The shared railway, once your daily run is in it. */
      rail: RailStats | null;
      rank: (RankView & { changed: boolean }) | null;
      /** SHARE posts to today's comments (else it copies). */
      shareLabel: string;
      /** A first-time player: stops that missed a stamp get "Practice this stop →". */
      nudge: boolean;
    };
  }): void {
    this.clearPayoff();
    const r = this.result;
    r.replaceChildren();
    const card = el('div', 'card', r);
    el('div', 'card-head', card, `RUN COMPLETE  ${a.title}`);
    const dl = a.daily;
    if (dl.leaderboardTotal !== null) {
      el('div', 'mode-line mode-daily', card, `DAILY RUN COMPLETE: ${dl.leaderboardTotal} on today's leaderboard`);
    } else if (dl.counted > 0) {
      el('div', 'mode-line mode-daily', card, `DAILY RUN: ${dl.counted} of ${a.stops.length} stops counted`);
    } else {
      el('div', 'mode-line', card, 'PRACTICE');
      el('div', 'card-small', card, ONLY_DAILY);
    }
    const st = dl.streak;
    if (st && st.current > 0) {
      const line = el('div', st.milestone ? 'streak streak-milestone' : 'streak', card);
      el('span', 'streak-days', line, `${st.current}-DAY STREAK`);
      if (st.milestone) el('span', 'streak-cheer', line, st.milestone >= 30 ? ' A WHOLE MONTH!' : ' KEEP IT GOING!');
      el('div', 'card-small', card, `Best ${st.best} ${st.best === 1 ? 'day' : 'days'} · rest-day pass ${st.passAvailable ? 'ready' : 'used this week'}`);
    }
    const rk = dl.rank;
    if (rk) {
      const line = el('div', rk.changed ? 'rank rank-up' : 'rank', card);
      el('span', 'rank-name', line, rk.changed ? `PROMOTED: ${rk.rank.toUpperCase()}` : rk.rank.toUpperCase());
      el('div', 'card-small', card, rankNext(rk));
    }
    if (dl.rail) railRows(card, dl.rail);
    if (a.railYou) railYouRows(card, a.railYou);

    const squares = el('div', 'squares', card);
    a.stops.forEach(({ stop, score }, i) => {
      const cell = el('div', 'square-cell', squares);
      const t = score ? score.tier : 'MISS';
      const sq = el('div', `square tier-bg-${t.toLowerCase()}`, cell, TIER_SHORT[t]);
      sq.style.animationDelay = `${i * 120}ms`;
      el('div', 'square-label', cell, stop.nameJa);
      el(
        'div',
        'square-label',
        cell,
        score ? (score.fails.includes('overrun') ? 'OVERRUN' : fmtCm(score.offsetCm)) : '-',
      );
    });

    if (a.nearMisses.length) {
      const nm = el('div', 'near-misses', card);
      for (const line of a.nearMisses) el('div', 'card-compare near-miss-line', nm, line);
    }

    if (dl.nudge) {
      // Learn in practice, not on the daily run: a way straight back to each stop without a stamp.
      const missed = a.stops.map((x, i) => ({ ...x, i })).filter((x) => !x.score?.level);
      if (missed.length) {
        const box = el('div', 'nudge', card);
        for (const m of missed.slice(0, 3)) {
          const b = el('button', 'btn-small nudge-btn', box, `Practice ${m.stop.name} \u2192`);
          b.addEventListener('click', () => this.h.onPracticeStop(m.i));
        }
        el('div', 'card-small', box, 'No stamp there yet: practice it, it never costs your daily run.');
      }
    }

    const totalRow = el('div', 'run-total-row', card);
    const total = el('div', 'run-total', totalRow);
    const grade = el('div', `grade grade-${a.grade.toLowerCase()} hidden`, totalRow, a.grade);
    // The maths behind the total, folded away: one tap opens it.
    const toggle = el('button', 'details-toggle', card, `HOW IT ADDS UP (PEAK ×${a.peakMult}) \u25B8`);
    const details = el('div', 'score-details hidden', card);
    a.run.perStop.forEach((p, i) => {
      el('div', 'card-small', details, `STOP ${i + 1}  ${p.points} ×${p.mult} = ${p.total}`);
    });
    toggle.addEventListener('click', () => {
      const open = details.classList.toggle('hidden') === false;
      toggle.textContent = `HOW IT ADDS UP (PEAK ×${a.peakMult}) ${open ? '\u25BE' : '\u25B8'}`;
    });
    this.countUp(total, a.run.total, 1200, (v) => String(Math.round(v)));
    // The grade stamp lands last, after the squares, the count and the lines.
    this.later(1700, () => {
      grade.classList.remove('hidden');
      restart(grade, 'grade-land');
      if (a.grade === 'S') this.h.sfx.gradeS();
      else this.h.sfx.stampThud();
    });
    if (a.compare?.newBest) {
      const nb = el('div', 'card-best', card);
      el('div', 'card-best-word', nb, 'NEW BEST RUN!');
      if (a.compare.improvement) el('div', '', nb, a.compare.improvement);
    } else if (a.compare?.line) {
      el('div', a.compare.kind === 'off' ? 'card-small' : 'card-compare', card, a.compare.line);
    }

    const minor = el('div', 'buttons-minor', card);
    el('button', 'btn-small', minor, 'LEADERBOARD').addEventListener('click', () => this.h.onLeaderboard());
    el('button', 'btn-small', minor, 'STAMP BOOK').addEventListener('click', () =>
      this.h.onStampBook(),
    );
    el('button', 'btn-small', minor, dl.shareLabel).addEventListener('click', () => this.h.onShare());
    const race = a.race;
    if (race) {
      const name = (a.stops[race.index]?.stop.name ?? '').toUpperCase();
      const label = race.rival ? `RACE u/${race.rival} AT ${name} \u2192` : `RACE YOUR GHOST AT ${name} \u2192`;
      el('button', 'btn-small race-btn', card, label).addEventListener('click', () => this.h.onRaceGhost(race.index));
    }
    if (a.nextTrain) {
      // Tomorrow's train, and the way to be there for it.
      const row = el('div', 'next-row', card);
      el('div', 'card-small next-train', row, `NEXT TRAIN IN ${a.nextTrain}`);
      const sub = this.h.joinName();
      if (sub) {
        const join = el('button', 'btn-small join-btn', row, `JOIN r/${sub}`);
        join.addEventListener('click', () => {
          join.disabled = true;
          void this.h.onJoin().then((ok) => {
            join.textContent = ok ? 'JOINED \u2713' : `JOIN r/${sub}`;
            join.disabled = ok;
          });
        });
      }
    }
    el('button', 'btn btn-primary', card, 'PLAY AGAIN').addEventListener('click', () =>
      this.h.onRunAgain(),
    );
    r.classList.remove('hidden');
    r.scrollTop = 0;
  }

  /** Stamp book over the run result: each station's level (ghost, ink, silver, gold); tap one for
   * what its next level needs. */
  showStampBook(
    title: string,
    entries: { nameJa: string; name: string; url: string; stamp: StampEntry | undefined }[],
  ): void {
    this.book?.remove();
    const book = el('div', 'book', this.result);
    this.book = book;
    const card = el('div', 'card', book);
    const got = entries.filter((e) => e.stamp).length;
    const gold = entries.filter((e) => e.stamp?.level === 'gold').length;
    el('div', 'card-head', card, `STAMP BOOK  ${title}  ${got}/${entries.length}  GOLD ${gold}`);
    const detail = el('div', 'book-detail', card, 'Tap a stamp to see what its next level needs.');
    const grid = el('div', 'book-grid', card);
    let picked: HTMLElement | null = null;
    for (const e of entries) {
      const lvl = e.stamp?.level ?? 'ghost';
      const cell = el('button', `book-cell book-${lvl}`, grid);
      setStampImage(el('img', 'book-img', cell), e.url, e.stamp?.level ?? null);
      el('div', 'book-name', cell, e.nameJa);
      el('div', 'book-sub', cell, e.name);
      el('div', 'book-level', cell, e.stamp ? LEVEL_NAME[e.stamp.level] : '');
      cell.addEventListener('click', () => {
        picked?.classList.remove('book-picked');
        cell.classList.add('book-picked');
        picked = cell;
        detail.textContent = `${e.nameJa} ${e.name}: ${stampDetail(e.stamp)}`;
      });
    }
    const L = RULES.levels;
    el(
      'div',
      'card-small',
      card,
      `DAILY RUN ONLY · INK ${L.ink.cm} cm, ≤ +${L.ink.lateS} s · SILVER ${L.silver.cm} cm, ±${L.silver.lateS} s · GOLD ${L.gold.cm} cm, ±${L.gold.lateS} s`,
    );
    const back = el('button', 'btn btn-primary', card, 'BACK');
    back.addEventListener('click', () => this.closeStampBook());
  }

  /**
   * How to play: a paper card over the dimmed scene with two lines, a looping mini train that
   * slides to a stop with its orange door on the orange mark, and one big button.
   */
  /** Take away the loading screen (the run is ready). */
  private hideBoot(): void {
    document.querySelector('.boot-cover')?.remove();
  }

  showIntro(button: string, onStart: () => void): void {
    this.hideBoot();
    this.hideIntro();
    const wrap = el('div', 'intro', document.getElementById('app') ?? document.body);
    const card = el('div', 'card intro-card', wrap);
    const title = el('div', 'intro-title', card);
    el('span', '', title, 'Tomare! ');
    el('span', 'intro-ja', title, '止まれ');
    el('div', 'intro-line', card, 'Stop the orange door on the orange mark.');
    el('div', 'intro-how', card, 'Drag the lever on the right down to brake, then ease off as you arrive.');

    const demo = el('div', 'howto-row', card);
    const anim = el('div', 'howto', demo);
    // The lever beside it, braking in step with the train: N, a firm notch, easing off to B1.
    const lever = el('div', 'howto-lever', demo);
    for (let i = 0; i < 5; i++) el('i', '', lever);
    el('div', 'howto-handle', lever);
    const train = el('div', 'howto-train', anim);
    const img = (cls: string, file: string, parent: HTMLElement) => {
      const i = el('img', cls, parent);
      i.src = assetUrl(file);
      i.alt = '';
      return i;
    };
    img('howto-rear', 'train-car.png', train);
    img('howto-lead', 'train-lead-car.png', train);
    img('howto-door', 'door-marker.png', train);
    const plat = el('div', 'howto-platform', anim);
    plat.style.backgroundImage = `url(${assetUrl(`${themedKey('platform', 'day')}.png`)})`;
    img('howto-mark', 'stop-mark.png', anim);

    const start = () => {
      this.hideIntro();
      onStart();
    };
    const btn = el('button', 'btn btn-primary intro-start', card, button);
    btn.addEventListener('click', start);
    this.intro = { el: wrap, start };
  }

  get introOpen(): boolean {
    return this.intro !== null;
  }

  /** Enter / Space on the card = the button. */
  pressIntro(): void {
    this.intro?.start();
  }

  hideIntro(): void {
    this.intro?.el.remove();
    this.intro = null;
  }

  /** Today's top 10 and your rank, over everything else. null = loading. */
  showLeaderboard(lb: Leaderboard | null | 'offline'): void {
    this.hideBoot();
    this.closeLeaderboard();
    const wrap = el('div', 'book lb', document.getElementById('app') ?? document.body);
    this.lb = wrap;
    const card = el('div', 'card', wrap);
    el('div', 'card-head', card, lb && lb !== 'offline' ? `TODAY'S LEADERBOARD  #${lb.number}` : "TODAY'S LEADERBOARD");
    if (lb === null) el('div', 'card-small', card, 'LOADING…');
    else if (lb === 'offline') el('div', 'card-small', card, 'The leaderboard needs a connection.');
    else {
      const table = el('div', 'lb-table', card);
      const addRow = (r: Leaderboard['top'][number], you: boolean) => {
        const tr = el('div', you ? 'lb-row lb-you' : 'lb-row', table);
        el('span', 'lb-rank', tr, `${r.rank}`);
        if (r.comment) {
          // Shared today: the name opens their scorecard comment.
          const url = r.comment;
          const a = el('button', 'lb-name lb-link', tr, r.username);
          a.title = `u/${r.username}'s scorecard`;
          a.addEventListener('click', () => this.h.onOpenComment(url));
        } else el('span', 'lb-name', tr, r.username);
        el('span', 'lb-total', tr, String(r.total));
        el('span', `lb-grade grade-${r.grade.toLowerCase()}`, tr, r.grade);
      };
      if (lb.top.length === 0) el('div', 'card-small', card, 'No finished runs yet today. Be the first!');
      for (const r of lb.top) addRow(r, lb.you?.username === r.username);
      if (lb.you && !lb.top.some((r) => r.username === lb.you?.username)) {
        el('div', 'lb-gap', table, '⋮');
        addRow(lb.you, true);
      }
      el(
        'div',
        'card-small',
        card,
        lb.you ? `You are #${lb.you.rank} of ${lb.players}` : `${lb.players} finished today. Finish the daily run to get on it.`,
      );
      if ([...lb.top, ...(lb.you ? [lb.you] : [])].some((r) => r.comment)) {
        el('div', 'card-small', card, 'Underlined names shared their scorecard: tap to open the comment.');
      }
    }
    el('button', 'btn btn-primary', card, 'BACK').addEventListener('click', () => this.closeLeaderboard());
  }

  /** Drivers on shift now: the LED board's row and the run card's railway row, live. */
  setOnShift(n: number): void {
    onShiftNow = Math.max(0, Math.round(n));
    this.shiftRow.classList.remove('hidden');
    this.shiftCount.textContent = String(onShiftNow);
    for (const e of document.querySelectorAll<HTMLElement>('.on-shift-row')) {
      e.textContent = shiftText(onShiftNow);
      e.classList.remove('hidden');
    }
  }

  get leaderboardOpen(): boolean {
    return this.lb !== null;
  }

  closeLeaderboard(): void {
    this.lb?.remove();
    this.lb = null;
  }

  get stampBookOpen(): boolean {
    return this.book !== null;
  }

  closeStampBook(): void {
    this.book?.remove();
    this.book = null;
  }

  /** The card repeats the tier and cm, so the payoff texts over the scene go. */
  private clearPayoff(): void {
    for (const e of [this.tierEl, this.offset, this.banner, this.call, this.best, this.verdict]) e.classList.add('hidden');
  }

  reset(): void {
    this.closeStampBook();
    this.hideIntro();
    for (const t of this.timeouts) window.clearTimeout(t);
    for (const f of this.frames) window.cancelAnimationFrame(f);
    this.timeouts = [];
    this.frames = [];
    for (const e of [
      this.verdict,
      this.tierEl,
      this.offset,
      this.banner,
      this.result,
      this.board,
      this.call,
      this.best,
    ]) {
      e.classList.add('hidden');
    }
    this.offset.classList.remove('squash');
    this.flashEl.classList.remove('flash-on');
    this.setNotch(0);
  }
}

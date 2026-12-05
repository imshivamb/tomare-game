import * as Phaser from 'phaser';
import { Scene } from 'phaser';
import { runGrade, type RunComparison } from '../../shared/progress';
import { clampNotch, NOTCH_EB, NOTCH_LABELS, notchDecelMps2, type Notch } from '../../shared/sim/notches';
import { DT, KMH, RUNAWAY_PAST_MARK_M } from '../../shared/sim/params';
import { InputRecorder, LogPlayer } from '../../shared/sim/replay';
import { keepsStreak, multipliers, scoreStop, type StopScore } from '../../shared/sim/score';
import { initialState, isFinished, predictStop, speedKmh, step, type SimState } from '../../shared/sim/sim';
import { MODIFIERS, type Stop } from '../../shared/sim/stop';
import {
  FILL,
  FX,
  LANDMARK_FOCUS_X,
  LAYOUT,
  stampUrl,
  PARALLAX,
  SPRITES,
  TEXT,
  THEMED,
  landmarkKey,
  themedKey,
  type Theme,
} from '../art';
import type { Sound } from '../audio';
import type { Layout } from '../game';
import { fmtWait, isNightHour, msToNextTrain, nextDailyIndex, railShare, type SubmitResponse } from '../../shared/daily';
import { levelLines, nearMissLines, stopVerdict } from '../../shared/stamps';
import { PALETTE } from '../../shared/theme';
import { BOARD, layoutBoard } from '../station-board';
import { markIntroSeenOnServer, submitStop } from '../daily';
import { hintSeen, lightOverride, markHintSeen } from '../hints';
import type { RunState } from '../run';
import { boardNeighbours, station } from '../../shared/stations';
import { fmtCm, fmtS, nearMissText, type Hud } from '../ui';
import { Confetti, Crew, Rain, Sparks, Straps } from './fx';
import { journey } from '../journey';

/** Presentation tuning (never affects the sim or the score). */
const CAM = {
  /** Below this speed the camera closes in, the background dims, screech and clock come up. */
  closeKmh: 15,
  /** Zoom on top of the pixel scale: 1 at speed (never less), 2 close, photo finish after. */
  closeZoom: 2,
  /** Snap 1x → 2x below closeKmh (no fractional in-between zoom, so no shimmer). */
  snapClose: true,
  photoZoomPortrait: 3,
  photoZoomLandscape: 2,
  /** At speed the camera centres the lead car; wider views also look ahead by this share. */
  lookAhead: 0.35,
  /** The platform edge sits this far down the screen (0 = top, 1 = bottom)… */
  platformAt: 0.57,
  /** …and higher on the result cards (zoomed back out), so the station shows above the card. */
  resultPlatformAt: 0.36,
  resultPlatformAtLandscape: 0.66,
  dimMax: 0.3,
  overrunShake: 0.012,
};
const GUIDE = {
  /** Fully visible beyond this distance to the mark… */
  fullM: 80,
  /** …and gone at this distance. */
  goneM: 60,
  /** Half-width of the predicted stop zone, m. */
  halfM: 8,
  /** Re-predict every N ticks (and on every lever change). */
  everyTicks: 6,
};
const BOARD_MS = 1000;
/** The caution signal stands this far ahead of the judged door's start, m: in view from the first frame on a 360 px phone. */
const CAUTION_SIGNAL_M = 16;
/** Test hook: `?autopilot` drives the ideal log through the normal lever path. */
const PARAMS = new URLSearchParams(window.location.search);
const AUTOPILOT = PARAMS.has('autopilot');
/** `?autopilot=<ticks>`: the ideal drive shifted by that many ticks (a near miss on demand). */
const AUTOPILOT_SHIFT = Math.trunc(Number(PARAMS.get('autopilot')) || 0);
const TEST_HOOKS = AUTOPILOT || PARAMS.has('test');
/** Preview hook: `?theme=night` (or day/rain) forces the look of every stop. */
const THEME_OVERRIDE: Theme | null = ((v) => (v === 'day' || v === 'rain' || v === 'night' ? v : null))(
  PARAMS.get('theme'),
);

/** Signed metres for the guide line: "4.4 m past" / "8 m short". */
function fmtM(m: number): string {
  const a = Math.abs(m);
  const v = a < 10 ? a.toFixed(1) : String(Math.round(a));
  return a < 0.5 ? 'on the mark' : m > 0 ? `${v} m past` : `${v} m short`;
}

type Phase = 'intro' | 'board' | 'drive' | 'payoff' | 'result' | 'run';

export class Drive extends Scene {
  private hud!: Hud;
  private layout: Layout = { k: 1, artW: 480, artH: 270, portrait: false };

  private stop!: Stop;
  private theme: Theme = 'day';
  private s!: SimState;
  private prev!: SimState;
  private lever: Notch = 0;
  private recorder!: InputRecorder;
  private acc = 0;
  private phase: Phase = 'board';
  private zoom = 1;
  private platformAt = CAM.platformAt;
  private tension = 0;
  private lastSecond = 0;
  private overrunShown = false;
  private lastRunCompare: RunComparison | null = null;
  /** Whether this attempt counts for the daily run, and the server's answer once submitted. */
  private mode: ReturnType<RunState['mode']> = 'offline';
  private submitP: Promise<SubmitResponse | null> | null = null;
  private attemptId = 0;
  /** Show the how-to-play card before the first departure (set by game.ts). */
  introPending = false;

  /** Pace ghost (ideal drive) and "your best" ghost, both from the 2nd attempt on; rivals (other
   * players' best drives today, `name` set) on the daily run and, as picked, in practice. */
  private ghosts: { player: LogPlayer; img: Phaser.GameObjects.Container; name?: string }[] = [];
  /** Practice: which rival to race. -1 = all of them, -2 = none, i = rival i. */
  private rivalPick = -1;

  private guidePredM: number | null = null;
  private guideDirty = true;
  private guideAt60: { notch: Notch; posM: number | null } | null = null;

  private train!: Phaser.GameObjects.Container;
  private straps!: Straps;
  private crew!: Crew;
  private sparks!: Sparks;
  private confetti!: Confetti;
  private dim!: Phaser.GameObjects.Rectangle;
  private attendant!: Phaser.GameObjects.Image;
  /** First approach ever: a bouncing arrow over the stop mark. */
  private markHint: Phaser.GameObjects.Image | null = null;
  private markX = 0;
  private layers: { obj: Phaser.GameObjects.TileSprite | Phaser.GameObjects.Image; f: number; baseX: number }[] = [];
  private poles: Phaser.GameObjects.Image[] = [];
  private rain: Rain | null = null;

  constructor(
    private readonly sfx: Sound,
    private readonly run: RunState,
  ) {
    super('Drive');
  }

  attachHud(hud: Hud): void {
    this.hud = hud;
  }

  setLayout(l: Layout): void {
    this.layout = l;
  }

  // ---- input (from the HTML lever and the keyboard) ----

  setLever(n: Notch): void {
    if ((this.phase !== 'drive' && this.phase !== 'board') || n === this.lever) return;
    this.lever = n;
    this.guideDirty = true;
    if (n > 0 && this.mode === 'daily') journey.start();
    if (n > 0 && !hintSeen('lever')) {
      markHintSeen('lever');
      this.hud.showLeverHint(false);
    }
    this.sfx.clack();
    navigator.vibrate?.(10);
    this.hud.setNotch(n);
  }

  nudgeLever(delta: number): void {
    this.setLever(clampNotch(this.lever + delta));
  }

  /** Space: emergency brake while driving, "next" on a result card. */
  emergency(): void {
    if (this.phase === 'result' || this.phase === 'run') this.advance();
    else this.setLever(NOTCH_EB);
  }

  retryStop(): void {
    this.scene.restart();
  }

  /** Enter on a result card: next stop → run result → play again. */
  advance(): void {
    if (this.phase === 'run') this.runAgain();
    else if (this.phase === 'result') {
      if (this.run.isLast) this.showRunResult();
      else this.nextStop();
    }
  }

  nextStop(): void {
    if (this.run.isLast) return;
    this.run.next();
    this.scene.restart();
  }

  runAgain(): void {
    this.run.restart();
    this.scene.restart();
  }

  showRunResult(): void {
    this.phase = 'run';
    this.pullBack();
    const total = this.run.total();
    const streak = this.run.streakResult;
    if (streak?.milestone) {
      // A small celebration at 3, 7 and 30 days.
      this.confetti.burst(this.mToX(this.stop.markM), LAYOUT.trainY - 20);
      this.time.delayedCall(1900, () => this.sfx.newBest());
    }
    this.hud.showRunResult({
      title: this.run.route ? `#${this.run.route.number}  YAMANOTE` : 'YAMANOTE',
      daily: {
        counted: this.run.countedThisRun.filter(Boolean).length,
        leaderboardTotal: this.run.leaderboardTotal,
        streak: streak ?? (this.run.daily ? { ...this.run.daily.streak, milestone: null } : null),
        rail: this.run.railResult ?? (this.run.daily && !this.run.daily.departed ? this.run.daily.rail : null),
        rank: this.run.rankResult ?? (this.run.daily?.rank ? { ...this.run.daily.rank, changed: false } : null),
        shareLabel: this.run.canShare ? 'SHARE SCORECARD' : 'COPY SCORECARD',
        nudge: this.run.firstTimer,
      },
      stops: this.run.results.map((score, i) => ({ stop: this.run.stop(i), score })),
      nearMisses: nearMissLines(
        this.run.results.map((score, i) => ({ name: this.run.stop(i).name, score })),
        this.run.countedThisRun.some(Boolean),
      ),
      railYou: this.railYou(),
      // Today's post only: an old post's day has gone.
      nextTrain: this.run.daily?.departed ? null : fmtWait(msToNextTrain(Date.now())),
      race: this.run.raceTarget(),
      run: total,
      peakMult: this.run.peakMult(),
      grade: runGrade(total.total, this.run.count),
      compare: this.lastRunCompare,
    });
    if (this.lastRunCompare?.newBest) this.sfx.newBest();
  }

  /** Your finished daily run's share of today's railway (it is already in the numbers). */
  private railYou() {
    const d = this.run.daily;
    const rail = this.run.railResult ?? d?.rail;
    if (!d || d.departed || !d.username || !rail || nextDailyIndex(d.stops) !== null) return null;
    return railShare(rail, d.stops);
  }

  /** The run card's "race a ghost": practise that stop with the ghosts on from the first try. */
  raceGhost(i: number): void {
    this.rivalPick = -1;
    this.run.attempts[i] = Math.max(1, this.run.attempts[i] ?? 0);
    this.practiceStop(i);
  }

  // ---- scene ----

  create() {
    this.stop = this.run.stop();
    this.theme = this.lighting();
    this.mode = this.run.mode();
    this.submitP = null;
    this.attemptId++;
    this.s = initialState(this.stop.conditions);
    this.prev = this.s;
    this.lever = 0;
    this.recorder = new InputRecorder();
    this.acc = 0;
    this.zoom = 1;
    this.platformAt = CAM.platformAt;
    this.tension = 0;
    this.lastSecond = 0;
    this.overrunShown = false;
    this.guidePredM = null;
    this.guideDirty = true;
    this.guideAt60 = null;
    this.lastRunCompare = null;

    this.buildWorld();

    // Ghosts on retries only (never on the first attempt): the pace ghost runs the ideal drive,
    // the "your best" ghost (tinted) replays your own best drive at this stop.
    this.ghosts = [];
    if ((this.run.attempts[this.run.index] ?? 0) > 0) {
      const c = this.stop.conditions;
      this.ghosts.push({
        player: new LogPlayer(this.stop.idealLog, c),
        img: this.makeTrain(0.4, LAYOUT.trainY + LAYOUT.ghostDy, 1.8),
      });
      const best = this.run.bestAt();
      if (best) {
        const img = this.makeTrain(0.5, LAYOUT.trainY + LAYOUT.ghostDy * 2, 1.7);
        for (const o of img.list) if (o instanceof Phaser.GameObjects.Image) o.setTint(FX.bestGhost);
        this.ghosts.push({ player: new LogPlayer(best.log, c), img });
      }
    }
    // Rivals: today's best drives by other players, faint and warm-tinted, names over them.
    const rivals = this.run.rivals();
    const racing =
      this.mode === 'daily' || this.rivalPick === -1
        ? rivals
        : this.rivalPick === -2
          ? []
          : rivals.slice(this.rivalPick, this.rivalPick + 1);
    for (const r of racing) {
      const img = this.makeTrain(0.3, LAYOUT.trainY + LAYOUT.ghostDy, 1.75);
      for (const o of img.list) if (o instanceof Phaser.GameObjects.Image) o.setTint(FX.rivalGhost);
      this.ghosts.push({ player: new LogPlayer(r.log, this.stop.conditions), img, name: r.username });
    }

    this.hud.reset();
    this.hud.setRivalTags(this.ghosts.flatMap((g) => (g.name ? [g.name] : [])));
    this.hud.setRivalChip(this.mode !== 'daily' && rivals.length > 0 ? this.rivalLabel() : null);
    this.hud.showLeverHint(!hintSeen('lever'));
    const mult = this.run.multFor();
    this.hud.setRun({
      stopIndex: this.run.index,
      tiers: this.run.results.map((r, i) => (r && i < this.run.index ? r.tier : null)),
      mult,
      total: this.run.banked(),
      stake: this.run.isLast,
    });
    this.hud.setMode(this.mode);
    this.hud.setStation(this.stop);
    if (this.introPending) {
      // The train waits at the approach until START.
      this.phase = 'intro';
      this.hud.showIntro('START', () => {
        this.introPending = false;
        markHintSeen('intro');
        markIntroSeenOnServer();
        this.depart();
      });
    } else {
      this.depart();
    }

    this.placeCamera(0);
  }

  /** Station board for a second, then the drive. */
  private depart(): void {
    const mult = this.run.multFor();
    this.hud.showBoard(
      this.stop,
      MODIFIERS[this.stop.modifier],
      this.run.index,
      this.run.count,
      this.run.isLast ? mult : 1,
      this.mode,
      this.run.route?.bonusStop === this.run.index,
      boardNeighbours(this.run.route?.stops.map((d) => d.id) ?? [this.stop.id], this.run.index),
    );
    this.phase = 'board';
    this.time.delayedCall(BOARD_MS, () => {
      if (this.phase !== 'board') return;
      this.hud.hideBoard();
      this.phase = 'drive';
    });
  }

  /** The "?" button: the how-to-play card; a run in progress pauses under it. */
  openHelp(): void {
    if (this.phase === 'intro' || this.hud.introOpen) return;
    const prev = this.phase;
    const live = prev === 'board' || prev === 'drive';
    if (live) this.phase = 'intro';
    this.hud.showIntro(live ? 'CONTINUE' : 'BACK', () => {
      if (!live) return;
      this.hud.hideBoard();
      this.acc = 0;
      this.phase = 'drive';
    });
  }

  private mToX(m: number): number {
    return m * LAYOUT.pxPerM;
  }

  private makeTrain(alpha: number, y: number, depth: number): Phaser.GameObjects.Container {
    const L = LAYOUT;
    const lead = this.add.image(-L.judgedDoorX, 0, SPRITES.trainLead.key).setOrigin(0, 0);
    const rear = this.add
      .image(-L.judgedDoorX - L.carW - L.carGap, 0, SPRITES.trainCar.key)
      .setOrigin(0, 0);
    return this.add.container(0, y, [rear, lead]).setDepth(depth).setAlpha(alpha);
  }

  private buildWorld(): void {
    const L = LAYOUT;
    const st = this.stop;
    const t = this.theme;
    const x0 = this.mToX(-60);
    const x1 = this.mToX(st.markM + RUNAWAY_PAST_MARK_M + 80);
    const w = x1 - x0;
    const markX = Math.round(this.mToX(st.markM));
    this.markX = markX;
    this.layers = [];
    const tiles = (y: number, h: number, base: string, f: number, depth: number) => {
      const o = this.add.tileSprite(x0, y, w, h, themedKey(base, t)).setOrigin(0, 0).setDepth(depth);
      if (f !== 1) this.layers.push({ obj: o, f, baseX: 0 });
      return o;
    };

    // Layer 1: sky bands and the far skyline (0.05). Layer 2: mid city and the landmark (0.25).
    this.add.rectangle(x0, -L.skyTop - 1000, w, 1000, FILL[t].skyTop).setOrigin(0, 0);
    tiles(-L.skyTop, L.skyTop + L.skyH, THEMED.sky, PARALLAX.sky, 0);
    tiles(L.farY, L.farH, THEMED.far, PARALLAX.far, 0.1);
    tiles(L.midY, L.midH, THEMED.mid, PARALLAX.mid, 0.2);
    const info = station(st.id);
    const art = info?.landmark.art;
    if (art) {
      const baseX = markX + 16 - LANDMARK_FOCUS_X;
      const img = this.add.image(baseX, 0, landmarkKey(art, t)).setOrigin(0, 0).setDepth(0.3);
      this.layers.push({ obj: img, f: PARALLAX.mid, baseX });
    }
    tiles(L.trackbedY, 36, THEMED.trackbed, 1, 0.5);
    tiles(L.nearY, L.faceH, THEMED.ground, 1, 1);

    // Layer 5 (1.6): near rails, the second track, the wall and fence; then plain ground below.
    tiles(L.fgY, L.fgH, THEMED.fg, PARALLAX.fg, 3.2);
    this.add
      .rectangle(x0, L.fgY + L.fgH, w, 1000, FILL[t].ground)
      .setOrigin(0, 0)
      .setDepth(3.2);

    // Tension dim: over sky and city, under the station, the train and the platform.
    this.dim = this.add
      .rectangle(x0, -L.skyTop - 1000, w, 1000 + L.skyTop + L.fgY, FX.dim, 1)
      .setOrigin(0, 0)
      .setDepth(1.5)
      .setAlpha(0);

    // Layer 3, the station: platform, canopy with lamps, pillars, the hanging name board.
    // Rear end at platformStartM; front end where the nose sits when the judged door is at
    // platformEndM (so "door past the overrun limit" = "nose off the platform").
    const pStart = Math.round(this.mToX(st.platformStartM));
    const pEnd = Math.round(this.mToX(st.platformEndM) + (L.carW - L.judgedDoorX));
    this.add
      .tileSprite(pStart, L.nearY, pEnd - pStart, L.faceH, themedKey(THEMED.platform, t))
      .setOrigin(0, 0)
      .setDepth(3);
    const endKey = themedKey(THEMED.platformEnd, t);
    this.add.image(pStart - 8, L.nearY, endKey).setOrigin(0, 0).setDepth(3);
    this.add.image(pEnd, L.nearY, endKey).setOrigin(0, 0).setFlipX(true).setDepth(3);
    this.add
      .tileSprite(pStart, L.canopyY, pEnd - pStart, L.canopyH, themedKey(THEMED.canopy, t))
      .setOrigin(0, 0)
      .setDepth(1.6);
    // Pillars every 96 px on the tile seams, never in front of the judged door at the mark.
    for (let x = pStart + 48; x < pEnd - 8; x += 96) {
      if (Math.abs(x + 2 - markX) < 16) continue;
      this.add.image(x, L.pillarY, themedKey(THEMED.pillar, t)).setOrigin(0, 0).setDepth(2.6);
    }
    // The name board hangs from the canopy about 100 px behind the mark, centred between two pillars
    // and in front of them (long names make it wider than the gap).
    const boardMid = pStart + 96 + 96 * Math.round((markX - 100 - pStart - 96) / 96) + 2;
    const board = this.stationBoard(st.nameJa, st.name);
    this.add
      .image(boardMid - board.w / 2, BOARD.bottomY - board.h, board.key)
      .setOrigin(0, 0)
      .setDepth(2.65);

    this.add
      .image(markX - L.stopMarkFootX, L.stopMarkY, SPRITES.stopMark.key)
      .setOrigin(0, 0)
      .setDepth(4);
    this.markHint = null;
    if (!hintSeen('mark')) {
      this.markHint = this.add
        .image(markX, L.stopMarkY - 3, SPRITES.hintArrow.key)
        .setOrigin(0.5, 1)
        .setDepth(6);
      this.tweens.add({
        targets: this.markHint,
        y: L.stopMarkY - 9,
        duration: 320,
        yoyo: true,
        repeat: -1,
        ease: 'Quad.easeOut',
      });
    }

    // Attendant a few metres past the mark, facing it (sprite faces right; flip to face left).
    this.attendant = this.add
      .image(markX + L.attendantDx, L.feetY, SPRITES.attendantStand.key)
      .setOrigin(0.5, 1)
      .setFlipX(true)
      .setDepth(5);

    this.crew = new Crew(this, markX, info?.crowd ?? []);
    this.sparks = new Sparks(this);
    this.confetti = new Confetti(this);
    this.rain = t === 'rain' ? new Rain(this) : null;

    // Catenary poles whip past in front of everything (1.6), placed clear of the mark at the stop.
    this.poles = [];
    for (let x = markX - 110 - 220 * 12; x < markX + 220 * 8; x += 220) {
      const pole = this.add.image(x - 15, L.poleY, themedKey(THEMED.pole, t)).setOrigin(0, 0).setDepth(6.5);
      this.layers.push({ obj: pole, f: PARALLAX.fg, baseX: x - 15 });
      this.poles.push(pole);
    }

    if (st.caution) this.cautionSignal(Math.round(this.mToX(CAUTION_SIGNAL_M)));

    this.train = this.makeTrain(1, L.trainY, 2);
    const cars = this.train.list.filter(
      (o): o is Phaser.GameObjects.Image => o instanceof Phaser.GameObjects.Image,
    );
    this.straps = new Straps(this, cars, this.train);
    // The judged door gets a small pointer in the mark's orange.
    this.train.add(this.add.image(0, -1, SPRITES.doorMarker.key).setOrigin(0.5, 1));
  }

  /** A trackside signal showing one yellow lamp (caution), behind the train, in sight at the start. */
  private cautionSignal(x: number): void {
    const L = LAYOUT;
    const g = this.add.graphics().setDepth(1.65); // over the canopy (1.6), under the train (2)
    const headY = L.trackbedY - 64;
    g.fillStyle(FX.signalPost).fillRect(x - 1, headY + 20, 3, L.trackbedY - headY - 20);
    g.fillStyle(FX.signalHead).fillRect(x - 5, headY, 11, 21);
    // A soft glow round the lit lamp so it reads at a glance.
    g.fillStyle(FX.signalLit, 0.25).fillRect(x - 4, headY + 1, 9, 9);
    g.fillStyle(FX.signalLit).fillRect(x - 2, headY + 3, 5, 5);
    g.fillStyle(FX.signalOff).fillRect(x - 2, headY + 12, 5, 5);
  }

  /** The station's name board as one canvas texture: frame, paper and band in palette colours, and
   * the name in DotGothic16 at 16 px with hard alpha (no anti-aliased edges). Layout: station-board.ts. */
  private stationBoard(nameJa: string, name: string): { key: string; w: number; h: number } {
    const font = `${BOARD.fontPx}px "DotGothic16"`;
    const probe = document.createElement('canvas').getContext('2d');
    if (probe) probe.font = font;
    const b = layoutBoard(nameJa, name, (s) => (probe ? probe.measureText(s).width : s.length * 8));
    const key = `board-${nameJa}-${name}-${b.w}x${b.h}`;
    if (this.textures.exists(key)) return { key, w: b.w, h: b.h };
    const tex = this.textures.createCanvas(key, b.w, b.h);
    if (!tex) return { key: '__MISSING', w: b.w, h: b.h };
    const ctx = tex.getContext();
    const fill = (c: string, x: number, y: number, w: number, h: number) => {
      ctx.fillStyle = c;
      ctx.fillRect(x, y, w, h);
    };
    const B = BOARD;
    fill(PALETTE['ink-700'], 8, 0, 1, B.hooks);
    fill(PALETTE['ink-700'], b.w - 9, 0, 1, B.hooks);
    fill(PALETTE['ink-700'], 0, B.hooks, b.w, b.h - B.hooks);
    fill(PALETTE['paper-100'], b.paper.x, b.paper.y, b.paper.w, b.paper.h);
    fill(PALETTE['yamanote-500'], b.paper.x, b.stripeY, b.paper.w, B.stripe);
    // Text on its own transparent canvas first, so the alpha threshold leaves only whole pixels.
    const tc = document.createElement('canvas');
    tc.width = b.w;
    tc.height = b.h;
    const t = tc.getContext('2d');
    if (t) {
      t.font = font;
      t.textBaseline = 'alphabetic';
      t.fillStyle = TEXT.board;
      for (const l of b.lines) t.fillText(l.text, l.x, l.y + B.baseline);
      const img = t.getImageData(0, 0, b.w, b.h);
      const a = img.data;
      for (let i = 3; i < a.length; i += 4) a[i] = (a[i] ?? 0) >= 110 ? 255 : 0;
      t.putImageData(img, 0, 0);
      ctx.drawImage(tc, 0, 0);
    }
    tex.refresh();
    return { key, w: b.w, h: b.h };
  }

  /** Parallax: a layer with factor f is offset by (camera − mark)·(1 − f), so at the stop every
   * layer sits where it was placed (landmarks frame the mark) and the camera moves in whole px. */
  private placeParallax(cx: number): void {
    for (const l of this.layers) {
      const d = Math.round((cx - this.markX) * (1 - l.f));
      if (l.obj instanceof Phaser.GameObjects.TileSprite) l.obj.tilePositionX = -d;
      else l.obj.setX(l.baseX + d);
    }
  }

  private placeCamera(dtS: number): void {
    const cam = this.cameras.main;
    cam.setSize(this.scale.width, this.scale.height);
    const doorX = this.trainX();
    const markX = this.mToX(this.stop.markM);
    const settled = this.phase === 'payoff' || this.phase === 'result' || this.phase === 'run';

    if (!settled) {
      // Never below the base pixel scale; close in below 15 km/h (snapped, or eased).
      const close = this.s.stopped || speedKmh(this.s) < CAM.closeKmh;
      const target = close ? CAM.closeZoom : 1;
      if (CAM.snapClose) this.zoom = target;
      else this.zoom += (target - this.zoom) * Math.min(1, dtS * 5);
    }
    cam.setZoom(this.zoom);

    const visW = this.scale.width / this.zoom;
    const visH = this.scale.height / this.zoom;
    const k = settled ? 0 : this.zoom > 1.01 ? 0 : 1;
    // At speed: the lead car centred, wider views look ahead too.
    const leadCentre = doorX - LAYOUT.judgedDoorX + LAYOUT.carW / 2;
    const far = leadCentre + Math.max(0, visW - LAYOUT.carW * 1.2) * CAM.lookAhead;
    // Close: the door and the mark together (clamped so a far-off stop stays on the door).
    const gap = Math.max(-visW * 0.3, Math.min(visW * 0.3, markX - doorX));
    const close = doorX + gap / 2;
    const cx = close + (far - close) * k;
    // Platform edge at ~57% of the screen height.
    const cy = LAYOUT.nearY + (0.5 - this.platformAt) * visH;
    cam.centerOn(Math.round(cx), Math.round(cy));
    this.placeParallax(Math.round(cx));
  }

  /** Judged-door x in art pixels, interpolated between sim ticks for smooth motion. */
  private trainX(): number {
    const a = this.phase === 'drive' ? this.acc / DT : 1;
    return this.mToX(this.prev.posM + (this.s.posM - this.prev.posM) * a);
  }

  override update(_time: number, deltaMs: number) {
    const dtS = Math.min(deltaMs, 100) / 1000;

    // Physics always in real time: no time scaling anywhere.
    if (this.phase === 'drive') {
      this.acc += dtS;
      while (this.acc >= DT) {
        if (AUTOPILOT) {
          const e = this.stop.idealLog.find((ev) => Math.max(0, ev.tick + AUTOPILOT_SHIFT) === this.s.tick);
          if (e) this.setLever(e.notch);
        }
        this.recorder.record(this.s.tick, this.lever);
        this.prev = this.s;
        this.s = step(this.s, this.lever, this.stop.conditions);
        this.stepGhosts();
        this.acc -= DT;
        if (this.s.tick % GUIDE.everyTicks === 0) this.guideDirty = true;
        this.onTick();
        if (isFinished(this.s, this.stop)) {
          this.acc = 0;
          this.prev = this.s;
          this.finish();
          break;
        }
      }
    } else if (this.phase !== 'board' && this.phase !== 'intro' && this.ghosts.some((g) => !g.player.state.stopped)) {
      // Let the ghosts finish their runs after you stop.
      this.acc += dtS;
      while (this.acc >= DT) {
        this.stepGhosts();
        this.acc -= DT;
      }
    }

    const kmh = speedKmh(this.s);
    const raw = this.s.stopped
      ? 1
      : Math.max(0, Math.min(1, (CAM.closeKmh - kmh) / CAM.closeKmh));
    this.tension = raw * raw * (3 - 2 * raw);

    this.train.setX(Math.round(this.trainX()));
    for (const g of this.ghosts) g.img.setX(Math.round(this.mToX(g.player.state.posM)));
    this.placeRivalTags();
    const feltKmhs = this.s.felt / KMH;
    this.straps.update(feltKmhs, dtS);
    this.crew.update(feltKmhs, dtS);
    this.sparks.update(dtS);
    this.confetti.update(dtS);
    const poleAlpha = this.phase === 'drive' || this.phase === 'board' ? 1 - this.tension : 0;
    for (const p of this.poles) p.setAlpha(poleAlpha);
    if (this.s.slipping && !this.s.stopped) {
      for (const car of [-LAYOUT.carW - LAYOUT.carGap, 0]) {
        const wx = LAYOUT.wheelX[Math.floor(Math.random() * LAYOUT.wheelX.length)] ?? 0;
        this.sparks.emit(
          this.train.x - LAYOUT.judgedDoorX + car + wx,
          LAYOUT.trainY + LAYOUT.wheelY,
          3,
        );
      }
    }
    if (this.phase === 'drive') this.dim.setAlpha(CAM.dimMax * this.tension);
    const gAlpha = this.updateGuide();
    this.placeCamera(dtS);
    this.rain?.update(dtS, this.cameras.main.worldView, kmh, this.layout.artW, this.layout.artH);

    const live = this.phase === 'drive';
    if (TEST_HOOKS) {
      // Test hook for the headless checks.
      document.body.dataset.phase = this.phase;
      document.body.dataset.kmh = kmh.toFixed(1);
      document.body.dataset.tomark = (this.stop.markM - this.s.posM).toFixed(1);
    }
    this.sfx.update({
      speedKmh: kmh,
      brake: live ? this.s.felt / notchDecelMps2(NOTCH_EB) : 0,
      tension: live ? this.tension : 0,
      slipping: live && this.s.slipping,
    });
    const guideLine =
      live && gAlpha > 0
        ? this.guidePredM === null
          ? `GUIDE ${NOTCH_LABELS[this.lever]} won't stop: brake more`
          : `GUIDE ${NOTCH_LABELS[this.lever]} stops ${fmtM(this.guidePredM - this.stop.markM)}`
        : null;
    this.hud.setDrive({
      speedKmh: kmh,
      guide: guideLine,
      guideAlpha: gAlpha,
      toMarkM: this.stop.markM - this.s.posM > GUIDE.goneM ? this.stop.markM - this.s.posM : null,
      dueInS: this.stop.timetableS - (this.s.stopTimeS ?? this.s.tick * DT),
      slipping: live && this.s.slipping,
    });

    // Track strip: train (door −33 m … +7 m), platform, mark, guide zone.
    const doorM = this.trainX() / LAYOUT.pxPerM;
    const st = this.stop;
    this.hud.setStrip({
      rangeM: st.platformEndM + 15,
      trainFromM: doorM - (LAYOUT.judgedDoorX + LAYOUT.carW + LAYOUT.carGap) / LAYOUT.pxPerM,
      trainToM: doorM + (LAYOUT.carW - LAYOUT.judgedDoorX) / LAYOUT.pxPerM,
      markM: st.markM,
      platformFromM: st.platformStartM,
      platformToM: st.platformEndM + (LAYOUT.carW - LAYOUT.judgedDoorX) / LAYOUT.pxPerM,
      zone:
        this.guidePredM === null
          ? null
          : { fromM: this.guidePredM - GUIDE.halfM, toM: this.guidePredM + GUIDE.halfM },
      zoneAlpha: live || this.phase === 'board' ? gAlpha : 0,
    });
  }

  /** Rival name tags follow their trains (over the lead car's roof), one row each so they never
   * overlap; only while driving (not under the station board or the cards). */
  private placeRivalTags(): void {
    const show = this.phase === 'drive' || this.phase === 'payoff';
    const w = window.innerWidth; // toScreen gives CSS px
    this.hud.placeRivalTags(
      this.ghosts
        .filter((g) => g.name)
        .map((g, i) => {
          if (!show) return null;
          const p = this.toScreen(g.img.x - 22, g.img.y - 2);
          return p.x < 0 || p.x > w ? null : { x: p.x, y: p.y - i * 22 };
        }),
    );
  }

  /** The practice rival picker: ALL → each rival → OFF → ALL. Applies from the next try. */
  cycleRival(): string {
    const n = this.run.rivals().length;
    this.rivalPick = this.rivalPick === -1 ? (n > 0 ? 0 : -2) : this.rivalPick === -2 ? -1 : this.rivalPick + 1 < n ? this.rivalPick + 1 : -2;
    return this.rivalLabel();
  }

  private rivalLabel(): string {
    if (this.rivalPick === -1) return 'ALL';
    if (this.rivalPick === -2) return 'OFF';
    return (this.run.rivals()[this.rivalPick]?.username ?? 'ALL').toUpperCase();
  }

  /** The run card's "Practice this stop →": that stop, in practice, now. */
  practiceStop(i: number): void {
    this.run.restart();
    this.run.index = Math.max(0, Math.min(this.run.count - 1, i));
    this.scene.restart();
  }

  private stepGhosts(): void {
    for (const g of this.ghosts) if (!g.player.state.stopped) g.player.step();
  }

  /** Per-tick presentation hooks: ticking clock, live overrun. */
  private onTick(): void {
    // Ticking clock once the tension is on: one tick per simulated second.
    const sec = Math.floor(this.s.tick * DT);
    if (sec !== this.lastSecond) {
      this.lastSecond = sec;
      if (this.tension > 0.05 && !this.s.stopped) this.sfx.clockTick(sec % 2 === 1);
    }
    if (!this.overrunShown && this.s.posM > this.stop.platformEndM) {
      this.overrunShown = true;
      this.attendant.setFlipX(false); // turns to watch the train slide past
      this.crew.stumble();
      this.hud.showBanner('OVERRUN', 'Sorry for the inconvenience.');
      this.cameras.main.shake(450, CAM.overrunShake);
      this.sfx.scratch();
      this.sfx.rumble();
      this.sfx.groan();
    }
  }

  /** Updates the prediction; returns the guide's visibility (1 beyond 80 m → 0 at 60 m). */
  private updateGuide(): number {
    const toMark = this.stop.markM - this.s.posM;
    const alpha = Math.max(0, Math.min(1, (toMark - GUIDE.goneM) / (GUIDE.fullM - GUIDE.goneM)));
    const active = this.phase === 'drive' || this.phase === 'board';
    if (active && alpha > 0 && this.guideDirty) {
      this.guideDirty = false;
      const p = predictStop(this.s, this.lever, this.stop.conditions);
      this.guidePredM = p ? p.posM : null;
    }
    if (this.phase === 'drive' && alpha <= 0 && this.guideAt60 === null) {
      // Freeze what the guide said as it faded out (for the result card).
      const p = predictStop(this.s, this.lever, this.stop.conditions);
      this.guideAt60 = { notch: this.lever, posM: p ? p.posM : null };
    }
    return active ? alpha : 0;
  }

  // ---- payoff ----

  private finish(): void {
    this.phase = 'payoff';
    if (this.markHint) {
      this.markHint.destroy();
      this.markHint = null;
      markHintSeen('mark');
    }
    const sc = scoreStop(this.s, this.stop);
    const mult = this.run.multFor();
    const cmp = this.run.record(sc, this.recorder.log);
    // Only the input log goes to the server, which replays and scores it. Every attempt is sent
    // (practice too, for your personal bests); the result card waits only on daily-run stops.
    if (this.mode === 'daily' || this.mode === 'practice' || this.mode === 'departed') {
      const day = this.mode === 'departed' ? this.run.daily?.day : undefined;
      const p = submitStop(this.run.index, this.recorder.log, day);
      if (this.mode === 'daily') this.submitP = p;
      else void p.then((r) => r && this.run.applySubmit(this.run.index, r));
    }
    this.lastRunCompare = cmp.run;
    const tiers = this.run.results.slice(0, this.run.index + 1).map((r) => (r ? r.tier : null));
    const nextMult = multipliers(tiers)[this.run.index + 1] ?? 1;
    const broke = mult > 1 && !keepsStreak(sc.tier);
    const reveal = () =>
      this.reveal(sc, mult, nextMult, broke, cmp.stop.newBest, cmp.stop.improvement, () =>
        this.showResult(sc, mult, cmp.stop),
      );

    if (!this.s.stopped) {
      // Slid right off the end: the overrun banner is already up.
      this.time.delayedCall(700, reveal);
      return;
    }

    this.sfx.stopHiss();
    const kick = sc.kickKmhs;
    this.crew.jolt(kick * 1.5);
    if (kick > 1) this.cameras.main.shake(200, (0.004 * Math.min(4, kick)) / this.zoom);

    this.time.delayedCall(320, () => {
      // Snap-zoom onto the door and the mark, then the cm offset ticks up.
      const photo = this.layout.portrait ? CAM.photoZoomPortrait : CAM.photoZoomLandscape;
      this.tweens.addCounter({
        from: this.zoom,
        to: photo,
        duration: 160,
        ease: 'Cubic.easeOut',
        onUpdate: (tw) => {
          this.zoom = tw.getValue() ?? photo;
        },
        onComplete: () => this.tickOffset(sc.offsetCm, reveal),
      });
    });
  }

  private tickOffset(cm: number, done: () => void): void {
    const target = Math.abs(cm);
    const sign = cm < 0 ? -1 : 1;
    const steps = Math.min(target, 24);
    if (steps === 0) {
      this.hud.showOffset('0 cm');
      this.time.delayedCall(250, done);
      return;
    }
    let i = 0;
    this.time.addEvent({
      delay: Math.max(16, Math.min(30, 500 / steps)),
      repeat: steps - 1,
      callback: () => {
        i++;
        this.hud.showOffset(fmtCm(sign * Math.round((target * i) / steps)));
        this.sfx.countTick();
        if (i === steps) this.time.delayedCall(250, done);
      },
    });
  }

  /** World point → CSS px over the scene. */
  private toScreen(x: number, y: number): { x: number; y: number } {
    const v = this.cameras.main.worldView;
    const s = this.zoom * this.layout.k;
    return { x: (x - v.x) * s, y: (y - v.y) * s };
  }

  private reveal(
    sc: StopScore,
    mult: number,
    nextMult: number,
    broke: boolean,
    newBest: boolean,
    improvement: string | null,
    then: () => void,
  ): void {
    const great = sc.tier === 'PERFECT' || sc.tier === 'GREAT';
    if (sc.tier === 'PERFECT') {
      this.hud.flash();
      this.attendant.setTexture(SPRITES.attendantPoint.key).setFlipX(true);
      const p = this.toScreen(this.attendant.x, this.attendant.y - 20);
      this.hud.showCall(p.x, p.y);
      this.crew.cheer();
      this.sfx.cheer();
      this.confetti.burst(this.mToX(this.stop.markM), LAYOUT.trainY - 4);
    }
    if (great) {
      this.sfx.stampThud();
      this.sfx.stationChime();
      if (sc.tier === 'GREAT' && !sc.fell) this.crew.nod();
    } else if (sc.fails.includes('short')) {
      this.hud.showBanner('STOPPED SHORT', 'The doors open onto gravel.');
      this.sfx.thud();
    } else if (!sc.fails.includes('overrun')) {
      this.sfx.thud();
    }
    this.hud.slamTier(sc.tier, nearMissText(sc), great);
    // The numbers that decided it, big, with what to fix, for a moment before the card.
    this.hud.showVerdict(
      sc.fails.includes('overrun') ? 'OVERRUN' : fmtCm(sc.offsetCm),
      sc.lateS === 0 ? 'on time' : fmtS(sc.lateS),
      stopVerdict(sc),
      sc.level === 'gold',
    );
    if (sc.fell) {
      this.crew.fall();
      if (!sc.fails.includes('overrun')) this.sfx.groan();
    }

    // Multiplier feedback for the next stop.
    if (broke) {
      this.sfx.streakBreak();
      this.hud.bumpMult(true);
    } else if (nextMult > mult) {
      this.sfx.multiplierUp();
      this.hud.bumpMult(false);
    }
    this.hud.setRun({
      stopIndex: this.run.index,
      tiers: this.run.results.map((r) => (r ? r.tier : null)),
      mult: nextMult,
      total: this.run.banked() + sc.points * mult,
      stake: false,
    });

    let wait = 1500;
    if (newBest) {
      this.time.delayedCall(700, () => {
        this.hud.showNewBest(improvement);
        this.sfx.newBest();
      });
      wait = 2400;
    }
    this.time.delayedCall(wait, then);
  }

  private guideText(): string | null {
    const g = this.guideAt60;
    if (!g) return null;
    const label = NOTCH_LABELS[g.notch];
    if (g.posM === null) return `${label} at 60 m wouldn't stop`;
    return `${label} at 60 m would stop ${fmtCm(Math.round((g.posM - this.stop.markM) * 100))}`;
  }

  /** Ease back out to the whole station (and its landmark) behind the result card. */
  private pullBack(): void {
    const to = this.layout.portrait ? CAM.resultPlatformAt : CAM.resultPlatformAtLandscape;
    if (this.zoom === 1 && this.platformAt === to) return;
    const z0 = this.zoom;
    const p0 = this.platformAt;
    this.tweens.addCounter({
      from: 0,
      to: 1,
      duration: 450,
      ease: 'Cubic.easeInOut',
      onUpdate: (tw) => {
        const v = tw.getValue() ?? 1;
        this.zoom = z0 + (1 - z0) * v;
        this.platformAt = p0 + (to - p0) * v;
      },
    });
  }

  private showResult(
    sc: StopScore,
    mult: number,
    compare: ReturnType<RunState['record']>['stop'],
  ): void {
    this.phase = 'result';
    this.pullBack();
    const id = this.attemptId;
    const index = this.run.index;
    const show = (resp: SubmitResponse | null) => {
      if (id !== this.attemptId) return; // retried meanwhile
      if (resp) this.run.applySubmit(index, resp);
      if (resp?.counted) {
        journey.stop(index + 1, this.run.count, resp.score.tier);
        if (resp.leaderboardTotal !== null) {
          journey.end(resp.leaderboardTotal, runGrade(resp.leaderboardTotal, this.run.count));
        }
      }
      if (resp?.rank?.changed) {
        this.hud.toast(`PROMOTED: ${resp.rank.rank.toUpperCase()}`);
        this.sfx.newBest();
      }
      const name = this.stop.name;
      const counted = this.mode === 'daily' ? (resp ? resp.counted : null) : false;
      const url = stampUrl(this.stop.id);
      this.hud.showStopResult({
        stop: this.stop,
        index,
        count: this.run.count,
        score: sc,
        mult,
        guide: this.guideText(),
        compare,
        isLast: this.run.isLast,
        tierHint: levelLines(sc),
        daily: {
          mode: this.mode,
          counted,
          stamp: resp?.stamp && url ? { ...resp.stamp, url, name } : null,
          wouldStamp: counted !== true && sc.level && url ? { url, level: sc.level, name } : null,
        },
      });
    };
    if (this.submitP) void this.submitP.then(show);
    else show(null);
  }

  /** Cosmetic lighting: rain from the route's weather, night on a night-themed day, otherwise the
   * player's local clock (night 18:00–06:00). `?theme=` or the dev toggle force one. Never touches the sim. */
  private lighting(): Theme {
    if (THEME_OVERRIDE) return THEME_OVERRIDE;
    const dev = lightOverride();
    if (dev !== 'auto') return dev;
    if (this.stop.modifier === 'wet') return 'rain';
    if (this.run.route?.lighting === 'night') return 'night'; // a night-themed day
    return isNightHour(new Date().getHours()) ? 'night' : 'day';
  }
}

import * as Phaser from 'phaser';
import { Scene } from 'phaser';
import { FILL, FX, LAYOUT, SPRITES, THEMED, themedKey, type Theme } from '../art';
import type { Sound } from '../audio';
import type { RunState } from '../run';
import { fmtCm, nearMissText, type Hud } from '../ui';
import { clampNotch, NOTCH_EB, NOTCH_LABELS, notchDecelMps2, type Notch } from '../../shared/sim/notches';
import { DT, KMH, RUNAWAY_PAST_MARK_M } from '../../shared/sim/params';
import { InputRecorder, LogPlayer } from '../../shared/sim/replay';
import { keepsStreak, multipliers, scoreStop, type StopScore } from '../../shared/sim/score';
import { initialState, isFinished, predictStop, speedKmh, step, type SimState } from '../../shared/sim/sim';
import { MODIFIERS, type Stop } from '../../shared/sim/stop';
import { Crew, Guide, Sparks, Straps } from './fx';

/** Presentation tuning (never affects the sim or the score). */
const CAM = {
  /** Below this speed the camera closes in, the background dims, screech and clock come up. */
  closeKmh: 15,
  /** At speed the door sits this far from the left edge of the view… */
  doorAt: 0.12,
  /** …and the view reaches this far past the mark. */
  pastMarkM: 20,
  /** Never pull back further than this fraction of the base zoom. */
  minFar: 0.5,
  y1: 150,
  y2: 192,
  photoZoom: 3,
  /** CSS px covered by the HTML lever on the right edge; the camera frames the visible part. */
  leverPx: 92,
  dimMax: 0.3,
};
const GUIDE = {
  /** Fully visible beyond this distance to the mark… */
  fullM: 80,
  /** …and gone at this distance. */
  goneM: 60,
  /** Re-predict every N ticks (and on every lever change). */
  everyTicks: 6,
};
const BOARD_MS = 1000;

/** Signed metres for the guide line: "+12 m past" / "8 m short". */
function fmtM(m: number): string {
  const a = Math.abs(m);
  const v = a < 10 ? a.toFixed(1) : String(Math.round(a));
  return a < 0.5 ? 'on the mark' : m > 0 ? `${v} m past` : `${v} m short`;
}
/** Test hook: `?autopilot` drives the ideal log through the normal lever path. */
const AUTOPILOT = new URLSearchParams(window.location.search).has('autopilot');

type Phase = 'board' | 'drive' | 'payoff' | 'result';

export class Drive extends Scene {
  private hud!: Hud;

  private stop!: Stop;
  private theme: Theme = 'day';
  private s!: SimState;
  private prev!: SimState;
  private lever: Notch = 0;
  private recorder!: InputRecorder;
  private acc = 0;
  private phase: Phase = 'board';
  private zoom = 1;
  private tension = 0;
  private lastSecond = 0;
  private overrunShown = false;

  private ghost: LogPlayer | null = null;
  private ghostImg: Phaser.GameObjects.Container | null = null;

  private guidePredM: number | null = null;
  private guideDirty = true;
  private guideAt60: { notch: Notch; posM: number | null } | null = null;

  private train!: Phaser.GameObjects.Container;
  private straps!: Straps;
  private crew!: Crew;
  private guide!: Guide;
  private sparks!: Sparks;
  private dim!: Phaser.GameObjects.Rectangle;
  private attendant!: Phaser.GameObjects.Image;

  constructor(
    private readonly sfx: Sound,
    private readonly run: RunState,
  ) {
    super('Drive');
  }

  attachHud(hud: Hud): void {
    this.hud = hud;
  }

  // ---- input (from the HTML lever and the keyboard) ----

  setLever(n: Notch): void {
    if ((this.phase !== 'drive' && this.phase !== 'board') || n === this.lever) return;
    this.lever = n;
    this.guideDirty = true;
    this.sfx.clack();
    navigator.vibrate?.(10);
    this.hud.setNotch(n);
  }

  nudgeLever(delta: number): void {
    this.setLever(clampNotch(this.lever + delta));
  }

  emergency(): void {
    this.setLever(NOTCH_EB);
  }

  get resultShown(): boolean {
    return this.phase === 'result';
  }

  retryStop(): void {
    this.scene.restart();
  }

  /** Enter on the result card: next stop, or a new run after the last one. */
  advance(): void {
    if (this.run.isLast) this.runAgain();
    else this.nextStop();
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

  // ---- scene ----

  create() {
    this.stop = this.run.stop();
    this.theme = this.stop.modifier === 'wet' ? 'rain' : 'day';
    this.s = initialState(this.stop.conditions);
    this.prev = this.s;
    this.lever = 0;
    this.recorder = new InputRecorder();
    this.acc = 0;
    this.zoom = this.baseZoom();
    this.tension = 0;
    this.lastSecond = 0;
    this.overrunShown = false;
    this.guidePredM = null;
    this.guideDirty = true;
    this.guideAt60 = null;

    this.buildWorld();

    // Pace ghost: the ideal drive, from the second attempt at this stop on. Never on the first.
    this.ghost =
      (this.run.attempts[this.run.index] ?? 0) > 0
        ? new LogPlayer(this.stop.idealLog, this.stop.conditions)
        : null;
    this.ghostImg = this.ghost ? this.makeTrain(0.4, LAYOUT.trainY + LAYOUT.ghostDy, 1.8) : null;

    this.hud.reset();
    const mult = this.run.multFor();
    this.hud.setRun({
      stopIndex: this.run.index,
      stopCount: this.run.count,
      mult,
      total: this.run.banked(),
    });
    this.hud.showBoard(
      this.stop,
      MODIFIERS[this.stop.modifier],
      this.run.index,
      this.run.count,
      this.run.isLast ? mult : 1,
    );
    this.phase = 'board';
    this.time.delayedCall(BOARD_MS, () => {
      this.hud.hideBoard();
      this.phase = 'drive';
    });

    this.scale.on('resize', this.layoutCamera, this);
    this.events.once('shutdown', () => this.scale.off('resize', this.layoutCamera, this));
    this.layoutCamera();
    this.placeCamera(0);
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

    this.add.rectangle(x0, -1000, w, 1000, FILL[t].skyTop).setOrigin(0, 0);
    this.add.tileSprite(x0, 0, w, L.skyH, themedKey(THEMED.sky, t)).setOrigin(0, 0);
    this.add.tileSprite(x0, L.trackbedY, w, 36, themedKey(THEMED.trackbed, t)).setOrigin(0, 0);

    const nearH = L.bottomY - L.nearY;
    this.add
      .tileSprite(x0, L.nearY, w, nearH, themedKey(THEMED.ground, t))
      .setOrigin(0, 0)
      .setDepth(1);
    this.add.rectangle(x0, L.bottomY, w, 1000, FILL[t].ground).setOrigin(0, 0).setDepth(1);

    // Tension dim: over sky and track, under the train and platform.
    this.dim = this.add
      .rectangle(x0, -1000, w, 1000 + L.bottomY, FX.dim, 1)
      .setOrigin(0, 0)
      .setDepth(1.5)
      .setAlpha(0);

    // Visual platform: rear end at platformStartM; front end where the nose sits when the judged
    // door is at platformEndM (so "door past the overrun limit" = "nose off the platform").
    const pStart = Math.round(this.mToX(st.platformStartM));
    const pEnd = Math.round(this.mToX(st.platformEndM) + (L.carW - L.judgedDoorX));
    this.add
      .tileSprite(pStart, L.nearY, pEnd - pStart, nearH, themedKey(THEMED.platform, t))
      .setOrigin(0, 0)
      .setDepth(3);
    const endKey = themedKey(THEMED.platformEnd, t);
    this.add.image(pStart - 8, L.nearY, endKey).setOrigin(0, 0).setDepth(3);
    this.add.image(pEnd, L.nearY, endKey).setOrigin(0, 0).setFlipX(true).setDepth(3);

    const markX = Math.round(this.mToX(st.markM));
    this.add.image(markX - 4, L.stopMarkY, SPRITES.stopMark.key).setOrigin(0, 0).setDepth(4);

    // Attendant by the mark, facing the incoming train (sprite faces right; flip to face left).
    this.attendant = this.add
      .image(markX + 14, L.feetY, SPRITES.attendantStand.key)
      .setOrigin(0.5, 1)
      .setFlipX(true)
      .setDepth(5);

    this.crew = new Crew(this, markX);
    this.guide = new Guide(this);
    this.sparks = new Sparks(this);

    this.train = this.makeTrain(1, L.trainY, 2);
    const cars = this.train.list.filter(
      (o): o is Phaser.GameObjects.Image => o instanceof Phaser.GameObjects.Image,
    );
    this.straps = new Straps(this, cars, this.train);
  }

  /** Whole-number base zoom so art pixels stay square. Full 480×270 scaling comes later. */
  private baseZoom(): number {
    const { width, height } = this.scale;
    return Math.max(1, Math.floor(Math.min(width / 480, height / 270)));
  }

  private layoutCamera(): void {
    this.cameras.resize(this.scale.width, this.scale.height);
  }

  private placeCamera(dtS: number): void {
    const cam = this.cameras.main;
    const doorX = this.trainX();
    const markX = this.mToX(this.stop.markM);
    const settled = this.phase === 'payoff' || this.phase === 'result';
    const base = this.baseZoom();
    const visW = cam.width - CAM.leverPx;

    if (!settled) {
      // At speed: pulled back so the door and the mark (+20 m) are both in view, never closer than
      // the base zoom. Below 15 km/h: smoothly close in toward 2x on the door and the mark.
      const needPx = (markX + this.mToX(CAM.pastMarkM) - doorX) / (1 - CAM.doorAt);
      const far = Math.max(base * CAM.minFar, Math.min(base, visW / needPx));
      const target = far + (base * 2 - far) * this.tension;
      this.zoom += (target - this.zoom) * Math.min(1, dtS * 4);
    }
    cam.setZoom(this.zoom);

    const viewW = visW / this.zoom;
    const k = settled ? 0 : 1 - this.tension;
    const far = doorX + viewW * (0.5 - CAM.doorAt);
    // Close-up frames the door and the mark together (clamped so a far stop stays on the door).
    const gap = Math.max(-viewW * 0.3, Math.min(viewW * 0.3, markX - doorX));
    const close = doorX + gap / 2;
    const cx = close + (far - close) * k;
    const cy = CAM.y2 + (CAM.y1 - CAM.y2) * k - (settled ? 4 : 0);
    cam.centerOn(Math.round(cx + CAM.leverPx / 2 / this.zoom), Math.round(cy));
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
          const e = this.stop.idealLog.find((ev) => ev.tick === this.s.tick);
          if (e) this.setLever(e.notch);
        }
        this.recorder.record(this.s.tick, this.lever);
        this.prev = this.s;
        this.s = step(this.s, this.lever, this.stop.conditions);
        this.stepGhost();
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
    } else if (this.phase !== 'board' && this.ghost && !this.ghost.state.stopped) {
      // Let the ghost finish its run after you stop.
      this.acc += dtS;
      while (this.acc >= DT) {
        this.stepGhost();
        this.acc -= DT;
      }
    }

    const kmh = speedKmh(this.s);
    const raw = this.s.stopped
      ? 1
      : Math.max(0, Math.min(1, (CAM.closeKmh - kmh) / CAM.closeKmh));
    this.tension = raw * raw * (3 - 2 * raw);

    this.train.setX(Math.round(this.trainX()));
    if (this.ghostImg && this.ghost) {
      this.ghostImg.setX(Math.round(this.mToX(this.ghost.state.posM)));
    }
    const feltKmhs = this.s.felt / KMH;
    this.straps.update(feltKmhs, dtS);
    this.crew.update(feltKmhs, dtS);
    this.sparks.update(dtS);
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
    this.updateGuide();
    this.placeCamera(dtS);

    const live = this.phase === 'drive';
    this.sfx.update({
      speedKmh: kmh,
      brake: live ? this.s.felt / notchDecelMps2(NOTCH_EB) : 0,
      tension: live ? this.tension : 0,
      slipping: live && this.s.slipping,
    });
    const toMark = this.stop.markM - this.s.posM;
    const gAlpha = Math.max(0, Math.min(1, (toMark - GUIDE.goneM) / (GUIDE.fullM - GUIDE.goneM)));
    const guideLine =
      live && gAlpha > 0
        ? this.guidePredM === null
          ? `Guide: ${NOTCH_LABELS[this.lever]} won't stop`
          : `Guide: ${NOTCH_LABELS[this.lever]} stops ${fmtM(this.guidePredM - this.stop.markM)}`
        : null;
    this.hud.setDrive({
      speedKmh: kmh,
      guide: guideLine,
      guideAlpha: gAlpha,
      toMarkM: toMark > GUIDE.goneM ? toMark : null,
      dueInS: this.stop.timetableS - (this.s.stopTimeS ?? this.s.tick * DT),
      slipping: live && this.s.slipping,
    });
  }

  private stepGhost(): void {
    if (this.ghost && !this.ghost.state.stopped) this.ghost.step();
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
      this.hud.showBanner('OVERRUN', 'Sorry for the inconvenience.');
      this.sfx.scratch();
      this.sfx.groan();
    }
  }

  private updateGuide(): void {
    const toMark = this.stop.markM - this.s.posM;
    const span = GUIDE.fullM - GUIDE.goneM;
    const alpha = Math.max(0, Math.min(1, (toMark - GUIDE.goneM) / span));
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
    this.guide.show(
      active && this.guidePredM !== null ? this.mToX(this.guidePredM) : null,
      active ? alpha * 0.9 : 0,
    );
  }

  // ---- payoff ----

  private finish(): void {
    this.phase = 'payoff';
    const sc = scoreStop(this.s, this.stop);
    const mult = this.run.multFor();
    this.run.record(sc);
    const tiers = this.run.results.slice(0, this.run.index + 1).map((r) => (r ? r.tier : null));
    const nextMult = multipliers(tiers)[this.run.index + 1] ?? 1;
    const broke = mult > 1 && !keepsStreak(sc.tier);

    if (!this.s.stopped) {
      // Slid right off the end: the overrun banner is already up.
      this.time.delayedCall(700, () => this.reveal(sc, mult, nextMult, broke));
      return;
    }

    this.sfx.stopHiss();
    const kick = sc.kickKmhs;
    this.crew.jolt(kick * 1.5);
    if (kick > 1) this.cameras.main.shake(200, (0.004 * Math.min(4, kick)) / this.zoom);

    this.time.delayedCall(320, () => {
      // Snap-zoom onto the door and the mark, then the cm offset ticks up.
      const to = this.baseZoom() * CAM.photoZoom;
      this.tweens.addCounter({
        from: this.zoom,
        to,
        duration: 160,
        ease: 'Cubic.easeOut',
        onUpdate: (tw) => {
          this.zoom = tw.getValue() ?? to;
        },
        onComplete: () =>
          this.tickOffset(sc.offsetCm, () => this.reveal(sc, mult, nextMult, broke)),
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
        if (i % 3 === 0 || i === steps) this.sfx.clockTick(i % 2 === 0);
        if (i === steps) this.time.delayedCall(250, done);
      },
    });
  }

  private reveal(sc: StopScore, mult: number, nextMult: number, broke: boolean): void {
    if (sc.tier === 'PERFECT') {
      this.hud.flash();
      this.attendant.setTexture(SPRITES.attendantPoint.key).setFlipX(true);
      this.add
        .text(this.attendant.x - 4, this.attendant.y - 21, 'Yoshi!', {
          fontFamily: 'monospace',
          fontSize: '8px',
          color: FX.callText,
          backgroundColor: FX.callBg,
          padding: { x: 2, y: 1 },
        })
        .setOrigin(0.5, 1)
        .setDepth(6)
        .setResolution(6);
      this.crew.hop();
    }
    if (sc.tier === 'PERFECT' || sc.tier === 'GREAT') {
      this.sfx.stampThud();
      this.sfx.stationChime();
    } else if (sc.fails.includes('short')) {
      this.hud.showBanner('STOPPED SHORT', 'The doors open onto gravel.');
      this.sfx.thud();
    } else if (!sc.fails.includes('overrun')) {
      this.sfx.thud();
    }
    this.hud.showTier(sc.tier, nearMissText(sc));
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
      stopCount: this.run.count,
      mult: nextMult,
      total: this.run.banked() + sc.points * mult,
    });

    this.time.delayedCall(1500, () => this.showResult(sc, mult));
  }

  private guideText(): string | null {
    const g = this.guideAt60;
    if (!g) return null;
    const label = NOTCH_LABELS[g.notch];
    if (g.posM === null) return `${label} at 60 m: wouldn't have stopped`;
    this.guide.markWouldHaveStopped(this.mToX(g.posM));
    return `${label} at 60 m would stop ${fmtCm(Math.round((g.posM - this.stop.markM) * 100))}`;
  }

  private showResult(sc: StopScore, mult: number): void {
    this.phase = 'result';
    this.hud.showStopResult({
      stop: this.stop,
      score: sc,
      mult,
      guide: this.guideText(),
      isLast: this.run.isLast,
      run: this.run.total(),
    });
    // The input log stays available (server replay / ghosts later).
    this.registry.set('lastLog', this.recorder.log);
  }
}

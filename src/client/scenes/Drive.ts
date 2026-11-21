import * as Phaser from 'phaser';
import { Scene } from 'phaser';
import { FILL, LAYOUT, SPRITES, THEMED, THEMES, themedKey, type Theme } from '../art';
import type { Sound } from '../audio';
import { fmtCm, type Hud } from '../ui';
import { clampNotch, NOTCH_EB, notchDecelMps2, type Notch } from '../../shared/sim/notches';
import { DT, RUNAWAY_PAST_MARK_M } from '../../shared/sim/params';
import { InputRecorder } from '../../shared/sim/replay';
import { scoreStop, type StopScore } from '../../shared/sim/score';
import { initialState, isFinished, speedKmh, step, type SimState } from '../../shared/sim/sim';
import { STAGE1_STATION, type Station } from '../../shared/sim/station';

/** Presentation tuning (does not affect the sim or the score). */
const CAM = {
  /** Below this speed the camera moves in to 2x. */
  closeKmh: 15,
  /** true: ease 1x→2x over `easeS`; false: snap (if easing shimmers). */
  easeZoom: true,
  easeS: 0.6,
  /** Fraction of the view width kept ahead of the door at 1x. */
  lookAhead: 0.22,
  /** Camera centre y (art px) at 1x and when close. */
  y1: 150,
  y2: 192,
  photoZoom: 3,
  /** CSS px covered by the HTML lever on the right edge; the camera frames the visible part. */
  leverPx: 92,
};
const SLOWMO = {
  /** Slow motion starts this far before the mark. */
  startM: 20,
  /** Time scale at the mark (and while sliding past it). */
  min: 0.5,
  /** Back to normal speed once this far past the mark (overrun comedy plays at full speed). */
  endPastM: 6,
};

type Phase = 'drive' | 'photo' | 'done';

export class Drive extends Scene {
  private hud!: Hud;
  private readonly sfx: Sound;
  private theme: Theme = 'day';
  private station: Station = STAGE1_STATION;

  private s!: SimState;
  private prev!: SimState;
  private lever: Notch = 0;
  private recorder!: InputRecorder;
  private acc = 0;
  private phase: Phase = 'drive';
  private zoomMul = 1;

  private train!: Phaser.GameObjects.Container;

  constructor(sound: Sound) {
    super('Drive');
    this.sfx = sound;
  }

  attachHud(hud: Hud): void {
    this.hud = hud;
  }

  // ---- input (from the HTML lever and the keyboard) ----

  setLever(n: Notch): void {
    if (this.phase !== 'drive' || n === this.lever) return;
    this.lever = n;
    this.sfx.click();
    navigator.vibrate?.(10);
    this.hud.setNotch(n);
  }

  nudgeLever(delta: number): void {
    this.setLever(clampNotch(this.lever + delta));
  }

  retry(): void {
    this.scene.restart();
  }

  cycleTheme(): void {
    const i = THEMES.indexOf(this.theme);
    this.theme = THEMES[(i + 1) % THEMES.length] ?? 'day';
    this.scene.restart();
  }

  get finished(): boolean {
    return this.phase === 'done';
  }

  // ---- scene ----

  create() {
    this.s = initialState(this.station);
    this.prev = this.s;
    this.lever = 0;
    this.recorder = new InputRecorder();
    this.acc = 0;
    this.phase = 'drive';
    this.zoomMul = 1;
    this.hud.reset();

    this.buildWorld();
    this.layoutCamera();
    this.scale.on('resize', this.layoutCamera, this);
    this.events.once('shutdown', () => this.scale.off('resize', this.layoutCamera, this));
    this.placeCamera(0, true);
  }

  private mToX(m: number): number {
    return m * LAYOUT.pxPerM;
  }

  private buildWorld(): void {
    const L = LAYOUT;
    const st = this.station;
    const t = this.theme;
    const x0 = this.mToX(-80);
    const x1 = this.mToX(st.markM + RUNAWAY_PAST_MARK_M + 80);
    const w = x1 - x0;

    // Sky: flat fill above the generated bands, then the bands down to the horizon.
    this.add.rectangle(x0, -1000, w, 1000, FILL[t].skyTop).setOrigin(0, 0);
    this.add.tileSprite(x0, 0, w, L.skyH, themedKey(THEMED.sky, t)).setOrigin(0, 0);
    this.add
      .tileSprite(x0, L.trackbedY, w, 36, themedKey(THEMED.trackbed, t))
      .setOrigin(0, 0);

    // Near side: plain ground everywhere (behind the train), platform in front of it.
    const nearH = L.bottomY - L.nearY;
    this.add
      .tileSprite(x0, L.nearY, w, nearH, themedKey(THEMED.ground, t))
      .setOrigin(0, 0)
      .setDepth(1);
    this.add.rectangle(x0, L.bottomY, w, 1000, FILL[t].ground).setOrigin(0, 0).setDepth(1);

    // Visual platform: the rear end at platformStartM, the front end where the nose sits when the
    // judged door is at platformEndM (so "door past the overrun limit" = "nose off the platform").
    const pStart = Math.round(this.mToX(st.platformStartM));
    const pEnd = Math.round(this.mToX(st.platformEndM) + (L.carW - L.judgedDoorX));
    this.add
      .tileSprite(pStart, L.nearY, pEnd - pStart, nearH, themedKey(THEMED.platform, t))
      .setOrigin(0, 0)
      .setDepth(3);
    const endKey = themedKey(THEMED.platformEnd, t);
    this.add.image(pStart - 8, L.nearY, endKey).setOrigin(0, 0).setDepth(3);
    this.add.image(pEnd, L.nearY, endKey).setOrigin(0, 0).setFlipX(true).setDepth(3);

    // Stop mark: post foot centred on the mark.
    this.add
      .image(Math.round(this.mToX(st.markM)) - 4, L.stopMarkY, SPRITES.stopMark.key)
      .setOrigin(0, 0)
      .setDepth(4);

    // Train: lead car on the right; container origin = judged door centre.
    const lead = this.add.image(-L.judgedDoorX, 0, SPRITES.trainLead.key).setOrigin(0, 0);
    const rear = this.add
      .image(-L.judgedDoorX - L.carW - L.carGap, 0, SPRITES.trainCar.key)
      .setOrigin(0, 0);
    this.train = this.add.container(0, L.trainY, [rear, lead]).setDepth(2);
  }

  /** Whole-number base zoom so art pixels stay square. Full 480×270 scaling comes in stage D. */
  private baseZoom(): number {
    const { width, height } = this.scale;
    return Math.max(1, Math.floor(Math.min(width / 480, height / 270)));
  }

  private layoutCamera(): void {
    this.cameras.resize(this.scale.width, this.scale.height);
  }

  private placeCamera(dtS: number, snap = false): void {
    const cam = this.cameras.main;
    const doorX = this.trainX();

    if (this.phase === 'drive') {
      const target = speedKmh(this.s) < CAM.closeKmh ? 2 : 1;
      if (snap || !CAM.easeZoom) this.zoomMul = target;
      else {
        const stepZ = dtS / CAM.easeS;
        this.zoomMul =
          target > this.zoomMul
            ? Math.min(target, this.zoomMul + stepZ)
            : Math.max(target, this.zoomMul - stepZ);
      }
    }
    const zoom = this.baseZoom() * this.zoomMul;
    cam.setZoom(zoom);

    const viewW = (cam.width - CAM.leverPx) / zoom;
    const k = Math.max(0, Math.min(1, 2 - this.zoomMul)); // 1 at 1x, 0 at 2x and closer
    const markX = this.mToX(this.station.markM);
    let cx = doorX + viewW * (0.5 - CAM.lookAhead) * k;
    let cy = CAM.y1 + (CAM.y2 - CAM.y1) * (1 - k);
    if (this.phase !== 'drive') {
      cx = (doorX + markX) / 2;
      cy = CAM.y2 - 4;
    }
    cx += CAM.leverPx / 2 / zoom;
    cam.centerOn(Math.round(cx), Math.round(cy));
  }

  /** Judged-door x in art pixels, interpolated between sim ticks for smooth motion. */
  private trainX(): number {
    const a = this.acc / DT;
    const m = this.prev.posM + (this.s.posM - this.prev.posM) * a;
    return this.mToX(m);
  }

  private timeScale(): number {
    const d = this.station.markM - this.s.posM;
    if (d > SLOWMO.startM) return 1;
    if (d >= 0) return SLOWMO.min + ((1 - SLOWMO.min) * d) / SLOWMO.startM;
    return -d > SLOWMO.endPastM ? 1 : SLOWMO.min;
  }

  override update(_time: number, deltaMs: number) {
    const dtS = Math.min(deltaMs, 100) / 1000;
    const ts = this.phase === 'drive' ? this.timeScale() : 1;

    if (this.phase === 'drive') {
      this.acc += dtS * ts;
      while (this.acc >= DT) {
        this.recorder.record(this.s.tick, this.lever);
        this.prev = this.s;
        this.s = step(this.s, this.lever);
        this.acc -= DT;
        if (isFinished(this.s, this.station)) {
          this.acc = 0;
          this.prev = this.s;
          this.finish();
          break;
        }
      }
    }

    this.train.setX(Math.round(this.trainX()));
    this.placeCamera(dtS);

    const kmh = speedKmh(this.s);
    this.sfx.update(kmh, this.s.decel / notchDecelMps2(NOTCH_EB), ts);
    this.hud.setReadouts({
      speedKmh: kmh,
      toMarkM: this.station.markM - this.s.posM,
      notch: this.lever,
      elapsedS: this.s.stopTimeS ?? this.s.tick * DT,
      dueS: this.station.timetableS,
    });
  }

  // ---- photo finish ----

  private finish(): void {
    this.phase = 'photo';
    const sc = scoreStop(this.s, this.station);
    const cam = this.cameras.main;

    if (!this.s.stopped) {
      // Ran away past the platform: no photo, just the banner.
      this.sfx.thud();
      this.hud.failBanner(sc.fails);
      this.time.delayedCall(900, () => this.showResult(sc));
      return;
    }

    this.sfx.stopHiss();
    // Shake proportional to the jerk at the stop (max ~2 art px).
    const jerk = Math.min(1, sc.stopJerkKmhs / 4);
    if (jerk > 0.2) cam.shake(220, (0.004 * jerk * 2) / this.zoomMul);

    this.time.delayedCall(350, () => {
      // Snap-zoom onto the door and the mark.
      const from = this.zoomMul;
      this.tweens.addCounter({
        from,
        to: CAM.photoZoom,
        duration: 160,
        ease: 'Cubic.easeOut',
        onUpdate: (tw) => {
          this.zoomMul = tw.getValue() ?? CAM.photoZoom;
        },
        onComplete: () => this.tickOffset(sc.offsetCm, () => this.afterPhoto(sc)),
      });
    });
  }

  /** The cm offset ticks up from 0 like a photo-finish readout. */
  private tickOffset(cm: number, done: () => void): void {
    const target = Math.abs(cm);
    const sign = cm > 0 ? '+' : cm < 0 ? '-' : '';
    const steps = Math.min(target, 40);
    if (steps === 0) {
      this.hud.showPhoto('0 cm');
      this.time.delayedCall(400, done);
      return;
    }
    let i = 0;
    this.time.addEvent({
      delay: Math.max(18, Math.min(45, 900 / steps)),
      repeat: steps - 1,
      callback: () => {
        i++;
        const v = Math.round((target * i) / steps);
        this.hud.showPhoto(`${sign}${fmtCm(v)}`);
        this.sfx.tick();
        if (i === steps) this.time.delayedCall(450, done);
      },
    });
  }

  private afterPhoto(sc: StopScore): void {
    if (sc.fails.length > 0) {
      this.sfx.thud();
      this.hud.failBanner(sc.fails);
    } else {
      this.sfx.chime();
    }
    this.time.delayedCall(900, () => this.showResult(sc));
  }

  private showResult(sc: StopScore): void {
    this.phase = 'done';
    this.hud.showResult(sc, this.station);
    // Input log stays available for later (server replay / ghosts).
    this.registry.set('lastLog', this.recorder.log);
  }

  /** EB from the keyboard (space) for testing panics. */
  emergency(): void {
    this.setLever(NOTCH_EB);
  }
}

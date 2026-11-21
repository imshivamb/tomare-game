import * as Phaser from 'phaser';
import { FX, LAYOUT, PLATFORM_CREW, SPRITES, STRAP_X, STRAP_Y } from '../art';

/**
 * Presentation-only effects. They read the sim but never feed back into it, so they can use
 * wall-clock time and Math.random freely.
 */

/** Damped spring: x follows `target` with overshoot, so changes of decel make things swing. */
export class Spring {
  x = 0;
  v = 0;
  constructor(
    private readonly hz: number,
    private readonly damping: number,
  ) {}

  update(target: number, dt: number): number {
    const w = 2 * Math.PI * this.hz;
    const a = w * w * (target - this.x) - 2 * this.damping * w * this.v;
    this.v += a * dt;
    this.x += this.v * dt;
    return this.x;
  }
}

/** Hanging straps in the train windows. Braking swings them forward (to the right). */
export class Straps {
  private readonly items: { img: Phaser.GameObjects.Image; spring: Spring }[] = [];

  constructor(scene: Phaser.Scene, cars: Phaser.GameObjects.Image[], container: Phaser.GameObjects.Container) {
    cars.forEach((car, ci) => {
      STRAP_X.forEach((x, i) => {
        const img = scene.add.image(car.x + x, car.y + STRAP_Y, SPRITES.strap.key).setOrigin(0.5, 0);
        container.add(img);
        this.items.push({ img, spring: new Spring(0.85 + ((i + ci) % 3) * 0.08, 0.12) });
      });
    });
  }

  /** feltKmhs: brake decel passengers feel. */
  update(feltKmhs: number, dt: number): void {
    for (const it of this.items) {
      // Forward swing = bottom to the right = counter-clockwise = negative angle in Phaser.
      const deg = it.spring.update(-feltKmhs * 7, dt);
      it.img.setAngle(deg < -40 ? -40 : deg > 40 ? 40 : deg);
    }
  }
}

/** Passengers waiting behind the yellow line: sway with the train's braking, fall, hop. */
export class Crew {
  private readonly people: {
    img: Phaser.GameObjects.Image;
    spring: Spring;
    wobble: number;
    stand: string;
    lean: string;
    baseX: number;
    fallen: boolean;
  }[] = [];

  constructor(
    private readonly scene: Phaser.Scene,
    markX: number,
  ) {
    for (const p of PLATFORM_CREW) {
      const img = scene.add
        .image(Math.round(markX + p.dx), LAYOUT.feetY, p.stand)
        .setOrigin(0.5, 1)
        .setDepth(5);
      this.people.push({
        img,
        spring: new Spring(1.1 + p.wobble * 0.15, 0.22),
        wobble: p.wobble,
        stand: p.stand,
        lean: p.lean,
        baseX: img.x,
        fallen: false,
      });
    }
  }

  /** A comedic "feel" link: the platform crowd reacts to how hard you brake. */
  update(feltKmhs: number, dt: number): void {
    for (const p of this.people) {
      if (p.fallen) continue;
      const x = p.spring.update(feltKmhs * 0.45 * p.wobble, dt);
      if (x > 0.7) p.img.setTexture(p.lean).setFlipX(false);
      else if (x < -0.7) p.img.setTexture(p.lean).setFlipX(true);
      else p.img.setTexture(p.stand).setFlipX(false);
      p.img.setX(Math.round(p.baseX + (x > 1.5 ? 1 : x < -1.5 ? -1 : 0)));
    }
  }

  /** A jolt (e.g. the kick at standstill) that knocks the springs. */
  jolt(amount: number): void {
    for (const p of this.people) p.spring.v += amount * p.wobble;
  }

  fall(): void {
    this.people.forEach((p, i) => {
      if (i % 2 === 1 && this.people.length > 2) return; // not everyone goes down
      p.fallen = true;
      p.img.setTexture(p.lean);
      this.scene.tweens.add({
        targets: p.img,
        angle: 90,
        x: p.baseX + 6,
        duration: 260,
        delay: i * 70,
        ease: 'Quad.easeIn',
      });
    });
  }

  hop(): void {
    this.people.forEach((p, i) => {
      this.scene.tweens.add({
        targets: p.img,
        y: LAYOUT.feetY - 4,
        duration: 110,
        delay: i * 60,
        yoyo: true,
        repeat: 1,
        ease: 'Quad.easeOut',
      });
    });
  }
}

/** The brake guide: a wide, soft zone (±8 m) where the train stops if the lever stays put. */
export class Guide {
  private readonly bands: Phaser.GameObjects.Rectangle[] = [];
  private readonly ghostMark: Phaser.GameObjects.Rectangle;

  constructor(scene: Phaser.Scene) {
    // Nested bands: darker toward the centre, no hard edge.
    const halfWidthsM = [8, 6, 4, 2];
    for (const hw of halfWidthsM) {
      this.bands.push(
        scene.add
          .rectangle(0, 176, hw * 2 * LAYOUT.pxPerM, 30, FX.guide, 0.16)
          .setOrigin(0.5, 0)
          .setDepth(4.5)
          .setVisible(false),
      );
    }
    // Result-screen marker: "where you'd have stopped".
    this.ghostMark = scene.add
      .rectangle(0, 176, 2, 30, FX.guideMiss, 0.8)
      .setOrigin(0.5, 0)
      .setDepth(4.6)
      .setVisible(false);
  }

  show(x: number | null, alpha: number): void {
    const on = x !== null && alpha > 0.01;
    for (const b of this.bands) {
      b.setVisible(on);
      if (on && x !== null) b.setX(Math.round(x)).setAlpha(alpha);
    }
  }

  markWouldHaveStopped(x: number): void {
    this.ghostMark.setX(Math.round(x)).setVisible(true);
  }
}

/** Wheel-slip sparks. */
export class Sparks {
  private readonly pool: { r: Phaser.GameObjects.Rectangle; vx: number; vy: number; life: number }[] =
    [];

  constructor(scene: Phaser.Scene) {
    for (let i = 0; i < 80; i++) {
      const r = scene.add
        .rectangle(0, 0, i % 2 === 0 ? 2 : 1, 1, i % 3 === 0 ? FX.sparkHot : FX.spark)
        .setDepth(2.5)
        .setVisible(false);
      this.pool.push({ r, vx: 0, vy: 0, life: 0 });
    }
  }

  emit(x: number, y: number, n: number): void {
    for (const p of this.pool) {
      if (n <= 0) break;
      if (p.life > 0) continue;
      p.life = 0.18 + Math.random() * 0.2;
      p.vx = -30 - Math.random() * 60;
      p.vy = -20 - Math.random() * 40;
      p.r.setPosition(x, y).setVisible(true);
      n--;
    }
  }

  update(dt: number): void {
    for (const p of this.pool) {
      if (p.life <= 0) continue;
      p.life -= dt;
      p.vy += 160 * dt;
      p.r.setPosition(p.r.x + p.vx * dt, p.r.y + p.vy * dt);
      if (p.life <= 0) p.r.setVisible(false);
    }
  }
}

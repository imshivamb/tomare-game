import * as Phaser from 'phaser';
import type { CastId } from '../../shared/stations';
import { CROWD_DX, FX, LAYOUT, SPRITES, STRAP_X, STRAP_Y, castSprite } from '../art';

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
    cheer: string;
    baseX: number;
    fallen: boolean;
    /** A reaction owns the sprite: the sway leaves it alone. */
    busy: boolean;
  }[] = [];

  constructor(
    private readonly scene: Phaser.Scene,
    markX: number,
    crowd: readonly CastId[],
  ) {
    for (const [i, dx] of CROWD_DX.entries()) {
      const p = { ...castSprite(crowd[i] ?? 'salaryman'), dx };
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
        cheer: p.cheer,
        baseX: img.x,
        fallen: false,
        busy: false,
      });
    }
  }

  /** A comedic "feel" link: the platform crowd reacts to how hard you brake. */
  update(feltKmhs: number, dt: number): void {
    for (const p of this.people) {
      if (p.fallen || p.busy) continue;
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

  /** PERFECT: arms up and a double hop, staggered along the platform. */
  cheer(): void {
    this.people.forEach((p, i) => {
      if (p.fallen) return;
      p.busy = true;
      p.img.setTexture(p.cheer).setFlipX(false).setX(p.baseX);
      this.scene.tweens.add({
        targets: p.img,
        y: LAYOUT.feetY - 4,
        duration: 110,
        delay: i * 60,
        yoyo: true,
        repeat: 2,
        ease: 'Quad.easeOut',
      });
    });
  }

  /** GREAT: a small approving nod (a 1-2 px dip, twice). */
  nod(): void {
    this.people.forEach((p, i) => {
      if (p.fallen) return;
      p.busy = true;
      p.img.setTexture(p.stand).setFlipX(false).setX(p.baseX);
      this.scene.tweens.add({
        targets: p.img,
        scaleY: 0.88,
        duration: 120,
        delay: 80 + i * 50,
        yoyo: true,
        repeat: 1,
        ease: 'Quad.easeInOut',
      });
    });
  }

  /** Overrun: everyone stumbles toward the front of the train, then shakes their head. */
  stumble(): void {
    this.people.forEach((p, i) => {
      if (p.fallen) return;
      p.busy = true;
      p.img.setTexture(p.lean).setFlipX(false);
      this.scene.tweens.add({
        targets: p.img,
        x: p.baseX + 3,
        angle: 10,
        duration: 140,
        delay: i * 40,
        yoyo: true,
        ease: 'Quad.easeOut',
        onComplete: () => {
          p.img.setTexture(p.stand).setX(p.baseX).setAngle(0);
          // Head shake: look left, right, left, right.
          for (let k = 0; k < 5; k++) {
            this.scene.time.delayedCall(250 + k * 130, () => p.img.setFlipX(k % 2 === 0));
          }
          this.scene.time.delayedCall(250 + 5 * 130, () => p.img.setFlipX(false));
        },
      });
    });
  }
}

/** Pixel-square confetti for PERFECT. */
export class Confetti {
  private readonly pool: {
    r: Phaser.GameObjects.Rectangle;
    vx: number;
    vy: number;
    life: number;
  }[] = [];

  constructor(scene: Phaser.Scene) {
    for (let i = 0; i < 90; i++) {
      const c = FX.confetti[i % FX.confetti.length] ?? FX.spark;
      const r = scene.add.rectangle(0, 0, 2, 2, c).setDepth(7).setVisible(false);
      this.pool.push({ r, vx: 0, vy: 0, life: 0 });
    }
  }

  burst(x: number, y: number): void {
    for (const p of this.pool) {
      p.life = 1.2 + Math.random() * 0.8;
      p.vx = (Math.random() - 0.5) * 140;
      p.vy = -60 - Math.random() * 110;
      p.r.setPosition(x + (Math.random() - 0.5) * 10, y).setVisible(true);
    }
  }

  update(dt: number): void {
    for (const p of this.pool) {
      if (p.life <= 0) continue;
      p.life -= dt;
      p.vy += 180 * dt;
      p.vx *= 1 - 1.5 * dt;
      // Whole art pixels only.
      p.r.setPosition(Math.round(p.r.x + p.vx * dt), Math.round(p.r.y + p.vy * dt));
      if (p.life <= 0) p.r.setVisible(false);
    }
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

/**
 * Rain streaks over the scene, angled by the train's speed (steeper when slow). Positions live in
 * a zoom-1 view-sized box and are mapped onto whatever the camera shows, in whole art pixels.
 */
export class Rain {
  private readonly g: Phaser.GameObjects.Graphics;
  private readonly drops: { x: number; y: number; len: number }[] = [];

  constructor(scene: Phaser.Scene) {
    this.g = scene.add.graphics().setDepth(8);
    for (let i = 0; i < 150; i++) {
      this.drops.push({ x: Math.random() * 600, y: Math.random() * 1000, len: 4 + Math.floor(Math.random() * 4) });
    }
  }

  update(dt: number, view: Phaser.Geom.Rectangle, kmh: number, w: number, h: number): void {
    const slope = Math.min(1.1, kmh / 36); // px left per px down
    const fall = 300;
    const g = this.g;
    g.clear();
    g.fillStyle(FX.rain, 0.6);
    const s = view.width / w;
    for (const d of this.drops) {
      d.y += fall * dt;
      d.x -= slope * fall * dt;
      if (d.y > h) d.y -= h;
      if (d.x < 0) d.x += w;
      if (d.x > w) d.x -= w;
      const sx = view.x + (d.x % w) * s;
      const sy = view.y + (d.y % h) * s;
      for (let i = 0; i < d.len; i++) g.fillRect(Math.round(sx - slope * i), Math.round(sy + i), 1, 1);
    }
  }
}

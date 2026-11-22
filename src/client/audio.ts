/**
 * Placeholder sound, generated with WebAudio. Mostly filtered noise; the only steady tone is the low
 * motor hum (60–180 Hz). Client-only: Math.random here never touches the sim.
 */

type Loop = { out: GainNode; filter: BiquadFilterNode };

type Nodes = {
  ctx: AudioContext;
  master: GainNode;
  noise: AudioBuffer;
  motorTone: OscillatorNode;
  motorToneGain: GainNode;
  motorNoise: Loop;
  hiss: Loop;
  screech: Loop;
  screech2: Loop;
  slip: Loop;
  slipLfoGain: GainNode;
};

const MASTER = 0.7;

export type SoundFrame = {
  speedKmh: number;
  /** Felt brake force, 0..1 of EB. */
  brake: number;
  /** 0 above 15 km/h → 1 at standstill. */
  tension: number;
  slipping: boolean;
};

export class Sound {
  private n: Nodes | null = null;
  private muted = false;

  get isMuted(): boolean {
    return this.muted;
  }

  /** Browsers only allow audio after a user gesture: call from the first tap / key press. */
  unlock(): void {
    if (this.n) {
      void this.n.ctx.resume();
      return;
    }
    const ctx = new AudioContext();
    const master = ctx.createGain();
    master.gain.value = this.muted ? 0 : MASTER;
    master.connect(ctx.destination);

    const noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

    const loop = (type: BiquadFilterType, freq: number, q: number): Loop => {
      const src = ctx.createBufferSource();
      src.buffer = noise;
      src.loop = true;
      src.loopStart = Math.random();
      const filter = ctx.createBiquadFilter();
      filter.type = type;
      filter.frequency.value = freq;
      filter.Q.value = q;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      src.connect(filter).connect(gain).connect(master);
      src.start(0, Math.random());
      return { out: gain, filter };
    };

    // Motor: low-passed noise + a quiet low tone that rises with speed.
    const motorNoise = loop('lowpass', 300, 0.7);
    const motorTone = ctx.createOscillator();
    motorTone.type = 'triangle';
    motorTone.frequency.value = 60;
    const motorToneGain = ctx.createGain();
    motorToneGain.gain.value = 0;
    motorTone.connect(motorToneGain).connect(master);
    motorTone.start();

    // Air-brake hiss.
    const hiss = loop('highpass', 2600, 0.5);
    // Brake screech at low speed: two narrow resonances on noise.
    const screech = loop('bandpass', 2150, 30);
    const screech2 = loop('bandpass', 3240, 40);
    // Wheel slip: a wobbling high squeal.
    const slip = loop('bandpass', 3700, 18);
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 9;
    const slipLfoGain = ctx.createGain();
    slipLfoGain.gain.value = 0;
    lfo.connect(slipLfoGain).connect(slip.filter.frequency);
    lfo.start();

    this.n = {
      ctx,
      master,
      noise,
      motorTone,
      motorToneGain,
      motorNoise,
      hiss,
      screech,
      screech2,
      slip,
      slipLfoGain,
    };
  }

  setMuted(m: boolean): void {
    this.muted = m;
    if (this.n) this.n.master.gain.setTargetAtTime(m ? 0 : MASTER, this.n.ctx.currentTime, 0.02);
  }

  /** Call every frame. */
  update(f: SoundFrame): void {
    const n = this.n;
    if (!n) return;
    const t = n.ctx.currentTime;
    const moving = f.speedKmh > 0.05;
    const sp = f.speedKmh > 60 ? 1 : f.speedKmh / 60;

    n.motorTone.frequency.setTargetAtTime(60 + 120 * sp, t, 0.08);
    n.motorToneGain.gain.setTargetAtTime(moving ? 0.035 * (0.3 + sp) : 0, t, 0.1);
    n.motorNoise.filter.frequency.setTargetAtTime(220 + 700 * sp, t, 0.1);
    n.motorNoise.out.gain.setTargetAtTime(moving ? 0.05 + 0.12 * sp : 0, t, 0.1);

    n.hiss.out.gain.setTargetAtTime(moving ? 0.09 * f.brake : 0, t, 0.08);

    const scr = moving && !f.slipping ? f.tension * f.brake * 0.35 : 0;
    n.screech.out.gain.setTargetAtTime(scr, t, 0.08);
    n.screech2.out.gain.setTargetAtTime(scr * 0.6, t, 0.08);

    n.slip.out.gain.setTargetAtTime(f.slipping && moving ? 0.5 : 0, t, 0.04);
    n.slipLfoGain.gain.setTargetAtTime(f.slipping ? 350 : 0, t, 0.05);
  }

  private burst(
    at: number,
    dur: number,
    type: BiquadFilterType,
    freq: number,
    q: number,
    vol: number,
  ): void {
    const n = this.n;
    if (!n) return;
    const src = n.ctx.createBufferSource();
    src.buffer = n.noise;
    const f = n.ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = n.ctx.createGain();
    g.gain.setValueAtTime(vol, at);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    src.connect(f).connect(g).connect(n.master);
    src.start(at, Math.random() * 1.5, dur + 0.02);
  }

  private tone(
    at: number,
    type: OscillatorType,
    f0: number,
    f1: number,
    dur: number,
    vol: number,
  ): void {
    const n = this.n;
    if (!n) return;
    const o = n.ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, at);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, at + dur);
    const g = n.ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(vol, at + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    o.connect(g).connect(n.master);
    o.start(at);
    o.stop(at + dur + 0.05);
  }

  private now(): number {
    return this.n ? this.n.ctx.currentTime : 0;
  }

  /** Crisp mechanical clack: a sharp click, a body thump, then the detent settling. */
  clack(): void {
    const t = this.now();
    this.burst(t, 0.018, 'bandpass', 1800, 1.5, 0.9);
    this.burst(t, 0.045, 'lowpass', 260, 1, 0.8);
    this.burst(t + 0.028, 0.012, 'bandpass', 3200, 3, 0.35);
  }

  /** Air release when the train comes to rest. */
  stopHiss(): void {
    const n = this.n;
    if (!n) return;
    const t = n.ctx.currentTime;
    const src = n.ctx.createBufferSource();
    src.buffer = n.noise;
    const bp = n.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(4200, t);
    bp.frequency.exponentialRampToValueAtTime(1800, t + 1.2);
    const g = n.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.22, t + 0.05);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.3);
    src.connect(bp).connect(g).connect(n.master);
    src.start(t, 0, 1.4);
  }

  /** Ticking clock: a dry wooden tick (alternating pitch, tick-tock). */
  clockTick(tock: boolean): void {
    this.burst(this.now(), 0.03, 'bandpass', tock ? 2300 : 3000, 6, 0.6);
  }

  /** Stamp thud: a heavy low hit with a papery slap. */
  stampThud(): void {
    const t = this.now();
    this.tone(t, 'sine', 110, 38, 0.25, 0.8);
    this.burst(t, 0.12, 'lowpass', 500, 0.8, 0.9);
    this.burst(t, 0.05, 'bandpass', 2400, 1, 0.25);
  }

  /** Short original station chime: three bell-ish notes, rising. */
  stationChime(): void {
    const t = this.now() + 0.15;
    const notes = [659.3, 830.6, 987.8]; // E5 G#5 B5
    notes.forEach((f, i) => {
      this.tone(t + i * 0.16, 'triangle', f, f, 0.9, 0.22);
      this.tone(t + i * 0.16, 'sine', f * 2, f * 2, 0.4, 0.05);
    });
  }

  /** Comedic record scratch: a band of noise swept fast up and down. */
  scratch(): void {
    const n = this.n;
    if (!n) return;
    const t = n.ctx.currentTime;
    const src = n.ctx.createBufferSource();
    src.buffer = n.noise;
    const f = n.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = 4;
    f.frequency.setValueAtTime(500, t);
    f.frequency.exponentialRampToValueAtTime(2600, t + 0.09);
    f.frequency.exponentialRampToValueAtTime(400, t + 0.2);
    f.frequency.exponentialRampToValueAtTime(1800, t + 0.28);
    f.frequency.exponentialRampToValueAtTime(300, t + 0.42);
    const g = n.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.9, t + 0.02);
    g.gain.setValueAtTime(0.9, t + 0.36);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.45);
    src.connect(f).connect(g).connect(n.master);
    src.start(t, 0, 0.5);
  }

  /** Passenger groan: a falling voice-ish buzz through two vowel formants. */
  groan(): void {
    const n = this.n;
    if (!n) return;
    const t = n.ctx.currentTime + 0.35;
    const o = n.ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(190, t);
    o.frequency.exponentialRampToValueAtTime(105, t + 0.9);
    const out = n.ctx.createGain();
    out.gain.setValueAtTime(0.0001, t);
    out.gain.exponentialRampToValueAtTime(0.25, t + 0.08);
    out.gain.exponentialRampToValueAtTime(0.0001, t + 1);
    for (const [fr, q] of [
      [600, 5],
      [1000, 6],
    ] as const) {
      const bp = n.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = fr;
      bp.Q.value = q;
      o.connect(bp).connect(out);
    }
    out.connect(n.master);
    o.start(t);
    o.stop(t + 1.05);
  }

  /** Streak broken: a glassy crack and a falling "bwomp". */
  streakBreak(): void {
    const t = this.now();
    this.burst(t, 0.25, 'highpass', 5000, 0.7, 0.35);
    this.tone(t, 'triangle', 330, 165, 0.35, 0.35);
    this.tone(t + 0.28, 'triangle', 220, 98, 0.5, 0.35);
  }

  /** Multiplier went up: two quick rising notes. */
  multiplierUp(): void {
    const t = this.now() + 0.1;
    this.tone(t, 'triangle', 784, 784, 0.25, 0.2);
    this.tone(t + 0.1, 'triangle', 1175, 1175, 0.35, 0.2);
  }

  /** Soft tick for counters counting up. */
  countTick(): void {
    this.burst(this.now(), 0.02, 'bandpass', 4200, 8, 0.35);
  }

  /** NEW BEST: a bright rising run, then a held chord. */
  newBest(): void {
    const t = this.now() + 0.05;
    const run = [523.3, 659.3, 784, 1046.5]; // C5 E5 G5 C6
    run.forEach((f, i) => this.tone(t + i * 0.07, 'triangle', f, f, 0.3, 0.2));
    for (const f of [1046.5, 1318.5, 1568]) this.tone(t + 0.3, 'triangle', f, f, 1.1, 0.12);
    this.burst(t + 0.3, 0.4, 'highpass', 7000, 0.7, 0.12);
  }

  /** Overrun: a heavy rumble under the scratch. */
  rumble(): void {
    this.burst(this.now(), 0.6, 'lowpass', 140, 0.8, 0.9);
  }

  /** Low thud for a fail banner. */
  thud(): void {
    this.tone(this.now(), 'sine', 120, 45, 0.3, 0.6);
  }

  /** Grade S: a double stamp slam and a bright fanfare. */
  gradeS(): void {
    const t = this.now();
    this.tone(t, 'sine', 130, 40, 0.35, 0.9);
    this.burst(t, 0.16, 'lowpass', 600, 0.8, 1);
    this.burst(t, 0.06, 'bandpass', 2400, 1, 0.3);
    const run = [523.3, 659.3, 784, 1046.5, 1318.5];
    run.forEach((f, i) => this.tone(t + 0.12 + i * 0.06, 'square', f, f, 0.18, 0.08));
    for (const f of [784, 1046.5, 1318.5, 1568]) this.tone(t + 0.45, 'triangle', f, f, 1.4, 0.14);
    this.burst(t + 0.45, 0.6, 'highpass', 7000, 0.7, 0.15);
  }

  /** Platform crowd cheer: a few rising voice-ish buzzes through a vowel formant and some claps. */
  cheer(): void {
    const n = this.n;
    if (!n) return;
    const t = n.ctx.currentTime + 0.05;
    for (const [f0, d] of [
      [220, 0],
      [262, 0.04],
      [196, 0.08],
      [294, 0.03],
    ] as const) {
      const o = n.ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(f0, t + d);
      o.frequency.exponentialRampToValueAtTime(f0 * 1.5, t + d + 0.25);
      o.frequency.exponentialRampToValueAtTime(f0 * 1.3, t + d + 0.6);
      const bp = n.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 900;
      bp.Q.value = 3;
      const g = n.ctx.createGain();
      g.gain.setValueAtTime(0.0001, t + d);
      g.gain.exponentialRampToValueAtTime(0.09, t + d + 0.06);
      g.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.7);
      o.connect(bp).connect(g).connect(n.master);
      o.start(t + d);
      o.stop(t + d + 0.75);
    }
    for (let i = 0; i < 8; i++) this.burst(t + 0.1 + i * 0.07 + (i % 3) * 0.013, 0.02, 'bandpass', 1500, 1.2, 0.3);
  }
}

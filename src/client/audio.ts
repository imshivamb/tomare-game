/**
 * Placeholder sound, all generated with WebAudio: motor whine, brake hiss, notch click, door chime.
 * Client-only (Math.random is fine here; nothing in this file affects the sim).
 */

type Nodes = {
  ctx: AudioContext;
  master: GainNode;
  motorA: OscillatorNode;
  motorB: OscillatorNode;
  motorFilter: BiquadFilterNode;
  motorGain: GainNode;
  rumbleGain: GainNode;
  hissFilter: BiquadFilterNode;
  hissGain: GainNode;
  noise: AudioBuffer;
};

const MASTER = 0.6;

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

    // Inverter-style motor whine: two detuned oscillators through a lowpass.
    const motorFilter = ctx.createBiquadFilter();
    motorFilter.type = 'lowpass';
    motorFilter.frequency.value = 1800;
    motorFilter.Q.value = 4;
    const motorGain = ctx.createGain();
    motorGain.gain.value = 0;
    motorFilter.connect(motorGain).connect(master);
    const motorA = ctx.createOscillator();
    motorA.type = 'sawtooth';
    const motorB = ctx.createOscillator();
    motorB.type = 'square';
    const bGain = ctx.createGain();
    bGain.gain.value = 0.35;
    motorA.connect(motorFilter);
    motorB.connect(bGain).connect(motorFilter);
    motorA.start();
    motorB.start();

    // Shared white-noise buffer for hiss, rumble and clicks.
    const noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

    // Wheel rumble: low noise, louder with speed.
    const rumble = ctx.createBufferSource();
    rumble.buffer = noise;
    rumble.loop = true;
    const rumbleFilter = ctx.createBiquadFilter();
    rumbleFilter.type = 'lowpass';
    rumbleFilter.frequency.value = 220;
    const rumbleGain = ctx.createGain();
    rumbleGain.gain.value = 0;
    rumble.connect(rumbleFilter).connect(rumbleGain).connect(master);
    rumble.start();

    // Brake hiss: band-passed noise, follows brake force.
    const hiss = ctx.createBufferSource();
    hiss.buffer = noise;
    hiss.loop = true;
    const hissFilter = ctx.createBiquadFilter();
    hissFilter.type = 'bandpass';
    hissFilter.frequency.value = 3200;
    hissFilter.Q.value = 0.8;
    const hissGain = ctx.createGain();
    hissGain.gain.value = 0;
    hiss.connect(hissFilter).connect(hissGain).connect(master);
    hiss.start();

    this.n = {
      ctx,
      master,
      motorA,
      motorB,
      motorFilter,
      motorGain,
      rumbleGain,
      hissFilter,
      hissGain,
      noise,
    };
  }

  setMuted(m: boolean): void {
    this.muted = m;
    if (this.n) this.n.master.gain.setTargetAtTime(m ? 0 : MASTER, this.n.ctx.currentTime, 0.02);
  }

  /** Call every frame. speedKmh 0..~80, brake 0..1 (applied decel / EB decel). */
  update(speedKmh: number, brake: number, timeScale: number): void {
    const n = this.n;
    if (!n) return;
    const t = n.ctx.currentTime;
    const moving = speedKmh > 0.05;
    // Pitch falls with speed; slow motion drops it a little further for the photo finish.
    const f = (90 + speedKmh * 9) * (0.75 + 0.25 * timeScale);
    n.motorA.frequency.setTargetAtTime(f, t, 0.05);
    n.motorB.frequency.setTargetAtTime(f * 1.503, t, 0.05);
    n.motorFilter.frequency.setTargetAtTime(600 + speedKmh * 30, t, 0.1);
    const fade = speedKmh < 4 ? speedKmh / 4 : 1;
    n.motorGain.gain.setTargetAtTime(moving ? (0.05 + 0.07 * brake) * fade : 0, t, 0.08);
    n.rumbleGain.gain.setTargetAtTime(moving ? 0.04 + speedKmh * 0.004 : 0, t, 0.1);
    n.hissGain.gain.setTargetAtTime(moving ? brake * 0.05 : 0, t, 0.1);
  }

  /** Lever notch click. */
  click(): void {
    const n = this.n;
    if (!n) return;
    const t = n.ctx.currentTime;
    const src = n.ctx.createBufferSource();
    src.buffer = n.noise;
    const hp = n.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 2500;
    const g = n.ctx.createGain();
    g.gain.setValueAtTime(0.5, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.03);
    src.connect(hp).connect(g).connect(n.master);
    src.start(t, Math.random(), 0.04);

    const o = n.ctx.createOscillator();
    o.type = 'square';
    o.frequency.value = 1400;
    const og = n.ctx.createGain();
    og.gain.setValueAtTime(0.06, t);
    og.gain.exponentialRampToValueAtTime(0.001, t + 0.02);
    o.connect(og).connect(n.master);
    o.start(t);
    o.stop(t + 0.03);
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
    g.gain.exponentialRampToValueAtTime(0.25, t + 0.05);
    g.gain.exponentialRampToValueAtTime(0.001, t + 1.4);
    src.connect(bp).connect(g).connect(n.master);
    src.start(t, 0, 1.5);
  }

  /** Door chime: an original two-note figure, then a softer echo. */
  chime(): void {
    const n = this.n;
    if (!n) return;
    const t0 = n.ctx.currentTime + 0.05;
    const notes: [number, number, number][] = [
      [784, 0, 0.22], // G5
      [622, 0.28, 0.22], // D#5
      [784, 0.62, 0.1],
      [622, 0.9, 0.1],
    ];
    for (const [freq, at, vol] of notes) {
      const o = n.ctx.createOscillator();
      o.type = 'sine';
      o.frequency.value = freq;
      const g = n.ctx.createGain();
      const t = t0 + at;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.9);
      o.connect(g).connect(n.master);
      o.start(t);
      o.stop(t + 1);
    }
  }

  /** Low thud for a fail banner. */
  thud(): void {
    const n = this.n;
    if (!n) return;
    const t = n.ctx.currentTime;
    const o = n.ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.setValueAtTime(140, t);
    o.frequency.exponentialRampToValueAtTime(50, t + 0.25);
    const g = n.ctx.createGain();
    g.gain.setValueAtTime(0.4, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
    o.connect(g).connect(n.master);
    o.start(t);
    o.stop(t + 0.35);
  }

  /** Short tick for the cm counter. */
  tick(): void {
    const n = this.n;
    if (!n) return;
    const t = n.ctx.currentTime;
    const o = n.ctx.createOscillator();
    o.type = 'square';
    o.frequency.value = 2200;
    const g = n.ctx.createGain();
    g.gain.setValueAtTime(0.03, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.015);
    o.connect(g).connect(n.master);
    o.start(t);
    o.stop(t + 0.02);
  }
}

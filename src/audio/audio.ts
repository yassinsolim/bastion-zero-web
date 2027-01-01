import type { Game } from '../sim/game';
import { laserRamp } from '../turrets/specs';

type Cue = 'pulse' | 'tesla' | 'cryo' | 'launch' | 'blast' | 'rail' | 'kill' | 'crush' | 'leak' | 'charge' | 'strike' | 'build' | 'upgrade' | 'sell' | 'refuse' | 'wave' | 'boss' | 'clear' | 'won' | 'lost' | 'click';

/** Seconds that must pass before the same cue may sound again, so a big battle stays readable. */
const GAP: Partial<Record<Cue, number>> = { pulse: 0.055, tesla: 0.09, cryo: 0.16, launch: 0.09, blast: 0.08, rail: 0.12, kill: 0.05, crush: 0.1, leak: 0.15 };

/** Every sound is made here from oscillators and noise. */
export class Sound {
  private ctx: AudioContext | null = null;
  private out!: GainNode;
  private noise!: AudioBuffer;
  private hum!: { gain: GainNode; low: OscillatorNode; high: OscillatorNode; filter: BiquadFilterNode };
  private meter!: AnalyserNode;
  private readonly last = new Map<Cue, number>();
  private silent = false;

  /** Browsers allow sound only after a click or key press; call this from one. */
  wake(): void {
    if (this.ctx) { if (this.ctx.state === 'suspended') void this.ctx.resume(); return; }
    const ctx = (this.ctx = new AudioContext()), squeeze = ctx.createDynamicsCompressor();
    squeeze.threshold.value = -16;
    squeeze.ratio.value = 8;
    this.out = ctx.createGain();
    this.out.gain.value = this.silent ? 0 : 0.55;
    this.meter = ctx.createAnalyser();
    this.out.connect(squeeze).connect(this.meter).connect(ctx.destination);
    this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;

    const gain = ctx.createGain(), filter = ctx.createBiquadFilter(), low = ctx.createOscillator(), high = ctx.createOscillator();
    gain.gain.value = 0;
    filter.type = 'lowpass';
    filter.frequency.value = 500;
    low.type = 'sawtooth';
    high.type = 'square';
    low.frequency.value = 70;
    high.frequency.value = 140.6;
    low.connect(filter);
    high.connect(filter);
    filter.connect(gain).connect(this.out);
    low.start();
    high.start();
    this.hum = { gain, low, high, filter };
    this.bed();
  }

  get muted(): boolean { return this.silent; }
  set muted(v: boolean) {
    this.silent = v;
    if (this.ctx) this.out.gain.setTargetAtTime(v ? 0 : 0.55, this.ctx.currentTime, 0.02);
  }

  /** Loudest sample of the last moment, 0 to 1. */
  get level(): number {
    if (!this.ctx) return 0;
    const d = new Float32Array(this.meter.fftSize);
    this.meter.getFloatTimeDomainData(d);
    return d.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  }

  /** Plays what just happened in the game. */
  hear(game: Game, running: boolean): void {
    for (const e of game.events) {
      switch (e.type) {
        case 'shot': this.play('pulse'); break;
        case 'arc': this.play('tesla'); break;
        case 'frost': this.play('cryo'); break;
        case 'launch': case 'blast': case 'rail': case 'leak': case 'strike': case 'won': case 'lost': this.play(e.type); break;
        case 'kill': this.play(e.enemy.kind === 'swarm' || e.enemy.kind === 'runner' ? 'kill' : 'crush'); break;
        case 'strikeCalled': this.play('charge'); break;
        case 'built': this.play('build'); break;
        case 'upgraded': this.play('upgrade'); break;
        case 'sold': this.play('sell'); break;
        case 'wave': this.play(e.n % 5 ? 'wave' : 'boss'); break;
        case 'cleared': this.play('clear'); break;
      }
    }
    if (!this.ctx) return;
    let heat = 0, n = 0;
    if (running) for (const t of game.towers) if (t.target?.alive) { n++; heat = Math.max(heat, (laserRamp(t.held) - 1) / 2); }
    const now = this.ctx.currentTime, h = this.hum;
    h.gain.gain.setTargetAtTime(n ? 0.05 + heat * 0.06 + Math.min(n, 5) * 0.006 : 0, now, 0.06);
    h.low.frequency.setTargetAtTime(70 + heat * 75, now, 0.1);
    h.high.frequency.setTargetAtTime(140.6 + heat * 151, now, 0.1);
    h.filter.frequency.setTargetAtTime(420 + heat * 1900, now, 0.1);
  }

  play(cue: Cue): void {
    const ctx = this.ctx;
    if (!ctx || this.silent) return;
    const t = ctx.currentTime;
    if (t - (this.last.get(cue) ?? -1) < (GAP[cue] ?? 0)) return;
    this.last.set(cue, t);
    const r = 0.94 + Math.random() * 0.12;
    switch (cue) {
      case 'pulse': this.tone('square', 620 * r, 150, 0.06, 0.1); this.hiss('highpass', 2600, 2600, 0.035, 0.12); break;
      case 'tesla': for (let i = 0; i < 5; i++) this.hiss('bandpass', 2400 + Math.random() * 3800, 900, 0.035, 0.26, i * 0.028 + Math.random() * 0.012, 3); this.tone('sawtooth', 110 * r, 60, 0.16, 0.09); break;
      case 'cryo': [1568, 2093, 2637, 3136].forEach((f, i) => this.tone('sine', f * r, f * r, 0.5, 0.035, i * 0.03)); this.hiss('highpass', 5000, 8000, 0.3, 0.04); break;
      case 'launch': this.tone('sine', 170 * r, 48, 0.22, 0.5); this.hiss('lowpass', 900, 200, 0.14, 0.22); break;
      case 'blast': this.tone('sine', 105 * r, 30, 0.42, 0.55); this.hiss('lowpass', 2200, 130, 0.5, 0.42); break;
      case 'rail': this.hiss('highpass', 1500, 5000, 0.07, 0.55); this.tone('sawtooth', 2600 * r, 90, 0.19, 0.2); this.tone('sine', 95, 38, 0.3, 0.4); break;
      case 'kill': this.hiss('bandpass', 1500 * r, 500, 0.08, 0.2, 0, 1.5); this.tone('triangle', 420 * r, 120, 0.08, 0.1); break;
      case 'crush': this.hiss('lowpass', 2600, 250, 0.28, 0.3); this.tone('triangle', 210 * r, 50, 0.24, 0.24); break;
      case 'leak': this.tone('sawtooth', 300, 140, 0.34, 0.16); this.tone('sawtooth', 212, 99, 0.34, 0.16); break;
      case 'charge': this.tone('sine', 180, 1900, 0.7, 0.16); this.hiss('bandpass', 400, 5200, 0.7, 0.12, 0, 2); break;
      case 'strike': this.hiss('lowpass', 6500, 90, 1.7, 0.85); this.tone('sine', 76, 24, 1.5, 0.85); this.tone('sawtooth', 230, 36, 0.9, 0.24); break;
      case 'build': this.tone('triangle', 190, 90, 0.09, 0.3); this.hiss('bandpass', 1900, 1900, 0.03, 0.25, 0.03, 4); this.tone('sine', 660, 660, 0.09, 0.07, 0.05); break;
      case 'upgrade': [523, 784, 1047].forEach((f, i) => this.tone('triangle', f, f, 0.16, 0.12, i * 0.065)); break;
      case 'sell': this.tone('triangle', 784, 392, 0.16, 0.14); this.hiss('bandpass', 900, 400, 0.14, 0.14); break;
      case 'refuse': this.tone('square', 150, 130, 0.09, 0.12); this.tone('square', 150, 120, 0.11, 0.12, 0.11); break;
      case 'wave': [196, 294].forEach((f, i) => this.tone('sawtooth', f, f, 0.34, 0.07, i * 0.15)); break;
      case 'boss': [98, 92.5, 98].forEach((f, i) => { this.tone('sawtooth', f, f * 0.97, 0.55, 0.15, i * 0.5); this.tone('square', f * 1.5, f * 1.45, 0.5, 0.04, i * 0.5); }); break;
      case 'clear': [392, 494, 587].forEach((f) => this.tone('triangle', f, f, 0.6, 0.06)); break;
      case 'won': [392, 494, 587, 784, 988].forEach((f, i) => this.tone('triangle', f, f, 0.9, 0.12, i * 0.13)); break;
      case 'lost': [294, 277, 233, 147].forEach((f, i) => this.tone('sawtooth', f, f * 0.96, 0.7, 0.1, i * 0.25)); break;
      case 'click': this.tone('sine', 880, 700, 0.035, 0.08); break;
    }
  }

  private envelope(at: number, time: number, gain: number): GainNode {
    const g = this.ctx!.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(gain, at + Math.min(0.006, time / 4));
    g.gain.exponentialRampToValueAtTime(0.0001, at + time);
    g.connect(this.out);
    return g;
  }

  private tone(type: OscillatorType, from: number, to: number, time: number, gain: number, delay = 0): void {
    const at = this.ctx!.currentTime + delay, o = this.ctx!.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(from, at);
    o.frequency.exponentialRampToValueAtTime(to, at + time);
    o.connect(this.envelope(at, time, gain));
    o.start(at);
    o.stop(at + time + 0.02);
  }

  private hiss(type: BiquadFilterType, from: number, to: number, time: number, gain: number, delay = 0, q = 0.7): void {
    const at = this.ctx!.currentTime + delay, s = this.ctx!.createBufferSource(), f = this.ctx!.createBiquadFilter();
    s.buffer = this.noise;
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(from, at);
    f.frequency.exponentialRampToValueAtTime(to, at + time);
    s.connect(f).connect(this.envelope(at, time, gain));
    s.start(at, Math.random());
    s.stop(at + time + 0.02);
  }

  /** Wind and a far-off reactor under everything. */
  private bed(): void {
    const ctx = this.ctx!, wind = ctx.createBufferSource(), band = ctx.createBiquadFilter(), level = ctx.createGain(), sway = ctx.createOscillator(), depth = ctx.createGain();
    wind.buffer = this.noise;
    wind.loop = true;
    band.type = 'bandpass';
    band.frequency.value = 320;
    band.Q.value = 0.8;
    level.gain.value = 0.03;
    sway.frequency.value = 0.07;
    depth.gain.value = 140;
    sway.connect(depth).connect(band.frequency);
    wind.connect(band).connect(level).connect(this.out);
    wind.start();
    sway.start();
    for (const f of [55, 55.3]) {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = f;
      g.gain.value = 0.05;
      o.connect(g).connect(this.out);
      o.start();
    }
  }
}

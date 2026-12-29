// Every sound is synthesised here: ringing partials for metal, filtered noise for plastic, springs and rolling.
import { TOP_SPEED } from './sim/machine.ts';

const VOLUME = 0.85;
/** Partials of a small steel part, the ball itself and a struck bell. None of them are whole-number harmonics. */
const PART = [1, 2.76, 5.4];
const BELL = [0.5, 1, 1.19, 1.5, 2, 2.67, 3.98];
const WIRE = [1, 1.93, 3.1];
const MAX_VOICES = 36;
/** Pull distance between two clicks of the spring. */
const COIL_STEP = 0.045;

interface Ring {
  pitch: number;
  level: number;
  seconds: number;
  pan?: number;
  partials?: readonly number[];
  click?: number;
  delay?: number;
  second?: OscillatorType;
}

export class Sound {
  private on: boolean;
  private context?: AudioContext;
  private master!: GainNode;
  private bus!: GainNode;
  private noise!: AudioBuffer;
  private rollGain!: GainNode;
  private rollTone!: BiquadFilterNode;
  private tension!: GainNode;
  private tensionTone!: BiquadFilterNode;
  private voices: number[] = [];
  private coil = 0;
  private drawn = 0;

  constructor(on: boolean) {
    this.on = on;
  }

  get enabled(): boolean {
    return this.on;
  }

  set enabled(on: boolean) {
    this.on = on;
    if (this.context) this.master.gain.setTargetAtTime(on ? VOLUME : 0, this.context.currentTime, 0.02);
  }

  /** Browsers only allow sound after a gesture, so this is called from every one of them. */
  unlock(): void {
    if (!this.context) this.build();
    if (this.context!.state === 'suspended' && !document.hidden) void this.context!.resume();
  }

  /** Quiet while the page is in the background. */
  pause(hidden: boolean): void {
    if (this.context) void (hidden ? this.context.suspend() : this.context.resume());
  }

  /** Called every frame with the plunger's position: the coils creak and tick as they close up. */
  spring(pull: number): void {
    if (!this.context) return;
    const now = this.context.currentTime;
    const moving = Math.min(1, Math.abs(pull - this.drawn) * 45);
    this.drawn = pull;
    this.tension.gain.setTargetAtTime(pull > 0.01 ? moving * (0.012 + 0.03 * pull) : 0, now, 0.03);
    this.tensionTone.frequency.setTargetAtTime(900 + 1500 * pull, now, 0.03);
    const coil = Math.floor(Math.max(0, pull) / COIL_STEP);
    if (coil > this.coil) {
      this.ring({ pitch: 1500 + 950 * pull, level: 0.05 + 0.05 * pull, seconds: 0.05, pan: 0.5, partials: WIRE, click: 0.8 });
    }
    this.coil = coil;
  }

  /** The spring lets go; with a ball on the tip there is steel on steel as well. */
  snap(power: number, loaded: boolean): void {
    if (!this.audible()) return;
    const { context } = this;
    const start = context!.currentTime;
    // The spring keeps singing for a moment, falling in pitch.
    const twang = new OscillatorNode(context!, { type: 'triangle', frequency: 420 + 260 * power });
    twang.frequency.exponentialRampToValueAtTime(150, start + 0.16);
    twang.connect(envelope(context!, this.bus, start, 0.16 + 0.14 * power, 0.2));
    twang.start(start);
    twang.stop(start + 0.22);
    this.burst(start, 0.22 + 0.2 * power, 0.03, 2600, 0.5);
    this.ring({ pitch: 196, level: 0.35 * power + 0.12, seconds: 0.09, pan: 0.5, partials: [1, 1.7], click: 0.4 });
    if (loaded) this.ring({ pitch: 2350, level: 0.2 + 0.3 * power, seconds: 0.16, pan: 0.5, partials: [1, 1.58, 2.44], click: 1.3 });
  }

  /** Called every frame with the speed of the ball rolling along the arch, or 0. */
  roll(speed: number): void {
    if (!this.context) return;
    const now = this.context.currentTime;
    const share = Math.min(1, speed / TOP_SPEED);
    this.rollGain.gain.setTargetAtTime(share * 0.17, now, speed > 0 ? 0.012 : 0.05);
    if (share > 0) this.rollTone.frequency.setTargetAtTime(1300 + 4200 * share, now, 0.02);
  }

  /** The coil slams the flipper against its stop; letting go is softer. */
  flipper(up: boolean, pan: number): void {
    if (!this.audible()) return;
    if (up) this.knock(105, 0.42, 0.07);
    this.ring({ pitch: (up ? 240 : 180) * vary(0.05), level: up ? 0.3 : 0.12, seconds: 0.055, pan, partials: [1, 2.3, 3.7], click: up ? 1.1 : 0.7 });
  }

  /** A solenoid thump with a chime on top; each bumper has its own note. */
  bumper(id: number, pan: number): void {
    if (!this.audible()) return;
    this.knock(165, 0.5, 0.09);
    this.ring({ pitch: [784, 988, 1175][id % 3], level: 0.24, seconds: 0.5, pan, partials: PART, click: 0.8, second: 'triangle' });
  }

  sling(pan: number): void {
    if (!this.audible()) return;
    this.knock(210, 0.42, 0.07);
    this.ring({ pitch: 520 * vary(0.03), level: 0.2, seconds: 0.09, pan, partials: [1, 1.5], click: 1.2 });
  }

  /** A target drops through the playfield. */
  target(pan: number): void {
    this.ring({ pitch: 300, level: 0.3, seconds: 0.06, pan, partials: [1, 2.2], click: 1.2 });
    this.bell(1318, 0.16, 0.03, 0.5);
  }

  spin(): void {
    this.ring({ pitch: 1900 * vary(0.02), level: 0.13, seconds: 0.05, pan: -0.6, partials: WIRE, click: 0.9 });
  }

  lane(): void {
    this.bell(1568, 0.14, 0, 0.45);
  }

  /** A rising run for a finished set, longer for the jackpot. */
  fanfare(jackpot: boolean): void {
    const tune = jackpot ? [1046, 1318, 1568, 2093, 1568, 2093, 2637] : [1046, 1318, 1568];
    tune.forEach((pitch, i) => this.bell(pitch, 0.22, 0.06 + i * 0.1, jackpot ? 1.3 : 0.7));
  }

  hole(): void {
    this.tap(8, 0.5);
    this.ring({ pitch: 140, level: 0.3, seconds: 0.16, pan: 0.5, partials: [1, 1.6], delay: 0.03 });
  }

  eject(pan = 0.5): void {
    if (!this.audible()) return;
    this.knock(180, 0.5, 0.08);
    this.ring({ pitch: 900, level: 0.16, seconds: 0.1, pan, partials: WIRE, click: 1 });
  }

  /** The ball is gone: two notes that go down. */
  drain(): void {
    [392, 311].forEach((pitch, i) => this.ring({ pitch, level: 0.2, seconds: 0.35, partials: [1, 2, 3], delay: i * 0.16, second: 'triangle' }));
  }

  bonus(): void {
    for (let i = 0; i < 6; i++) this.bell(880 + i * 70, 0.12, 0.45 + i * 0.09, 0.3);
  }

  wire(speed: number, pan: number): void {
    const force = Math.min(1, speed / 6);
    this.ring({ pitch: 1180 * vary(0.06), level: 0.06 + 0.2 * force, seconds: 0.14, pan, partials: WIRE, click: 0.5 });
  }

  /** Steel on hollow plastic. */
  tap(speed: number, pan: number): void {
    const force = Math.min(1, speed / 8);
    this.ring({ pitch: 330 * vary(0.12), level: 0.06 + 0.24 * force, seconds: 0.05, pan, partials: [1, 2.2], click: 0.9 });
  }

  rubber(speed: number, pan: number): void {
    this.ring({ pitch: 150 * vary(0.05), level: 0.12 + 0.03 * Math.min(8, speed), seconds: 0.11, pan, partials: [1, 1.5] });
  }

  gate(): void {
    this.ring({ pitch: 1750, level: 0.12, seconds: 0.09, pan: 0.4, partials: WIRE, click: 0.8 });
    this.ring({ pitch: 1420, level: 0.08, seconds: 0.08, pan: 0.4, partials: WIRE, click: 0.8, delay: 0.07 });
  }

  /** The case knocks on the table. */
  thump(): void {
    if (!this.audible()) return;
    this.knock(130, 0.5, 0.17);
    this.burst(this.context!.currentTime, 0.18, 0.05, 700, 0);
  }

  tilt(): void {
    for (let i = 0; i < 3; i++) this.buzz(118, i * 0.2, 0.13);
  }

  over(record: boolean): void {
    const tune = record ? [1046, 1318, 1568, 2093] : [1046, 784];
    tune.forEach((pitch, i) => this.bell(pitch, 0.16, 0.7 + i * 0.16, 0.9));
  }

  /** A dull blow that falls in pitch: a coil's plunger, or the whole case. */
  private knock(pitch: number, level: number, seconds: number): void {
    const start = this.context!.currentTime;
    const body = new OscillatorNode(this.context!, { frequency: pitch });
    body.frequency.exponentialRampToValueAtTime(pitch * 0.45, start + seconds * 0.7);
    body.connect(envelope(this.context!, this.bus, start, level, seconds));
    body.start(start);
    body.stop(start + seconds + 0.03);
  }

  /** The hammer strikes the brass dome: a tick, then a cluster of slowly beating partials. */
  private bell(pitch: number, level: number, delay: number, seconds: number): void {
    this.ring({ pitch, level, seconds, partials: BELL, click: 0.35, delay });
  }

  private audible(): boolean {
    if (!this.context || !this.on || this.context.state !== 'running') return false;
    const now = this.context.currentTime;
    this.voices = this.voices.filter((end) => end > now);
    return this.voices.length < MAX_VOICES;
  }

  private ring({ pitch, level, seconds, pan = 0, partials = PART, click = 0, delay = 0, second = 'sine' }: Ring): void {
    if (!this.audible()) return;
    const context = this.context!;
    const start = context.currentTime + delay;
    this.voices.push(start + seconds);
    const out = new StereoPannerNode(context, { pan: Math.max(-0.8, Math.min(0.8, pan)) });
    out.connect(this.bus);
    let longest: OscillatorNode | undefined;
    partials.forEach((ratio, i) => {
      const frequency = pitch * ratio * vary(0.004);
      if (frequency > 15000) return;
      // Higher partials start quieter and die first.
      const ringing = seconds / (1 + i * 0.5);
      const tone = new OscillatorNode(context, { type: i === 1 ? second : 'sine', frequency });
      tone.connect(envelope(context, out, start, (level * 0.6) / (1 + i * 0.7), ringing));
      tone.start(start);
      tone.stop(start + ringing + 0.02);
      longest ??= tone;
    });
    if (click > 0) this.burst(start, level * click, 0.012, 6200, pan);
    longest?.addEventListener('ended', () => out.disconnect());
  }

  private burst(start: number, level: number, seconds: number, frequency: number, pan: number): void {
    const context = this.context!;
    const source = new AudioBufferSourceNode(context, { buffer: this.noise });
    const filter = new BiquadFilterNode(context, { type: 'bandpass', frequency, Q: 0.8 });
    const out = new StereoPannerNode(context, { pan: Math.max(-0.8, Math.min(0.8, pan)) });
    source.connect(filter).connect(envelope(context, out, start, level, seconds));
    out.connect(this.bus);
    source.start(start, Math.random() * 0.5, seconds + 0.03);
    source.addEventListener('ended', () => out.disconnect());
  }

  private buzz(frequency: number, delay: number, seconds: number): void {
    if (!this.audible()) return;
    const context = this.context!;
    const start = context.currentTime + delay;
    const tone = new OscillatorNode(context, { type: 'square', frequency });
    const soften = new BiquadFilterNode(context, { type: 'lowpass', frequency: 1400 });
    tone.connect(soften).connect(envelope(context, this.bus, start, 0.17, seconds));
    tone.start(start);
    tone.stop(start + seconds + 0.02);
  }

  private build(): void {
    const context = new AudioContext({ latencyHint: 'interactive' });
    this.context = context;
    this.noise = context.createBuffer(1, context.sampleRate, context.sampleRate);
    const samples = this.noise.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;

    this.master = new GainNode(context, { gain: this.on ? VOLUME : 0 });
    this.master.connect(context.destination);
    const limiter = new DynamicsCompressorNode(context, { threshold: -14, knee: 10, ratio: 10, attack: 0.002, release: 0.12 });
    limiter.connect(this.master);
    this.bus = new GainNode(context, { gain: 0.95 });
    this.bus.connect(limiter);

    // The small hollow of a plastic case.
    const length = Math.floor(context.sampleRate * 0.16);
    const hollow = context.createBuffer(2, length, context.sampleRate);
    for (let channel = 0; channel < 2; channel++) {
      const tail = hollow.getChannelData(channel);
      for (let i = 0; i < length; i++) tail[i] = (Math.random() * 2 - 1) * (1 - i / length) ** 4;
    }
    const room = new ConvolverNode(context, { buffer: hollow });
    this.bus.connect(new GainNode(context, { gain: 0.22 })).connect(room).connect(limiter);

    this.rollGain = new GainNode(context, { gain: 0 });
    this.rollTone = new BiquadFilterNode(context, { type: 'bandpass', frequency: 2000, Q: 2.2 });
    this.loop(this.rollTone, this.rollGain, limiter);
    this.tension = new GainNode(context, { gain: 0 });
    this.tensionTone = new BiquadFilterNode(context, { type: 'bandpass', frequency: 1200, Q: 9 });
    this.loop(this.tensionTone, this.tension, limiter);
  }

  private loop(filter: AudioNode, gain: AudioNode, out: AudioNode): void {
    const source = new AudioBufferSourceNode(this.context!, { buffer: this.noise, loop: true });
    source.connect(filter).connect(gain).connect(out);
    source.start();
  }
}

/** A gain that jumps to `level` and decays to silence over `seconds`. */
function envelope(context: AudioContext, out: AudioNode, start: number, level: number, seconds: number): GainNode {
  const gain = new GainNode(context, { gain: 0 });
  gain.gain.setValueAtTime(0, start);
  gain.gain.linearRampToValueAtTime(level, start + 0.0015);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + seconds);
  gain.connect(out);
  return gain;
}

/** A random factor within `amount` of 1. */
function vary(amount: number): number {
  return 1 + (Math.random() * 2 - 1) * amount;
}

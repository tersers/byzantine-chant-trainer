/**
 * Reference audio, synthesised as a small choir holding a vowel. One synthetic voice sounds
 * robotic because nothing hides how regular it is; several singers, each with their own
 * vibrato, slow pitch drift, slightly different voice and place in the room, blend into
 * something that sounds sung. The drone's singers also stop to breathe in turn and come back
 * in from just under the note, as isokrates do.
 *
 * Each singer is a sawtooth "glottal" source through vowel formants. Formants put most of the
 * energy between about 500 Hz and 3 kHz, which laptop and phone speakers play well even when
 * Ni itself (often 90 to 130 Hz) is below their range; the ear still hears the fundamental.
 */

/** A vowel for a bass voice: five formants, each centre (Hz), bandwidth (Hz) and level (dB). */
interface Vowel {
  freq: readonly number[];
  bw: readonly number[];
  db: readonly number[];
}

/**
 * The five vowels of Greek, from the standard bass-voice formant tables (as used by Csound and
 * by the Ison drone synth). A bass suits notes around Ni, about 100 Hz.
 */
export const VOWELS = {
  a: { freq: [600, 1040, 2250, 2450, 2750], bw: [60, 70, 110, 120, 130], db: [0, -7, -9, -9, -20] },
  e: { freq: [400, 1620, 2400, 2800, 3100], bw: [40, 80, 100, 120, 120], db: [0, -12, -9, -12, -18] },
  i: { freq: [250, 1750, 2600, 3050, 3340], bw: [60, 90, 100, 120, 120], db: [0, -30, -16, -22, -28] },
  o: { freq: [400, 750, 2400, 2600, 2900], bw: [40, 80, 100, 120, 120], db: [0, -11, -21, -20, -40] },
  u: { freq: [350, 600, 2400, 2675, 2950], bw: [40, 80, 100, 120, 120], db: [0, -20, -32, -28, -36] },
} as const satisfies Record<string, Vowel>;

/** Loudness trim per vowel, measured so the vowels come out about equally loud. */
const VOWEL_TRIM = new Map<Vowel, number>([
  [VOWELS.a, 1],
  [VOWELS.e, 1],
  [VOWELS.i, 1],
  [VOWELS.o, 1],
  [VOWELS.u, 1],
]);

/**
 * Detunes in cents for `n` voices: evenly spread across ±`spread`, so their average is exactly
 * zero and the choir as a whole sits on the note.
 */
export function choirDetunes(n: number, spread: number): number[] {
  if (n === 1) return [0];
  return Array.from({ length: n }, (_, i) => -spread + (2 * spread * i) / (n - 1));
}

/** Peak level of a tone, and of the drone (kept lower so it supports rather than covers). */
const TONE_LEVEL = 1;
const DRONE_LEVEL = 0.32;
/** Make-up gain for the formant bank, whose narrow filters pass only part of the source. */
const FORMANT_GAIN = 6;
/** Gain after the limiter (its threshold is -8 dB, so peaks land around 0.8). */
const MAKEUP = 1.25;
/** How much of the sound goes to the room. */
const REVERB_MIX = 0.22;

interface SingerOptions {
  vowel: Vowel;
  /** Fixed detune in cents. */
  detune: number;
  /** Vibrato rate (Hz) and depth (cents each way), faded in after `vibratoDelay` seconds. */
  vibratoRate: number;
  vibratoDepth: number;
  vibratoDelay: number;
  /** Slow wander in pitch: rate (Hz) and depth (cents). */
  driftRate: number;
  driftDepth: number;
  /** Scales the formants: above 1 a smaller voice, below 1 a bigger one. */
  size: number;
  /** -1 (left) to 1 (right). */
  pan: number;
  /** Breath noise relative to the voiced sound. */
  breath: number;
}

/** One running singer: `level` fades them in and out, `pitch` bends them (cents). */
interface Singer {
  level: GainNode;
  pitch: AudioParam;
  stop(at: number): void;
}

const rand = (lo: number, hi: number) => lo + Math.random() * (hi - lo);

/** Reference tones: a held note sung by a small choir, and an optional ison drone on Ni. */
export class ReferenceAudio {
  private drone: { singers: Singer[]; gain: GainNode; timers: number[] } | null = null;
  private droneHz: number | null = null;
  private noise: AudioBuffer | null = null;
  /** Dry and reverb paths meet in a limiter, so a tone over the drone can't clip. */
  private readonly out: AudioNode;

  constructor(private ctx: AudioContext | OfflineAudioContext) {
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -8;
    limiter.knee.value = 4;
    limiter.ratio.value = 20;
    limiter.attack.value = 0.001;
    limiter.release.value = 0.2;
    // The limiter holds peaks down so the make-up gain can bring the choir up to a level that
    // small speakers play clearly.
    const makeup = ctx.createGain();
    makeup.gain.value = MAKEUP;
    limiter.connect(makeup).connect(ctx.destination);

    const bus = ctx.createGain();
    bus.connect(limiter);
    const room = ctx.createConvolver();
    room.buffer = this.roomImpulse(1.8);
    const wet = ctx.createGain();
    wet.gain.value = REVERB_MIX;
    bus.connect(room).connect(wet).connect(limiter);
    this.out = bus;
  }

  /**
   * Sing the note at `hz` on an open "ah", the most audible vowel on small speakers (a bass
   * "ee" or "oo" puts almost all its energy below what a laptop can play). Returns how long
   * scoring should stay paused (tone plus a 400 ms tail for the room), because the microphone
   * hears the speakers when echo cancellation is off.
   */
  playTone(hz: number, seconds = 1.4): number {
    this.resume();
    const t = this.ctx.currentTime;
    const vowel = VOWELS.a;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(TONE_LEVEL * 0.8, t + 0.12);
    gain.gain.linearRampToValueAtTime(TONE_LEVEL, t + 0.4);
    gain.gain.setValueAtTime(TONE_LEVEL, t + seconds - 0.2);
    gain.gain.linearRampToValueAtTime(0, t + seconds);
    gain.connect(this.out);
    const detunes = choirDetunes(6, 6);
    const pans = [-0.6, 0.6, -0.2, 0.2, -0.85, 0.85];
    detunes.forEach((detune, i) => {
      const s = this.singer(hz, t, {
        vowel,
        detune,
        vibratoRate: rand(4.6, 5.8),
        vibratoDepth: rand(6, 11),
        vibratoDelay: rand(0.25, 0.5),
        driftRate: rand(0.15, 0.4),
        driftDepth: rand(2, 4),
        // Two "people" in the section: one with a slightly bigger voice than the other.
        size: i % 2 ? 1.05 : 0.96,
        pan: pans[i],
        breath: 0.04,
      });
      // Singers don't start in perfect unison: each comes in a few tens of milliseconds apart.
      const at = t + i * 0.025;
      s.level.gain.setValueAtTime(0, t);
      s.level.gain.setValueAtTime(0, at);
      s.level.gain.linearRampToValueAtTime(0.2, at + 0.08);
      s.level.connect(gain);
      s.stop(t + seconds + 0.05);
    });
    return seconds * 1000 + 400;
  }

  get droneOn(): boolean {
    return this.drone !== null;
  }

  /** Hold the ison on Ni with an "o", sung by a section of isokrates who breathe in turn. */
  startDrone(hz: number): void {
    this.stopDrone();
    this.resume();
    const t = this.ctx.currentTime;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(DRONE_LEVEL, t + 0.8);
    gain.connect(this.out);
    const detunes = choirDetunes(6, 5);
    const pans = [-0.6, 0.6, -0.2, 0.2, -0.85, 0.85];
    const singers = detunes.map((detune, i) => {
      const s = this.singer(hz, t, {
        vowel: VOWELS.o,
        detune,
        vibratoRate: rand(4.4, 5.4),
        vibratoDepth: rand(3, 6),
        vibratoDelay: rand(0.6, 1.2),
        driftRate: rand(0.08, 0.2),
        driftDepth: rand(2, 4),
        size: i % 2 ? 1.05 : 0.96,
        pan: pans[i],
        breath: 0.04,
      });
      s.level.gain.value = 0.25;
      s.level.connect(gain);
      return s;
    });
    const drone = { singers, gain, timers: [] as number[] };
    this.drone = drone;
    this.droneHz = hz;
    // Each singer breathes on their own cycle, staggered so the ison never drops out.
    singers.forEach((s, i) => this.breatheLater(drone, s, 3 + i * 2.2 + rand(0, 1.5)));
  }

  stopDrone(): void {
    if (!this.drone) return;
    const { singers, gain, timers } = this.drone;
    timers.forEach((id) => clearTimeout(id));
    const t = this.ctx.currentTime;
    gain.gain.cancelScheduledValues(t);
    gain.gain.setValueAtTime(gain.gain.value, t);
    gain.gain.setTargetAtTime(0, t, 0.08);
    singers.forEach((s) => s.stop(t + 0.5));
    this.drone = null;
  }

  /** Temporarily silence the drone (tab hidden) and bring it back later. */
  muteDrone(muted: boolean): void {
    if (muted) this.stopDrone();
    else if (this.droneHz !== null && !this.drone) this.startDrone(this.droneHz);
  }

  forgetDrone(): void {
    this.stopDrone();
    this.droneHz = null;
  }

  /**
   * In `delay` seconds, the singer lets the note go (it sags a little), breathes in silently
   * and comes back in from just under the note, then sings another phrase of 10 to 18 seconds.
   */
  private breatheLater(drone: NonNullable<ReferenceAudio['drone']>, s: Singer, delay: number): void {
    if (typeof setTimeout === 'undefined') return;
    const id = setTimeout(() => {
      if (this.drone !== drone) return;
      const t = this.ctx.currentTime + 0.05;
      const g = s.level.gain;
      const p = s.pitch;
      const inhale = rand(0.6, 1.1);
      g.cancelScheduledValues(t);
      p.cancelScheduledValues(t);
      g.setValueAtTime(0.25, t);
      p.setValueAtTime(0, t);
      g.linearRampToValueAtTime(0, t + 0.35);
      p.linearRampToValueAtTime(-12, t + 0.35);
      p.setValueAtTime(-15, t + 0.35 + inhale);
      g.setValueAtTime(0, t + 0.35 + inhale);
      g.linearRampToValueAtTime(0.25, t + 0.55 + inhale);
      p.linearRampToValueAtTime(0, t + 0.75 + inhale);
      this.breatheLater(drone, s, 0.75 + inhale + rand(10, 18));
    }, delay * 1000) as unknown as number;
    drone.timers.push(id);
  }

  private resume(): void {
    if (typeof AudioContext !== 'undefined' && this.ctx instanceof AudioContext && this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  /** Build one singer starting at `t`, silent until the caller raises `level`. */
  private singer(hz: number, t: number, o: SingerOptions): Singer {
    const { ctx } = this;
    // Glottal source: a sawtooth has every harmonic, like the buzz of the vocal folds.
    const src = ctx.createOscillator();
    src.type = 'sawtooth';
    src.frequency.value = hz;
    src.detune.value = o.detune;

    // Pitch movement, all centred on the note: vibrato that fades in after the onset, a slow
    // drift, and a bend the drone uses when a singer breathes.
    const vib = ctx.createOscillator();
    vib.frequency.value = o.vibratoRate;
    const vibDepth = ctx.createGain();
    vibDepth.gain.setValueAtTime(0, t);
    vibDepth.gain.setValueAtTime(0, t + o.vibratoDelay);
    vibDepth.gain.linearRampToValueAtTime(o.vibratoDepth, t + o.vibratoDelay + 0.6);
    vib.connect(vibDepth).connect(src.detune);
    const drift = ctx.createOscillator();
    drift.frequency.value = o.driftRate;
    const driftDepth = ctx.createGain();
    driftDepth.gain.value = o.driftDepth;
    drift.connect(driftDepth).connect(src.detune);
    const bend = ctx.createConstantSource();
    bend.offset.value = 0;
    bend.connect(src.detune);

    // Vocal folds don't buzz as brightly as a sawtooth: soften its top before the vowel.
    const folds = ctx.createBiquadFilter();
    folds.type = 'lowpass';
    folds.frequency.value = 1800;
    folds.Q.value = 0.5;
    const trim = ctx.createGain();
    trim.gain.value = VOWEL_TRIM.get(o.vowel) ?? 1;
    src.connect(folds).connect(trim);

    // The vowel: parallel band-pass filters at this singer's formants.
    const voice = ctx.createGain();
    const bank = ctx.createGain();
    bank.gain.value = FORMANT_GAIN;
    o.vowel.freq.forEach((freq, i) => {
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = freq * o.size;
      f.Q.value = freq / o.vowel.bw[i];
      const g = ctx.createGain();
      g.gain.value = Math.pow(10, o.vowel.db[i] / 20);
      trim.connect(f).connect(g).connect(bank);
    });
    bank.connect(voice);
    // A little of the raw source, low-passed, keeps body in the chest register.
    const body = ctx.createBiquadFilter();
    body.type = 'lowpass';
    body.frequency.value = 400;
    const bodyGain = ctx.createGain();
    bodyGain.gain.value = 0.35;
    trim.connect(body).connect(bodyGain).connect(voice);

    // Breath: soft noise in the upper formant region.
    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer();
    noise.loop = true;
    const air = ctx.createBiquadFilter();
    air.type = 'bandpass';
    air.frequency.value = 2500;
    air.Q.value = 0.8;
    const airGain = ctx.createGain();
    airGain.gain.value = o.breath;
    noise.connect(air).connect(airGain).connect(voice);

    // Place the singer in the room, then a level the caller shapes and connects onward.
    const pan = ctx.createStereoPanner();
    pan.pan.value = o.pan;
    const level = ctx.createGain();
    level.gain.value = 0;
    voice.connect(pan).connect(level);

    const sources: AudioScheduledSourceNode[] = [src, vib, drift, bend, noise];
    // Start each singer's noise and LFOs at different phases so they don't move together.
    src.start(t);
    vib.start(t + rand(0, 0.2));
    drift.start(t + rand(0, 2));
    bend.start(t);
    noise.start(t, rand(0, 1.9));
    return {
      level,
      pitch: bend.offset,
      stop: (at) => sources.forEach((s) => s.stop(Math.max(at, t + 0.25))),
    };
  }

  /** A synthetic room: stereo noise with an exponential decay over `seconds`. */
  private roomImpulse(seconds: number): AudioBuffer {
    const { sampleRate } = this.ctx;
    const len = Math.round(sampleRate * seconds);
    const ir = this.ctx.createBuffer(2, len, sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = ir.getChannelData(c);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
    }
    return ir;
  }

  private noiseBuffer(): AudioBuffer {
    if (!this.noise) {
      const len = this.ctx.sampleRate * 2;
      this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    return this.noise;
  }
}

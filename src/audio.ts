/**
 * Reference audio, synthesised as a human voice singing a held vowel, the way an isokratis
 * holds the ison: a buzzy glottal source shaped by vowel formants, with a slow, gentle vibrato
 * and a little breath. Formants put most of the energy between about 500 Hz and 3 kHz, which
 * laptop and phone speakers play well even when Ni itself (often 90 to 130 Hz) is below their
 * range; the ear still hears the fundamental from its harmonics.
 */

/** A vowel as formant filters: centre frequency (Hz), bandwidth (Hz) and relative level. */
type Vowel = readonly (readonly [freq: number, bandwidth: number, level: number])[];

/** An open "ah", for the "give me the note" tone: bright enough to cut through. */
const AH: Vowel = [
  [730, 90, 1],
  [1090, 110, 0.55],
  [2440, 170, 0.22],
  [3400, 250, 0.08],
];

/** A rounder "o", for the drone: warmer, so it sits under the singer rather than over them. */
const OH: Vowel = [
  [520, 80, 1],
  [880, 100, 0.5],
  [2400, 170, 0.14],
  [3300, 250, 0.05],
];

/** Peak level of a tone, and of the drone (kept lower so it supports rather than covers). */
const TONE_LEVEL = 0.75;
const DRONE_LEVEL = 0.32;
/** Make-up gain for the formant bank, whose narrow filters pass only part of the source. */
const FORMANT_GAIN = 6;

interface VoiceOptions {
  vowel: Vowel;
  /** Vibrato rate in Hz and depth in cents (each way), reached after `vibratoDelay` seconds. */
  vibratoRate: number;
  vibratoDepth: number;
  vibratoDelay: number;
  /** Fixed detune in cents, so several drone voices don't phase-lock into one buzz. */
  detune: number;
  /** Level of breath noise relative to the voiced sound. */
  breath: number;
}

/** One running voice: call `stop(at)` with the time its envelope has reached zero. */
interface Voice {
  out: GainNode;
  stop(at: number): void;
}

/** Reference tones: a short "give me the note" tone and an optional ison drone on Ni. */
export class ReferenceAudio {
  private drone: { voices: Voice[]; gain: GainNode } | null = null;
  private droneHz: number | null = null;
  private noise: AudioBuffer | null = null;
  /** Everything goes through a limiter so a tone over the drone can't clip. */
  private readonly out: AudioNode;

  constructor(private ctx: AudioContext | OfflineAudioContext) {
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -6;
    limiter.knee.value = 6;
    limiter.ratio.value = 12;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.2;
    limiter.connect(ctx.destination);
    this.out = limiter;
  }

  /**
   * Sing a held "ah" at `hz`. Returns how long scoring should stay paused (tone plus a
   * 200 ms tail), because the microphone hears the speakers when echo cancellation is off.
   */
  playTone(hz: number, seconds = 1.2): number {
    this.resume();
    const t = this.ctx.currentTime;
    const voice = this.voice(hz, t, {
      vowel: AH,
      vibratoRate: 5.2,
      vibratoDepth: 12,
      vibratoDelay: 0.35,
      detune: 0,
      breath: 0.05,
    });
    const g = voice.out.gain;
    // A sung onset: quick but not clicky, a slight swell, then a soft release.
    g.setValueAtTime(0, t);
    g.linearRampToValueAtTime(TONE_LEVEL * 0.85, t + 0.07);
    g.linearRampToValueAtTime(TONE_LEVEL, t + 0.3);
    g.setValueAtTime(TONE_LEVEL, t + seconds - 0.15);
    g.linearRampToValueAtTime(0, t + seconds);
    voice.out.connect(this.out);
    voice.stop(t + seconds + 0.05);
    return seconds * 1000 + 200;
  }

  get droneOn(): boolean {
    return this.drone !== null;
  }

  /** Hold the ison on Ni with an "o", like two isokrates singing together. */
  startDrone(hz: number): void {
    this.stopDrone();
    this.resume();
    const t = this.ctx.currentTime;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(DRONE_LEVEL, t + 0.6);
    gain.connect(this.out);
    const voices = [
      { detune: -3, vibratoRate: 4.6, vibratoDepth: 6 },
      { detune: 3, vibratoRate: 5.3, vibratoDepth: 5 },
    ].map((v) => {
      const voice = this.voice(hz, t, { vowel: OH, vibratoDelay: 0.8, breath: 0.04, ...v });
      voice.out.gain.value = 0.5;
      voice.out.connect(gain);
      return voice;
    });
    this.drone = { voices, gain };
    this.droneHz = hz;
  }

  stopDrone(): void {
    if (!this.drone) return;
    const { voices, gain } = this.drone;
    const t = this.ctx.currentTime;
    gain.gain.cancelScheduledValues(t);
    gain.gain.setValueAtTime(gain.gain.value, t);
    gain.gain.setTargetAtTime(0, t, 0.08);
    voices.forEach((v) => v.stop(t + 0.5));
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

  private resume(): void {
    if (typeof AudioContext !== 'undefined' && this.ctx instanceof AudioContext && this.ctx.state === 'suspended') void this.ctx.resume();
  }

  /** Build one sung voice starting at `t`. Its output gain starts at 1; callers shape it. */
  private voice(hz: number, t: number, o: VoiceOptions): Voice {
    const { ctx } = this;
    // Glottal source: a sawtooth has every harmonic, like the buzz of the vocal folds.
    const src = ctx.createOscillator();
    src.type = 'sawtooth';
    src.frequency.value = hz;
    src.detune.value = o.detune;

    // Vibrato: a slow sine on the pitch, symmetric around the target so the pitch heard is
    // exactly `hz`. It fades in after the onset, as a singer's does.
    const lfo = ctx.createOscillator();
    lfo.frequency.value = o.vibratoRate;
    const depth = ctx.createGain();
    depth.gain.setValueAtTime(0, t);
    depth.gain.setValueAtTime(0, t + o.vibratoDelay);
    depth.gain.linearRampToValueAtTime(o.vibratoDepth, t + o.vibratoDelay + 0.5);
    lfo.connect(depth).connect(src.detune);

    // Vowel: parallel band-pass filters at the formants, summed.
    const out = ctx.createGain();
    const bank = ctx.createGain();
    bank.gain.value = FORMANT_GAIN;
    for (const [freq, bw, level] of o.vowel) {
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = freq;
      f.Q.value = freq / bw;
      const g = ctx.createGain();
      g.gain.value = level;
      src.connect(f).connect(g).connect(bank);
    }
    // A little of the raw source, low-passed, keeps body in the chest register.
    const body = ctx.createBiquadFilter();
    body.type = 'lowpass';
    body.frequency.value = 400;
    const bodyGain = ctx.createGain();
    bodyGain.gain.value = 0.35;
    src.connect(body).connect(bodyGain).connect(out);
    bank.connect(out);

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
    noise.connect(air).connect(airGain).connect(out);

    const sources = [src, lfo, noise];
    sources.forEach((s) => s.start(t));
    return { out, stop: (at) => sources.forEach((s) => s.stop(at)) };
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

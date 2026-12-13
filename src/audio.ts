/**
 * Reference audio, synthesised as a human voice. Tones sing the note's own name (Ni, Pa, Vou,
 * Ga, Di, Ke, Zo) at its pitch, the way chanters practise the scale; the drone holds a plain
 * vowel, as an isokratis does. A buzzy glottal source is shaped by vowel formants, with a slow
 * vibrato and a little breath. Formants put most of the energy between about 500 Hz and 3 kHz,
 * which laptop and phone speakers play well even when Ni itself (often 90 to 130 Hz) is below
 * their range; the ear still hears the fundamental from its harmonics.
 */

/** Formant centre frequencies (Hz) for F1 to F4. */
type Formants = readonly [number, number, number, number];
/** Formant bandwidths (Hz) and relative levels, shared by every vowel. */
const BANDWIDTHS = [90, 110, 170, 250] as const;
const LEVELS = [1, 0.55, 0.22, 0.08] as const;

/** The five vowels of Greek, for an adult male voice. */
const VOWELS = {
  i: [280, 2250, 2900, 3500],
  e: [450, 1850, 2550, 3400],
  a: [720, 1250, 2500, 3400],
  o: [480, 880, 2450, 3300],
  u: [320, 780, 2300, 3300],
} as const satisfies Record<string, Formants>;

/**
 * Loudness trim per vowel. Through the same filters, "ee" and "oo" come out several dB louder
 * than "ah" (measured above 250 Hz, where laptop speakers play), so they are evened out here.
 */
const VOWEL_TRIM = new Map<Formants, number>([
  [VOWELS.i, 0.5],
  [VOWELS.e, 0.85],
  [VOWELS.a, 1.6],
  [VOWELS.o, 0.9],
  [VOWELS.u, 0.8],
]);

/** A band of noise for a consonant: centre frequency (Hz), Q and level. */
interface NoiseBand {
  freq: number;
  q: number;
  level: number;
}

/**
 * How a syllable begins. During the consonant the voice runs at `voicing` (0 for p and k),
 * the formants sit at `locus` and glide to the vowel once it ends; `frication` hisses for the
 * whole consonant (v, gh, th, z) and `burst` is a short pop at its release (p, k).
 */
interface Onset {
  duration: number;
  voicing: number;
  locus: Formants;
  frication?: NoiseBand;
  burst?: NoiseBand;
}

interface Syllable {
  name: string;
  onset: Onset;
  vowel: Formants;
}

/** The note names as sung in Greek, Ni first. */
export const SYLLABLES: readonly Syllable[] = [
  // Ni: a nasal hum (formants low and damped), then "ee".
  { name: 'Ni', vowel: VOWELS.i, onset: { duration: 0.11, voicing: 0.35, locus: [250, 1400, 2300, 3300] } },
  // Pa: lips closed (silence), a soft pop, then "ah" rising out of a low F1.
  {
    name: 'Pa',
    vowel: VOWELS.a,
    onset: { duration: 0.06, voicing: 0, locus: [300, 900, 2200, 3300], burst: { freq: 800, q: 0.7, level: 0.5 } },
  },
  // Vou: a buzzy, breathy v, then "oo".
  {
    name: 'Vou',
    vowel: VOWELS.u,
    onset: { duration: 0.1, voicing: 0.4, locus: [300, 900, 2200, 3300], frication: { freq: 4000, q: 0.5, level: 0.12 } },
  },
  // Ga: Greek gamma is a voiced gh, made at the back of the mouth, then "ah".
  {
    name: 'Ga',
    vowel: VOWELS.a,
    onset: { duration: 0.09, voicing: 0.45, locus: [350, 1700, 2000, 3300], frication: { freq: 1900, q: 1.5, level: 0.15 } },
  },
  // Di: Greek delta is a voiced th (as in "this"), then "ee".
  {
    name: 'Di',
    vowel: VOWELS.i,
    onset: { duration: 0.08, voicing: 0.4, locus: [300, 1600, 2600, 3400], frication: { freq: 5000, q: 0.5, level: 0.08 } },
  },
  // Ke: k before e is fronted in Greek, so the pop is high; then "eh".
  {
    name: 'Ke',
    vowel: VOWELS.e,
    onset: { duration: 0.06, voicing: 0, locus: [300, 2000, 2700, 3400], burst: { freq: 3000, q: 1, level: 0.6 } },
  },
  // Zo: a clear, buzzing z, then "oh".
  {
    name: 'Zo',
    vowel: VOWELS.o,
    onset: { duration: 0.12, voicing: 0.4, locus: [300, 1500, 2500, 3400], frication: { freq: 5500, q: 1.2, level: 0.3 } },
  },
];

/** The syllable for a scale degree (0 = Ni; works in any octave). */
export function syllableFor(degree: number): Syllable {
  return SYLLABLES[((degree % 7) + 7) % 7];
}

/** Peak level of a tone, and of the drone (kept lower so it supports rather than covers). */
const TONE_LEVEL = 0.75;
const DRONE_LEVEL = 0.32;
/** Make-up gain for the formant bank, whose narrow filters pass only part of the source. */
const FORMANT_GAIN = 6;
/** How long the formants take to glide from a consonant into its vowel. */
const GLIDE = 0.06;

interface VoiceOptions {
  formants: Formants;
  /** Vibrato rate in Hz and depth in cents (each way), reached after `vibratoDelay` seconds. */
  vibratoRate: number;
  vibratoDepth: number;
  vibratoDelay: number;
  /** Fixed detune in cents, so several drone voices don't phase-lock into one buzz. */
  detune: number;
  /** Level of breath noise relative to the voiced sound. */
  breath: number;
  /** A consonant to begin with; without one the vowel fades in softly. */
  onset?: Onset;
}

/** One running voice: call `stop(at)` with the time its envelope has reached zero. */
interface Voice {
  out: GainNode;
  stop(at: number): void;
}

/** Reference tones: a sung note name and an optional ison drone on Ni. */
export class ReferenceAudio {
  private drone: { voices: Voice[]; gain: GainNode } | null = null;
  private droneHz: number | null = null;
  private noise: AudioBuffer | null = null;
  /** Everything goes through a limiter so a tone over the drone can't clip. */
  private readonly out: AudioNode;

  constructor(private ctx: AudioContext | OfflineAudioContext) {
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -8;
    limiter.knee.value = 4;
    limiter.ratio.value = 20;
    limiter.attack.value = 0.001;
    limiter.release.value = 0.2;
    limiter.connect(ctx.destination);
    this.out = limiter;
  }

  /**
   * Sing scale degree `degree`'s name (0 = Ni) at `hz`. Returns how long scoring should stay
   * paused (tone plus a 200 ms tail), because the microphone hears the speakers when echo
   * cancellation is off.
   */
  playTone(hz: number, degree = 0, seconds = 1.2): number {
    this.resume();
    const t = this.ctx.currentTime;
    const { onset, vowel } = syllableFor(degree);
    const voice = this.voice(hz, t, {
      formants: vowel,
      onset,
      vibratoRate: 5.2,
      vibratoDepth: 12,
      vibratoDelay: onset.duration + 0.3,
      detune: 0,
      breath: 0.05,
    });
    const g = voice.out.gain;
    // The syllable shapes its own start; here a slight swell into the vowel and a soft release.
    g.setValueAtTime(0, t);
    g.linearRampToValueAtTime(TONE_LEVEL * 0.85, t + 0.01);
    g.linearRampToValueAtTime(TONE_LEVEL, t + onset.duration + 0.25);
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
      const voice = this.voice(hz, t, { formants: VOWELS.o, vibratoDelay: 0.8, breath: 0.04, ...v });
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
    if (typeof AudioContext !== 'undefined' && this.ctx instanceof AudioContext && this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  /** Build one sung voice starting at `t`. Its output gain starts at 1; callers shape it. */
  private voice(hz: number, t: number, o: VoiceOptions): Voice {
    const { ctx } = this;
    const onset = o.onset;
    const vowelAt = t + (onset?.duration ?? 0);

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

    // Voicing: quiet or silent through the consonant, full on the vowel.
    const voicing = ctx.createGain();
    if (onset) {
      voicing.gain.setValueAtTime(onset.voicing, t);
      voicing.gain.setValueAtTime(onset.voicing, vowelAt);
      voicing.gain.linearRampToValueAtTime(1, vowelAt + 0.03);
    } else {
      voicing.gain.setValueAtTime(0, t);
      voicing.gain.linearRampToValueAtTime(1, t + 0.07);
    }
    const trim = ctx.createGain();
    trim.gain.value = VOWEL_TRIM.get(o.formants) ?? 1;
    src.connect(trim).connect(voicing);

    // Vowel: parallel band-pass filters at the formants, gliding in from the consonant.
    const out = ctx.createGain();
    const bank = ctx.createGain();
    bank.gain.value = FORMANT_GAIN;
    o.formants.forEach((freq, i) => {
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.Q.value = freq / BANDWIDTHS[i];
      if (onset) {
        f.frequency.setValueAtTime(onset.locus[i], t);
        f.frequency.setValueAtTime(onset.locus[i], vowelAt);
        f.frequency.linearRampToValueAtTime(freq, vowelAt + GLIDE);
      } else {
        f.frequency.value = freq;
      }
      const g = ctx.createGain();
      g.gain.value = LEVELS[i];
      voicing.connect(f).connect(g).connect(bank);
    });
    // A little of the raw source, low-passed, keeps body in the chest register.
    const body = ctx.createBiquadFilter();
    body.type = 'lowpass';
    body.frequency.value = 400;
    const bodyGain = ctx.createGain();
    bodyGain.gain.value = 0.35;
    voicing.connect(body).connect(bodyGain).connect(out);
    bank.connect(out);

    // Breath: soft noise in the upper formant region.
    const sources: AudioScheduledSourceNode[] = [src, lfo];
    sources.push(this.noiseBand({ freq: 2500, q: 0.8, level: o.breath }, out));

    // Consonant noise: a hiss held through the consonant, or a pop at its release.
    if (onset?.frication) {
      const hiss = ctx.createGain();
      hiss.gain.setValueAtTime(0, t);
      hiss.gain.linearRampToValueAtTime(1, t + 0.02);
      hiss.gain.setValueAtTime(1, vowelAt - 0.01);
      hiss.gain.linearRampToValueAtTime(0, vowelAt + 0.03);
      hiss.connect(out);
      sources.push(this.noiseBand(onset.frication, hiss));
    }
    if (onset?.burst) {
      const pop = ctx.createGain();
      pop.gain.setValueAtTime(0, t);
      pop.gain.setValueAtTime(0, vowelAt - 0.015);
      pop.gain.linearRampToValueAtTime(1, vowelAt - 0.012);
      pop.gain.exponentialRampToValueAtTime(0.001, vowelAt + 0.02);
      pop.gain.setValueAtTime(0, vowelAt + 0.021);
      pop.connect(out);
      sources.push(this.noiseBand(onset.burst, pop));
    }

    sources.forEach((s) => s.start(t));
    return { out, stop: (at) => sources.forEach((s) => s.stop(at)) };
  }

  /** A looping band of noise into `dest`. Returns the source so the caller can start it. */
  private noiseBand(band: NoiseBand, dest: AudioNode): AudioBufferSourceNode {
    const { ctx } = this;
    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer();
    noise.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = band.freq;
    f.Q.value = band.q;
    const g = ctx.createGain();
    g.gain.value = band.level;
    noise.connect(f).connect(g).connect(dest);
    return noise;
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

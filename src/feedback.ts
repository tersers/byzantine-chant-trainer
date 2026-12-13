/**
 * Calm, readable pitch feedback. The tracker reports a new pitch every ~33 ms and a real voice
 * wobbles, so showing each reading as-is makes words flicker and the gauge needle jump.
 * Readings are eased with a time-based exponential average, then sorted into five bands with
 * hysteresis, and a new band must last a moment before it is shown.
 */

export type Band = 'too-low' | 'bit-low' | 'in-tune' | 'bit-high' | 'too-high';

/** Bands from top to bottom, as the simple display stacks them. */
export const BANDS: readonly Band[] = ['too-high', 'bit-high', 'in-tune', 'bit-low', 'too-low'];

export const BAND_WORDS: Record<Band, { word: string; hint: string }> = {
  'too-high': { word: 'Too high', hint: 'sing lower ↓' },
  'bit-high': { word: 'A bit high', hint: 'sing a little lower ↓' },
  'in-tune': { word: 'In tune ✓', hint: '' },
  'bit-low': { word: 'A bit low', hint: 'sing a little higher ↑' },
  'too-low': { word: 'Too low', hint: 'sing higher ↑' },
};

/**
 * Where "a bit" ends and "too" begins, in cents from the target. Past the accuracy tolerance by
 * the tolerance again, but never less than 30 cents (≈ 2 moria): Strict ±15 → 45, Standard ±25 → 55,
 * Relaxed ±40 → 80. Beyond that the singer is around half a step or more away.
 */
export function bitLimit(toleranceCents: number): number {
  return toleranceCents + Math.max(toleranceCents, 30);
}

export function bandFor(cents: number, toleranceCents: number): Band {
  const a = Math.abs(cents);
  if (a <= toleranceCents) return 'in-tune';
  const too = a > bitLimit(toleranceCents);
  if (cents > 0) return too ? 'too-high' : 'bit-high';
  return too ? 'too-low' : 'bit-low';
}

/**
 * Exponential moving average over time (so it behaves the same at any frame rate).
 * Short gaps (breaths, consonants) keep the last value; a longer silence forgets it,
 * so the next note starts fresh instead of gliding in from the old one.
 */
export class Smoother {
  private value: number | null = null;
  private lastT: number | null = null;
  private silentSince: number | null = null;

  constructor(
    private readonly tauMs: number,
    private readonly forgetAfterMs = 300,
  ) {}

  /** Feed a reading (null = silence). Returns the eased value, or null while silent. */
  push(t: number, x: number | null): number | null {
    if (x === null) {
      this.silentSince ??= t;
      if (t - this.silentSince > this.forgetAfterMs) this.reset();
      return null;
    }
    this.silentSince = null;
    if (this.value === null || this.lastT === null) {
      this.value = x;
    } else {
      const dt = Math.max(0, Math.min(200, t - this.lastT));
      this.value += (1 - Math.exp(-dt / this.tauMs)) * (x - this.value);
    }
    this.lastT = t;
    return this.value;
  }

  reset(): void {
    this.value = null;
    this.lastT = null;
    this.silentSince = null;
  }
}

export interface StableBandOptions {
  /** Easing time constant for the readings, in ms. */
  tauMs?: number;
  /** A new band must hold this long before it replaces the shown one, in ms. */
  dwellMs?: number;
  /** How far past a band's edge the pitch must go before leaving that band, in cents. */
  marginCents?: number;
  /** Silence longer than this clears the shown band, in ms. */
  silenceMs?: number;
  /** When nothing is shown yet, skip this much of a new sound (the scoop onto the note), in ms. */
  onsetMs?: number;
}

/** Turns a stream of cents-from-target readings into a band that changes only when it means it. */
export class StableBand {
  private readonly smoother: Smoother;
  private readonly dwell: number;
  private readonly margin: number;
  private readonly silence: number;
  private shown: Band | null = null;
  private candidate: Band | null = null;
  private candidateSince = 0;
  private silentSince: number | null = null;
  private readonly onset: number;
  private voicedSince: number | null = null;
  /** The eased cents behind the shown band (null while silent). */
  smoothed: number | null = null;

  constructor(
    private readonly toleranceCents: number,
    opts: StableBandOptions = {},
  ) {
    this.silence = opts.silenceMs ?? 400;
    this.smoother = new Smoother(opts.tauMs ?? 200, this.silence);
    this.dwell = opts.dwellMs ?? 200;
    this.margin = opts.marginCents ?? 5;
    this.onset = opts.onsetMs ?? 200;
  }

  get band(): Band | null {
    return this.shown;
  }

  push(t: number, cents: number | null): Band | null {
    if (cents === null) this.voicedSince = null;
    else this.voicedSince ??= t;
    // A fresh start: let the voice settle before judging it, so the scoop onto the note
    // (or the tracker's first rough readings) can't flash "Too high" or "Too low".
    if (this.shown === null && cents !== null && t - this.voicedSince! < this.onset) {
      this.smoothed = null;
      return null;
    }
    const c = this.smoother.push(t, cents);
    this.smoothed = c;
    if (c === null) {
      this.silentSince ??= t;
      // Keep the word up through a breath; clear it once the singer has really stopped.
      if (t - this.silentSince > this.silence) this.clear();
      return this.shown;
    }
    this.silentSince = null;

    const tol = this.toleranceCents;
    let next = bandFor(c, tol);
    // Hysteresis: within `margin` of the shown band's edge still counts as that band.
    if (this.shown && next !== this.shown) {
      if (bandFor(c - this.margin, tol) === this.shown || bandFor(c + this.margin, tol) === this.shown) next = this.shown;
    }
    if (this.shown === null) {
      this.shown = next;
      this.candidate = null;
    } else if (next === this.shown) {
      this.candidate = null;
    } else if (next !== this.candidate) {
      this.candidate = next;
      this.candidateSince = t;
    } else if (t - this.candidateSince >= this.dwell) {
      this.shown = next;
      this.candidate = null;
    }
    return this.shown;
  }

  /** Forget everything, e.g. when the target note changes. */
  reset(): void {
    this.smoother.reset();
    this.clear();
  }

  private clear(): void {
    this.voicedSince = null;
    this.shown = null;
    this.candidate = null;
    this.silentSince = null;
    this.smoothed = null;
  }
}

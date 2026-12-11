/**
 * Ni calibration: the user holds a steady note and we take its median pitch once
 * a full window of voiced, stable singing has been heard.
 */

export interface CalibrationOptions {
  /** Length of the sliding window that must be filled with steady singing, in ms. */
  windowMs?: number;
  /** Frames further than this from the window median are treated as glitches, in cents. */
  outlierCents?: number;
  /** Median absolute deviation (cents) below which the note counts as steady. */
  maxMadCents?: number;
  /** A silence longer than this restarts capture, in ms. */
  maxGapMs?: number;
}

export type CalibrationState =
  | { status: 'listening'; progress: number; currentHz: number | null; steady: boolean }
  | { status: 'done'; niHz: number };

interface Frame {
  t: number;
  hz: number;
}

export function median(values: readonly number[]): number {
  if (values.length === 0) return NaN;
  const s = [...values].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

const cents = (a: number, b: number) => 1200 * Math.log2(a / b);

export class NiCalibrator {
  private frames: Frame[] = [];
  private lastVoiced = -Infinity;
  private readonly windowMs: number;
  private readonly outlier: number;
  private readonly maxMad: number;
  private readonly maxGap: number;

  constructor(opts: CalibrationOptions = {}) {
    this.windowMs = opts.windowMs ?? 1300;
    this.outlier = opts.outlierCents ?? 200;
    this.maxMad = opts.maxMadCents ?? 35;
    this.maxGap = opts.maxGapMs ?? 300;
  }

  reset(): void {
    this.frames = [];
    this.lastVoiced = -Infinity;
  }

  /** Feed one analysis frame. `hz` is null when there is no clear pitch. */
  push(t: number, hz: number | null): CalibrationState {
    if (hz === null) {
      if (t - this.lastVoiced > this.maxGap) this.frames = [];
      return { status: 'listening', progress: this.progress(), currentHz: null, steady: false };
    }
    if (t - this.lastVoiced > this.maxGap) this.frames = [];
    this.lastVoiced = t;
    this.frames.push({ t, hz });
    // Slide: keep just over one window of history.
    while (this.frames.length && this.frames[0].t < t - this.windowMs) this.frames.shift();

    const { steady, inliers } = this.analyse();
    if (!steady) {
      // The singer is moving: drop history older than the last 200 ms so capture restarts on the new note.
      const keepFrom = t - 200;
      this.frames = this.frames.filter((f) => f.t >= keepFrom);
    } else if (this.spanMs() >= this.windowMs * 0.95) {
      return { status: 'done', niHz: median(inliers) };
    }
    return { status: 'listening', progress: this.progress(), currentHz: hz, steady };
  }

  private analyse(): { steady: boolean; inliers: number[] } {
    const hzs = this.frames.map((f) => f.hz);
    const ref = median(hzs);
    // Single-frame octave jumps and glitches are ignored rather than restarting capture.
    const inliers = hzs.filter((h) => Math.abs(cents(h, ref)) <= this.outlier);
    if (inliers.length < Math.max(3, hzs.length * 0.75)) return { steady: false, inliers };
    const centre = median(inliers);
    const mad = median(inliers.map((h) => Math.abs(cents(h, centre))));
    return { steady: mad <= this.maxMad, inliers };
  }

  private spanMs(): number {
    if (this.frames.length < 2) return 0;
    return this.frames[this.frames.length - 1].t - this.frames[0].t;
  }

  private progress(): number {
    return Math.min(1, this.spanMs() / (this.windowMs * 0.95));
  }
}

/** Gentle advice when the chosen Ni is unusually low or high for leaving room above it. */
export function niRangeTip(hz: number): string | null {
  if (hz < 90) return 'That is a very low Ni. If the higher notes feel strained, try a slightly higher starting note.';
  if (hz > 350) return 'That is quite a high Ni. A lower, comfortable note leaves more room to climb up the scale.';
  return null;
}

import type { ExerciseStep } from './exercise';
import { flatZoOffsets } from './attraction';
import { centsOffset, centsPerMorion, centsToMoria, DIATONIC_72, frequencyForDegree, type ScaleSystem } from './scale';

export type Verdict = 'silent' | 'low' | 'high' | 'in-tune' | 'paused';

export interface TrainerOptions {
  /** Allowed deviation either side of the target, in cents. */
  toleranceCents: number;
  /** The tuning the targets come from. Defaults to the Byzantine 72-moria diatonic scale. */
  system?: ScaleSystem;
  /** Lower Zo by this many moria when the line comes down from Ni and keeps going down. 0 or unset = off. */
  flatZoMoria?: number;
  /** How long the note must be held in tune before moving on, in ms. */
  holdMs?: number;
  /** After advancing, hold time and stats are not counted for this long, in ms. */
  cooldownMs?: number;
  /** Short silences (breaths, consonants) up to this long do not drain the hold, in ms. */
  silenceGraceMs?: number;
}

export interface NoteResult {
  index: number;
  degree: number;
  neumeId: string;
  /** Time from the note appearing to it being held in tune, in ms (NaN if skipped). */
  timeToLockMs: number;
  /** Signed mean deviation while singing this note, in cents (positive = sharp). */
  meanOffsetCents: number;
  /** Mean absolute deviation, in cents. */
  meanAbsCents: number;
  skipped: boolean;
}

export interface DegreeSummary {
  degree: number;
  /** Signed mean over all sung frames for this degree, in cents. */
  meanOffsetCents: number;
  notes: number;
}

export interface TrainerFrame {
  verdict: Verdict;
  /** Signed deviation in cents (null if silent/paused). Positive = too high. */
  cents: number | null;
  moria: number | null;
  /** 0–1 progress towards holding the note long enough. */
  holdProgress: number;
  /** Index of the note this frame was judged against. */
  index: number;
  targetHz: number;
  finished: boolean;
  /** True on the frame where that note was completed. */
  advanced: boolean;
  /** True during the short cooldown after a new note appears. */
  cooling: boolean;
}

/**
 * Pure state machine for one exercise. Feed it timestamped pitch readings; it reports
 * whether the singer is low, high or in tune, and advances once a note is held.
 */
export class Trainer {
  readonly steps: readonly ExerciseStep[];
  readonly niHz: number;
  readonly results: NoteResult[] = [];
  private readonly tolerance: number;
  readonly system: ScaleSystem;
  /** Moria each note is moved from its scale pitch (negative = lower), e.g. a flattened Zo. */
  readonly offsetsMoria: readonly number[];
  private readonly holdTarget: number;
  private readonly cooldown: number;
  private readonly grace: number;
  private index = 0;
  private noteStart: number | null = null;
  private held = 0;
  private lastT: number | null = null;
  private silentFor = 0;
  private sum = 0;
  private absSum = 0;
  private count = 0;
  private playbackPause = false;
  private userPause = false;

  constructor(steps: readonly ExerciseStep[], niHz: number, opts: TrainerOptions) {
    if (steps.length === 0) throw new Error('Exercise is empty');
    this.steps = steps;
    this.niHz = niHz;
    this.tolerance = opts.toleranceCents;
    this.system = opts.system ?? DIATONIC_72;
    this.offsetsMoria = flatZoOffsets(
      steps.map((st) => st.degree),
      opts.flatZoMoria ?? 0,
    );
    this.holdTarget = opts.holdMs ?? 800;
    this.cooldown = opts.cooldownMs ?? 400;
    this.grace = opts.silenceGraceMs ?? 250;
  }

  get currentIndex(): number {
    return this.index;
  }

  get finished(): boolean {
    return this.index >= this.steps.length;
  }

  get paused(): boolean {
    return this.userPause;
  }

  targetHz(index = this.index): number {
    const i = Math.min(index, this.steps.length - 1);
    const hz = frequencyForDegree(this.niHz, this.steps[i].degree, this.system);
    const shift = this.offsetsMoria[i];
    return shift ? hz * Math.pow(2, (shift * centsPerMorion(this.system)) / 1200) : hz;
  }

  /** Moria the note is moved from its scale pitch: negative when Zo is sung flat on the way down. */
  offsetMoria(index = this.index): number {
    return this.offsetsMoria[Math.min(index, this.steps.length - 1)];
  }

  start(t: number): void {
    this.noteStart = t;
    this.lastT = t;
  }

  /** Suspend scoring while a reference tone plays, so the speaker can't pass the note. */
  setPausedForPlayback(paused: boolean): void {
    this.playbackPause = paused;
  }

  setPaused(paused: boolean, t: number): void {
    if (this.userPause && !paused) {
      // Don't count paused time towards "time to lock".
      if (this.noteStart !== null && this.pausedAt !== null) this.noteStart += t - this.pausedAt;
      this.lastT = t;
    }
    this.pausedAt = paused ? t : null;
    this.userPause = paused;
  }
  private pausedAt: number | null = null;

  push(t: number, hz: number | null): TrainerFrame {
    if (this.noteStart === null) this.start(t);
    const dt = Math.min(100, Math.max(0, t - (this.lastT ?? t)));
    this.lastT = t;
    const index = this.index;

    if (this.finished) return this.frame('silent', null, index, false, false);
    if (this.userPause || this.playbackPause) return this.frame('paused', null, index, false, false);

    const cooling = index > 0 && t - (this.noteStart ?? t) < this.cooldown;

    if (hz === null) {
      this.silentFor += dt;
      if (!cooling && this.silentFor > this.grace) this.held = Math.max(0, this.held - dt);
      return this.frame('silent', null, index, false, cooling);
    }
    this.silentFor = 0;

    let cents = centsOffset(hz, this.targetHz());
    // Forgive octave errors (a tracker jumping an octave, or singing in another octave), not interval errors.
    if (Math.abs(cents) > 600) cents -= 1200 * Math.round(cents / 1200);
    const verdict: Verdict = Math.abs(cents) <= this.tolerance ? 'in-tune' : cents > 0 ? 'high' : 'low';

    if (cooling) return this.frame(verdict, cents, index, false, true);

    this.sum += cents;
    this.absSum += Math.abs(cents);
    this.count++;
    if (verdict === 'in-tune') this.held += dt;
    else this.held = Math.max(0, this.held - dt * 1.5);

    if (this.held >= this.holdTarget) {
      this.record(t, false);
      return this.frame(verdict, cents, index, true, false);
    }
    return this.frame(verdict, cents, index, false, false);
  }

  /** Skip the current note without credit. */
  skip(t: number): void {
    if (!this.finished) this.record(t, true);
  }

  /** Go back to the previous note and drop its result, so it is sung (and scored) again. */
  back(t: number): boolean {
    if (this.index === 0) return false;
    this.results.pop();
    this.index--;
    this.resetNote(t);
    return true;
  }

  /** Signed mean deviation per scale degree across the exercise, lowest degree first. */
  perDegree(): DegreeSummary[] {
    const acc = new Map<number, { sum: number; n: number }>();
    for (const r of this.results) {
      if (r.skipped || !Number.isFinite(r.meanOffsetCents)) continue;
      const a = acc.get(r.degree) ?? { sum: 0, n: 0 };
      a.sum += r.meanOffsetCents;
      a.n++;
      acc.set(r.degree, a);
    }
    return [...acc.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([degree, a]) => ({ degree, meanOffsetCents: a.sum / a.n, notes: a.n }));
  }

  private record(t: number, skipped: boolean): void {
    const step = this.steps[this.index];
    this.results.push({
      index: this.index,
      degree: step.degree,
      neumeId: step.neume.id,
      timeToLockMs: skipped ? NaN : t - (this.noteStart ?? t),
      meanOffsetCents: this.count ? this.sum / this.count : NaN,
      meanAbsCents: this.count ? this.absSum / this.count : NaN,
      skipped,
    });
    this.index++;
    this.resetNote(t);
  }

  private resetNote(t: number): void {
    this.held = 0;
    this.sum = 0;
    this.absSum = 0;
    this.count = 0;
    this.silentFor = 0;
    this.noteStart = t;
    // A note that appears while paused starts its clock on resume, not before.
    if (this.userPause) this.pausedAt = t;
  }

  private frame(verdict: Verdict, cents: number | null, index: number, advanced: boolean, cooling: boolean): TrainerFrame {
    return {
      verdict,
      cents,
      moria: cents === null ? null : centsToMoria(cents),
      holdProgress: advanced ? 1 : Math.min(1, this.held / this.holdTarget),
      index,
      targetHz: this.targetHz(index),
      finished: this.finished,
      advanced,
      cooling,
    };
  }
}

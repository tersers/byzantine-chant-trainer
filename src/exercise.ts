import { APOSTROPHOS, ISON, NEUMES, OLIGON, type Neume } from './neumes';

export interface ExerciseStep {
  neume: Neume;
  /** Target scale degree after applying this neume (0 = Ni). */
  degree: number;
}

export type ExerciseMode = 'random' | 'scale';

export interface ExerciseOptions {
  mode?: ExerciseMode;
  /** Number of neumes (random walk only; the scale mode's length follows from the range). */
  length: number;
  /** Lowest and highest degree allowed (inclusive). 0 = Ni, 7 = upper Ni, −3 = low Di. */
  minDegree: number;
  maxDegree: number;
  /** Most consecutive Isons allowed (random walk). */
  maxIsonRun?: number;
  neumes?: readonly Neume[];
  random?: () => number;
}

/** Deterministic PRNG (mulberry32) so exercises can be reproduced from a seed. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function generateExercise(opts: ExerciseOptions): ExerciseStep[] {
  if (opts.minDegree > 0 || opts.maxDegree < 0) throw new Error('Range must include Ni');
  return opts.mode === 'scale' ? scaleUpAndDown(opts.minDegree, opts.maxDegree) : randomWalk(opts);
}

/**
 * Stepwise scale drill (parallagi-style): Ison on Ni, up to the top of the range, down to the
 * bottom, and back to Ni. Ranges that start on Ni simply go up and come back down.
 */
export function scaleUpAndDown(minDegree: number, maxDegree: number): ExerciseStep[] {
  const steps: ExerciseStep[] = [{ neume: ISON, degree: 0 }];
  let d = 0;
  const go = (target: number) => {
    while (d !== target) {
      const up = target > d;
      d += up ? 1 : -1;
      steps.push({ neume: up ? OLIGON : APOSTROPHOS, degree: d });
    }
  };
  go(maxDegree);
  go(minDegree);
  go(0);
  return steps;
}

/**
 * Random melodic walk starting with an Ison on Ni. Each later neume moves relative to the
 * previous note within the range. Mild directional momentum (about 60% continue, 25% turn,
 * 15% Ison) makes lines run like chant phrases rather than jitter between two notes.
 */
export function randomWalk(opts: ExerciseOptions): ExerciseStep[] {
  const { length, minDegree, maxDegree, maxIsonRun = 2 } = opts;
  const neumes = opts.neumes ?? NEUMES;
  const random = opts.random ?? Math.random;
  if (length < 1) throw new Error('Length must be at least 1');

  const ison = neumes.find((n) => n.interval === 0) ?? ISON;
  const steps: ExerciseStep[] = [{ neume: ison, degree: 0 }];
  let degree = 0;
  let isonRun = 1;
  let dir = 1;

  while (steps.length < length) {
    const candidates = neumes.filter((n) => {
      const d = degree + n.interval;
      if (d < minDegree || d > maxDegree) return false;
      if (n.interval === 0 && (isonRun >= maxIsonRun || steps.length === 1)) return false;
      return true;
    });
    const weights = candidates.map((n) => (n.interval === 0 ? 15 : Math.sign(n.interval) === dir ? 60 : 25));
    const total = weights.reduce((a, b) => a + b, 0);
    let r = random() * total;
    let pick = candidates[candidates.length - 1];
    for (let i = 0; i < candidates.length; i++) {
      r -= weights[i];
      if (r < 0) {
        pick = candidates[i];
        break;
      }
    }
    degree += pick.interval;
    if (pick.interval === 0) isonRun++;
    else {
      isonRun = 0;
      dir = Math.sign(pick.interval);
    }
    steps.push({ neume: pick, degree });
  }
  return steps;
}

import { describe, expect, it } from 'vitest';
import { Trainer } from '../src/trainer';
import { ISON, OLIGON, APOSTROPHOS } from '../src/neumes';
import { WESTERN_DIATONIC, frequencyForDegree } from '../src/scale';
import type { ExerciseStep } from '../src/exercise';

const NI = 130;
const steps: ExerciseStep[] = [
  { neume: ISON, degree: 0 },
  { neume: OLIGON, degree: 1 },
  { neume: OLIGON, degree: 2 },
  { neume: APOSTROPHOS, degree: 1 },
];
const off = (hz: number, c: number) => hz * Math.pow(2, c / 1200);
const at = (d: number) => frequencyForDegree(NI, d);

/** Feed frames every `frame` ms from `from` to `to` inclusive. Returns the last frame. */
function sing(tr: Trainer, hz: number | null, from: number, to: number, frame = 33) {
  let last = tr.push(from, hz);
  for (let t = from + frame; t <= to; t += frame) last = tr.push(t, hz);
  return last;
}

describe('Trainer classification', () => {
  it('reports too low / too high / in tune against the moria-based target', () => {
    const tr = new Trainer(steps, NI, { toleranceCents: 25 });
    expect(tr.push(0, off(NI, -60)).verdict).toBe('low');
    expect(tr.push(33, off(NI, 60)).verdict).toBe('high');
    expect(tr.push(66, off(NI, 10)).verdict).toBe('in-tune');
    expect(tr.push(99, null).verdict).toBe('silent');
  });

  it('treats the tolerance boundary as in tune', () => {
    const tr = new Trainer(steps, NI, { toleranceCents: 25 });
    expect(tr.push(0, off(NI, 24.9)).verdict).toBe('in-tune');
    expect(tr.push(33, off(NI, -25.5)).verdict).toBe('low');
  });

  it('expresses deviation in moria', () => {
    const tr = new Trainer(steps, NI, { toleranceCents: 25 });
    expect(tr.push(0, off(NI, 100 / 6)).moria).toBeCloseTo(1);
  });

  it('forgives octave jumps', () => {
    const tr = new Trainer(steps, NI, { toleranceCents: 25 });
    expect(tr.push(0, NI * 2).verdict).toBe('in-tune');
    expect(tr.push(33, NI / 2).verdict).toBe('in-tune');
  });

  it('marks an equal-tempered major third as sharp for Vou', () => {
    const tr = new Trainer([{ neume: ISON, degree: 2 }], NI, { toleranceCents: 15 });
    // Byzantine Vou = 366.7 cents above Ni; a piano E above C = 400 cents.
    expect(tr.push(0, off(NI, 400)).verdict).toBe('high');
  });
});

describe('Trainer hold and advance', () => {
  it('advances after 800 ms in tune and moves to the next target', () => {
    const tr = new Trainer(steps, NI, { toleranceCents: 25 });
    tr.start(0);
    sing(tr, NI, 0, 700);
    expect(tr.currentIndex).toBe(0);
    sing(tr, NI, 733, 900);
    expect(tr.currentIndex).toBe(1);
    expect(tr.targetHz()).toBeCloseTo(at(1));
  });

  it('is time-based, not frame-count based', () => {
    const fast = new Trainer(steps, NI, { toleranceCents: 25 });
    const slow = new Trainer(steps, NI, { toleranceCents: 25 });
    fast.start(0);
    slow.start(0);
    sing(fast, NI, 0, 850, 8); // 120 Hz display
    sing(slow, NI, 0, 850, 33); // 30 Hz analysis
    expect(fast.currentIndex).toBe(1);
    expect(slow.currentIndex).toBe(1);
  });

  it('drains hold faster when out of tune than it fills', () => {
    const tr = new Trainer(steps, NI, { toleranceCents: 25 });
    tr.start(0);
    sing(tr, NI, 0, 495);
    const f = sing(tr, off(NI, 80), 528, 726);
    expect(f.holdProgress).toBeLessThan(0.3);
    expect(tr.currentIndex).toBe(0);
  });

  it('ignores short silences but drains on longer ones', () => {
    const tr = new Trainer(steps, NI, { toleranceCents: 25 });
    tr.start(0);
    sing(tr, NI, 0, 495);
    const p0 = tr.push(528, NI).holdProgress;
    const brief = sing(tr, null, 561, 759); // ~230 ms gap
    expect(brief.holdProgress).toBeCloseTo(p0, 5);
    const long = sing(tr, null, 792, 1100);
    expect(long.holdProgress).toBeLessThan(p0);
  });

  it('cooldown stops two Isons on the same pitch from passing instantly', () => {
    const tr = new Trainer(
      [
        { neume: ISON, degree: 0 },
        { neume: ISON, degree: 0 },
      ],
      NI,
      { toleranceCents: 25 },
    );
    tr.start(0);
    const frames = [];
    for (let t = 0; t <= 2200; t += 33) frames.push(tr.push(t, NI));
    const advancedAt = frames.filter((f) => f.advanced).map((_, i) => i);
    expect(advancedAt).toHaveLength(2);
    const times = frames.map((f, i) => (f.advanced ? i * 33 : -1)).filter((x) => x >= 0);
    expect(times[1] - times[0]).toBeGreaterThanOrEqual(400 + 800 - 33);
  });

  it('suspends scoring while a reference tone plays', () => {
    const tr = new Trainer(steps, NI, { toleranceCents: 25 });
    tr.start(0);
    tr.setPausedForPlayback(true);
    const f = sing(tr, NI, 0, 2000);
    expect(f.verdict).toBe('paused');
    expect(tr.currentIndex).toBe(0);
    tr.setPausedForPlayback(false);
    sing(tr, NI, 2033, 2900);
    expect(tr.currentIndex).toBe(1);
  });

  it('excludes paused time from time-to-lock', () => {
    const tr = new Trainer(steps, NI, { toleranceCents: 25 });
    tr.start(0);
    tr.setPaused(true, 100);
    sing(tr, NI, 100, 5000);
    tr.setPaused(false, 5000);
    sing(tr, NI, 5000, 6000);
    expect(tr.results[0].timeToLockMs).toBeLessThan(1100);
  });
});

describe('Trainer results', () => {
  it('finishes after the last note and records signed offsets', () => {
    const tr = new Trainer(steps, NI, { toleranceCents: 25 });
    tr.start(0);
    let t = 0;
    for (const s of steps) {
      // Sing each note 10 cents sharp until it is accepted.
      const i = tr.currentIndex;
      while (tr.currentIndex === i) {
        tr.push(t, off(at(s.degree), 10));
        t += 33;
      }
    }
    expect(tr.finished).toBe(true);
    expect(tr.results).toHaveLength(4);
    for (const r of tr.results) expect(r.meanOffsetCents).toBeCloseTo(10, 0);
    const pd = tr.perDegree();
    expect(pd.map((d) => d.degree)).toEqual([0, 1, 2]);
    expect(pd.find((d) => d.degree === 1)!.notes).toBe(2);
  });

  it('can skip a note', () => {
    const tr = new Trainer(steps, NI, { toleranceCents: 25 });
    tr.skip(0);
    expect(tr.currentIndex).toBe(1);
    expect(tr.results[0].skipped).toBe(true);
    expect(tr.perDegree()).toEqual([]);
  });
});

describe('Trainer back', () => {
  it('does nothing on the first note', () => {
    const tr = new Trainer(steps, NI, { toleranceCents: 25 });
    expect(tr.back(0)).toBe(false);
    expect(tr.currentIndex).toBe(0);
  });

  it('returns to the previous note and drops its result so it is sung again', () => {
    const tr = new Trainer(steps, NI, { toleranceCents: 25 });
    sing(tr, at(0), 0, 2000);
    expect(tr.currentIndex).toBe(1);
    tr.skip(2100);
    expect(tr.currentIndex).toBe(2);
    expect(tr.results).toHaveLength(2);

    expect(tr.back(3000)).toBe(true);
    expect(tr.currentIndex).toBe(1);
    expect(tr.results).toHaveLength(1);
    expect(tr.results[0].skipped).toBe(false);

    // Hold progress starts from zero on the revisited note and it can be passed again.
    sing(tr, at(1), 3000, 6000);
    expect(tr.currentIndex).toBe(2);
    expect(tr.results).toHaveLength(2);
    expect(tr.results[1]).toMatchObject({ index: 1, degree: 1, skipped: false });
  });

  it('does not count time paused before going back towards time to lock', () => {
    const tr = new Trainer(steps, NI, { toleranceCents: 25, cooldownMs: 0 });
    tr.start(0);
    tr.skip(0);
    tr.setPaused(true, 1000);
    tr.back(5000);
    tr.setPaused(false, 6000);
    sing(tr, at(0), 6000, 9000);
    // Hold is 800 ms, so a clean lock right after resuming takes about that long.
    expect(tr.results[0].timeToLockMs).toBeGreaterThan(700);
    expect(tr.results[0].timeToLockMs).toBeLessThan(1500);
  });
});

describe('Trainer in Western tuning', () => {
  it('targets the equal-tempered note and scores against it', () => {
    const tr = new Trainer(steps, NI, { toleranceCents: 25, system: WESTERN_DIATONIC });
    expect(tr.targetHz(2)).toBeCloseTo(NI * Math.pow(2, 400 / 1200));
    expect(tr.targetHz(1)).toBeCloseTo(at(1));
  });
});

describe('Trainer with flat Zo going down', () => {
  const down: ExerciseStep[] = [
    { neume: ISON, degree: 7 },
    { neume: APOSTROPHOS, degree: 6 },
    { neume: APOSTROPHOS, degree: 5 },
  ];
  const morion = 1200 / 72;

  it('targets Zo the chosen number of moria lower, and scores against that', () => {
    const tr = new Trainer(down, NI, { toleranceCents: 25, flatZoMoria: 4, cooldownMs: 0 });
    expect(tr.offsetMoria(1)).toBe(-4);
    expect(tr.targetHz(1)).toBeCloseTo(off(at(6), -4 * morion));
    expect(tr.targetHz(2)).toBeCloseTo(at(5));
    sing(tr, at(7), 0, 1500);
    expect(tr.currentIndex).toBe(1);
    // Normal Zo is now too high; the lowered Zo is in tune.
    expect(tr.push(1600, at(6)).verdict).toBe('high');
    expect(tr.push(1633, off(at(6), -4 * morion)).verdict).toBe('in-tune');
  });

  it('lowers Zo in Western tuning too', () => {
    const tr = new Trainer(down, NI, { toleranceCents: 25, flatZoMoria: 2, system: WESTERN_DIATONIC });
    expect(tr.targetHz(1)).toBeCloseTo(off(frequencyForDegree(NI, 6, WESTERN_DIATONIC), -2 * morion));
  });

  it('leaves every note alone when off', () => {
    const tr = new Trainer(down, NI, { toleranceCents: 25 });
    expect(tr.offsetMoria(1)).toBe(0);
    expect(tr.targetHz(1)).toBeCloseTo(at(6));
  });
});

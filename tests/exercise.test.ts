import { describe, expect, it } from 'vitest';
import { generateExercise, scaleUpAndDown, seededRandom } from '../src/exercise';
import { ISON } from '../src/neumes';

describe('generateExercise', () => {
  it('starts on Ni with an Ison and has the requested length', () => {
    const ex = generateExercise({ length: 12, minDegree: 0, maxDegree: 7, random: seededRandom(1) });
    expect(ex).toHaveLength(12);
    expect(ex[0]).toEqual({ neume: ISON, degree: 0 });
  });

  it('applies each neume relative to the previous note and stays in range', () => {
    for (let seed = 0; seed < 200; seed++) {
      const ex = generateExercise({ length: 20, minDegree: -3, maxDegree: 4, random: seededRandom(seed) });
      for (let i = 1; i < ex.length; i++) {
        expect(ex[i].degree).toBe(ex[i - 1].degree + ex[i].neume.interval);
        expect(ex[i].degree).toBeGreaterThanOrEqual(-3);
        expect(ex[i].degree).toBeLessThanOrEqual(4);
      }
    }
  });

  it('caps runs of Isons at two and never opens with two', () => {
    for (let seed = 0; seed < 300; seed++) {
      const ex = generateExercise({ length: 30, minDegree: 0, maxDegree: 7, random: seededRandom(seed) });
      expect(ex[1].neume.interval).not.toBe(0);
      for (let i = 2; i < ex.length; i++) {
        const three = [ex[i - 2], ex[i - 1], ex[i]].every((s) => s.neume.interval === 0);
        expect(three).toBe(false);
      }
    }
  });

  it('stays in range for every preset range', () => {
    for (const [min, max] of [[0, 4], [0, 7], [-3, 0], [-3, 7]]) {
      for (let seed = 0; seed < 50; seed++) {
        const ex = generateExercise({ length: 16, minDegree: min, maxDegree: max, random: seededRandom(seed) });
        expect(ex.every((s) => s.degree >= min && s.degree <= max)).toBe(true);
      }
    }
  });

  it('moves both up and down over a long exercise', () => {
    const ex = generateExercise({ length: 40, minDegree: 0, maxDegree: 7, random: seededRandom(7) });
    expect(ex.some((s) => s.neume.interval > 0)).toBe(true);
    expect(ex.some((s) => s.neume.interval < 0)).toBe(true);
  });

  it('is reproducible from a seed', () => {
    const a = generateExercise({ length: 15, minDegree: 0, maxDegree: 7, random: seededRandom(42) });
    const b = generateExercise({ length: 15, minDegree: 0, maxDegree: 7, random: seededRandom(42) });
    expect(a).toEqual(b);
  });

  it('rejects a range that excludes Ni', () => {
    expect(() => generateExercise({ length: 5, minDegree: 1, maxDegree: 7 })).toThrow();
  });
});

describe('scaleUpAndDown', () => {
  const degrees = (min: number, max: number) => scaleUpAndDown(min, max).map((s) => s.degree);
  it('climbs Ni to Ni\' and back', () => {
    expect(degrees(0, 7)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 6, 5, 4, 3, 2, 1, 0]);
  });
  it('goes down to low Di and back for the low range', () => {
    expect(degrees(-3, 0)).toEqual([0, -1, -2, -3, -2, -1, 0]);
  });
  it('covers the wide range up, down and home', () => {
    expect(degrees(-3, 7)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 6, 5, 4, 3, 2, 1, 0, -1, -2, -3, -2, -1, 0]);
  });
  it('uses Oligon up and Apostrophos down', () => {
    const ex = scaleUpAndDown(0, 4);
    expect(ex.map((s) => s.neume.id)).toEqual(['ison', 'oligon', 'oligon', 'oligon', 'oligon', 'apostrophos', 'apostrophos', 'apostrophos', 'apostrophos']);
  });
  it('is selected by mode', () => {
    expect(generateExercise({ mode: 'scale', length: 99, minDegree: 0, maxDegree: 4 })).toHaveLength(9);
  });
});

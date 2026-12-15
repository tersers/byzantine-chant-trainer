import { describe, expect, it } from 'vitest';
import {
  DIATONIC_68,
  DIATONIC_72,
  WESTERN_DIATONIC,
  roundToSemitones,
  centsOffset,
  centsToMoria,
  nearestDegree,
  degreeName,
  degreeToCents,
  degreeToMoria,
  frequencyForDegree,
  nearestWesternNote,
  pianoNoteLabel,
} from '../src/scale';

describe('diatonic scale (72 moria)', () => {
  it('has cumulative moria 0,12,22,30,42,54,64,72 from Ni', () => {
    expect([0, 1, 2, 3, 4, 5, 6, 7].map((d) => degreeToMoria(d))).toEqual([0, 12, 22, 30, 42, 54, 64, 72]);
  });
  it('steps sum to one octave in both systems', () => {
    expect(DIATONIC_72.steps.reduce((a, b) => a + b)).toBe(72);
    expect(DIATONIC_68.steps.reduce((a, b) => a + b)).toBe(68);
  });
  it('places Pa 200 cents and Di 700 cents above Ni', () => {
    expect(degreeToCents(1)).toBeCloseTo(200);
    expect(degreeToCents(4)).toBeCloseTo(700);
  });
  it('places Vou and Zo lower than equal temperament (≈367 and ≈1067 cents)', () => {
    expect(degreeToCents(2)).toBeCloseTo(366.67, 1);
    expect(degreeToCents(6)).toBeCloseTo(1066.67, 1);
  });
  it('handles octaves above and below', () => {
    expect(frequencyForDegree(130, 7)).toBeCloseTo(260);
    expect(degreeToMoria(-1)).toBe(-8);
    expect(degreeToMoria(-3)).toBe(-30);
    expect(frequencyForDegree(200, -7)).toBeCloseTo(100);
  });
  it('rejects fractional degrees', () => {
    expect(() => degreeToMoria(1.5)).toThrow();
  });
  it('names degrees', () => {
    expect(degreeName(0)).toBe('Ni');
    expect(degreeName(7)).toBe("Ni'");
    expect(degreeName(-2)).toBe('Ke,');
    expect(degreeName(3, true)).toBe('Γα');
  });
});

describe('helpers', () => {
  it('measures cents off target, positive when sharp', () => {
    expect(centsOffset(440, 440)).toBe(0);
    expect(centsOffset(880, 440)).toBeCloseTo(1200);
    expect(centsOffset(430, 440)).toBeLessThan(0);
  });
  it('converts cents to moria', () => {
    expect(centsToMoria(100)).toBeCloseTo(6);
  });
  it('finds the nearest degree to a sung pitch', () => {
    expect(nearestDegree(130, frequencyForDegree(130, 2) * 1.01)).toBe(2);
    expect(nearestDegree(130, frequencyForDegree(130, -2))).toBe(-2);
    expect(nearestDegree(130, frequencyForDegree(130, 9))).toBe(9);
  });
  it('names nearest Western note', () => {
    expect(nearestWesternNote(440)).toEqual({ name: 'A4', cents: 0 });
    expect(nearestWesternNote(130.81).name).toBe('C3');
  });
  it('labels the nearest piano note in plain words', () => {
    expect(pianoNoteLabel(95.6)).toEqual({ note: 'Near piano G2', offset: '43 cents below' });
    expect(pianoNoteLabel(440)).toEqual({ note: 'Piano A4', offset: '' });
    expect(pianoNoteLabel(441).offset).toBe('4 cents above');
  });
});

describe('Western tuning (steps rounded to piano tones and semitones)', () => {
  it('turns 12 and 10 into a whole tone and 8 into a semitone: T T S T T T S', () => {
    expect(WESTERN_DIATONIC.steps).toEqual([12, 12, 6, 12, 12, 12, 6]);
    expect(WESTERN_DIATONIC.octaveMoria).toBe(72);
  });
  it('is a major scale from Ni in equal temperament', () => {
    expect([0, 1, 2, 3, 4, 5, 6, 7].map((d) => Math.round(degreeToCents(d, WESTERN_DIATONIC) * 1e6) / 1e6)).toEqual([
      0, 200, 400, 500, 700, 900, 1100, 1200,
    ]);
  });
  it('moves only Vou and Zo, each up 2 moria', () => {
    const moved = [0, 1, 2, 3, 4, 5, 6, 7].filter((d) => degreeToMoria(d, WESTERN_DIATONIC) !== degreeToMoria(d));
    expect(moved).toEqual([2, 6]);
    expect(degreeToMoria(2, WESTERN_DIATONIC) - degreeToMoria(2)).toBe(2);
    expect(degreeToMoria(6, WESTERN_DIATONIC) - degreeToMoria(6)).toBe(2);
  });
  it('handles notes below Ni', () => {
    expect(degreeToCents(-1, WESTERN_DIATONIC)).toBeCloseTo(-100);
    expect(degreeToCents(-3, WESTERN_DIATONIC)).toBeCloseTo(-500);
  });
  it('finds the nearest Western degree', () => {
    expect(nearestDegree(100, frequencyForDegree(100, 2, WESTERN_DIATONIC), WESTERN_DIATONIC)).toBe(2);
  });
  it('rounds any 72-moria scale to multiples of 6 moria', () => {
    expect(roundToSemitones({ id: 'x', name: 'x', octaveMoria: 72, steps: [14, 4, 9, 2, 15, 3, 25] }).steps).toEqual([
      12, 6, 12, 6, 18, 6, 24,
    ]);
  });
});

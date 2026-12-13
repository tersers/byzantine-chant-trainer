import { describe, expect, it } from 'vitest';
import { SYLLABLES, syllableFor } from '../src/audio';
import { DEGREE_NAMES } from '../src/scale';

describe('sung note names', () => {
  it('has one syllable per scale degree, in order', () => {
    expect(SYLLABLES.map((s) => s.name)).toEqual([...DEGREE_NAMES]);
  });
  it('picks the same syllable in every octave', () => {
    expect(syllableFor(0).name).toBe('Ni');
    expect(syllableFor(7).name).toBe('Ni');
    expect(syllableFor(-1).name).toBe('Zo');
    expect(syllableFor(-3).name).toBe('Di');
  });
});

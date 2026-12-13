import { describe, expect, it } from 'vitest';
import { choirDetunes } from '../src/audio';

describe('choir detuning', () => {
  it('spreads voices evenly around the note so the choir stays in tune', () => {
    const d = choirDetunes(6, 6);
    expect(d[0]).toBe(-6);
    expect(d[5]).toBe(6);
    expect(d.reduce((a, b) => a + b, 0)).toBeCloseTo(0, 10);
    expect(choirDetunes(1, 6)).toEqual([0]);
  });
});

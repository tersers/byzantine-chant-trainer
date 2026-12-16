import { describe, expect, it } from 'vitest';
import { flatZoOffsets } from '../src/attraction';

describe('flatZoOffsets', () => {
  it("lowers Zo between Ni' and a lower note", () => {
    expect(flatZoOffsets([7, 6, 5], 4)).toEqual([0, -4, 0]);
  });
  it('keeps Zo normal when the line stops on it or turns back up', () => {
    expect(flatZoOffsets([5, 6, 7, 6], 4)).toEqual([0, 0, 0, 0]);
    expect(flatZoOffsets([7, 6, 7], 4)).toEqual([0, 0, 0]);
  });
  it('keeps Zo normal on the way up', () => {
    expect(flatZoOffsets([4, 5, 6, 7], 4)).toEqual([0, 0, 0, 0]);
  });
  it('only lowers a Zo reached from the Ni just above', () => {
    // Ke Zo Ke: Zo came from below.
    expect(flatZoOffsets([5, 6, 5], 4)).toEqual([0, 0, 0]);
  });
  it('treats repeated Zos as one held note', () => {
    expect(flatZoOffsets([7, 6, 6, 5], 3)).toEqual([0, -3, -3, 0]);
    expect(flatZoOffsets([7, 6, 6, 7], 3)).toEqual([0, 0, 0, 0]);
  });
  it('works in the lower octave too (Ni Zo, Ke,)', () => {
    expect(flatZoOffsets([0, -1, -2], 4)).toEqual([0, -4, 0]);
  });
  it('does nothing when switched off', () => {
    expect(flatZoOffsets([7, 6, 5], 0)).toEqual([0, 0, 0]);
  });
});

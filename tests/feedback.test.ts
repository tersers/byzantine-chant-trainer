import { describe, expect, it } from 'vitest';
import { Smoother, StableBand, bandFor, bitLimit } from '../src/feedback';

/** Feed `cents(t)` every 33 ms from `from` to `to`; returns the band shown at each frame. */
function feed(sb: StableBand, cents: (t: number) => number | null, from: number, to: number) {
  const shown: (string | null)[] = [];
  for (let t = from; t <= to; t += 33) shown.push(sb.push(t, cents(t)));
  return shown;
}

/** The distinct words shown, ignoring the blank while a new sound settles. */
const words = (shown: (string | null)[]) => new Set(shown.filter((b) => b !== null));

describe('bandFor', () => {
  it('splits into five bands that scale with the tolerance', () => {
    expect(bitLimit(25)).toBe(55);
    expect(bitLimit(15)).toBe(45);
    expect(bitLimit(40)).toBe(80);
    expect(bandFor(0, 25)).toBe('in-tune');
    expect(bandFor(25, 25)).toBe('in-tune');
    expect(bandFor(-30, 25)).toBe('bit-low');
    expect(bandFor(40, 25)).toBe('bit-high');
    expect(bandFor(60, 25)).toBe('too-high');
    expect(bandFor(-120, 25)).toBe('too-low');
    expect(bandFor(60, 40)).toBe('bit-high');
  });
});

describe('Smoother', () => {
  it('eases toward a new value and forgets after a long silence', () => {
    const s = new Smoother(100, 300);
    expect(s.push(0, 0)).toBe(0);
    const half = s.push(100, 100)!;
    expect(half).toBeGreaterThan(55);
    expect(half).toBeLessThan(70);
    expect(s.push(150, null)).toBeNull();
    // A short gap keeps the history...
    expect(s.push(200, 100)!).toBeLessThan(100);
    s.push(250, null);
    s.push(600, null);
    // ...a long one does not.
    expect(s.push(633, 40)).toBe(40);
  });
});

describe('StableBand', () => {
  it('lets a new sound settle before showing a word', () => {
    const sb = new StableBand(25);
    // A scoop from far above that lands in tune after 100 ms.
    const shown = feed(sb, (t) => (t < 100 ? 200 : 0), 0, 1000);
    expect(new Set(shown)).toEqual(new Set([null, 'in-tune']));
    expect(shown.indexOf('in-tune') * 33).toBeLessThanOrEqual(250);
  });

  it('does not flicker when the voice wobbles across the edge of the in-tune zone', () => {
    const sb = new StableBand(25);
    // ±12 cents of vibrato around +22: raw readings keep crossing the +25 edge.
    const shown = feed(sb, (t) => 22 + 12 * Math.sin(t / 40), 0, 3000);
    expect(words(shown)).toEqual(new Set(['in-tune']));
  });

  it('ignores a single glitchy reading', () => {
    const sb = new StableBand(25);
    const shown = feed(sb, (t) => (t === 495 ? 300 : 0), 0, 1500);
    expect(words(shown)).toEqual(new Set(['in-tune']));
  });

  it('follows a real move within about half a second', () => {
    const sb = new StableBand(25);
    feed(sb, () => 0, 0, 1000);
    const shown = feed(sb, () => 90, 1033, 1600);
    expect(shown.at(-1)).toBe('too-high');
    const firstChange = shown.findIndex((b) => b !== 'in-tune');
    expect(firstChange * 33).toBeLessThan(500);
  });

  it('keeps the word through a breath and clears it after a real stop', () => {
    const sb = new StableBand(25);
    feed(sb, () => -40, 0, 1000);
    expect(sb.band).toBe('bit-low');
    feed(sb, () => null, 1033, 1250);
    expect(sb.band).toBe('bit-low');
    feed(sb, () => null, 1283, 1700);
    expect(sb.band).toBeNull();
  });

  it('starts fresh after reset', () => {
    const sb = new StableBand(25);
    feed(sb, () => 100, 0, 1000);
    sb.reset();
    expect(sb.band).toBeNull();
    expect(feed(sb, () => 0, 1033, 1300).at(-1)).toBe('in-tune');
  });
});

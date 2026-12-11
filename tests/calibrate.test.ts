import { describe, expect, it } from 'vitest';
import { NiCalibrator, median, niRangeTip } from '../src/calibrate';

const run = (c: NiCalibrator, from: number, to: number, hzAt: (t: number) => number | null, step = 33) => {
  let s = c.push(from, hzAt(from));
  for (let t = from + step; t <= to && s.status === 'listening'; t += step) s = c.push(t, hzAt(t));
  return s;
};

describe('median', () => {
  it('handles odd and even lengths', () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 2, 3])).toBe(2.5);
  });
});

describe('NiCalibrator', () => {
  it('locks onto a steady note after about 1.3 s', () => {
    const c = new NiCalibrator();
    let doneAt = -1;
    let s = c.push(0, 147);
    for (let t = 33; t <= 3000 && s.status === 'listening'; t += 33) {
      s = c.push(t, 147);
      doneAt = t;
    }
    expect(s.status).toBe('done');
    if (s.status === 'done') expect(s.niHz).toBeCloseTo(147, 5);
    expect(doneAt).toBeGreaterThan(1200);
    expect(doneAt).toBeLessThan(1400);
  });

  it('tolerates natural vibrato (±30 cents at 5.5 Hz)', () => {
    const c = new NiCalibrator();
    const s = run(c, 0, 3000, (t) => 147 * Math.pow(2, (30 * Math.sin((2 * Math.PI * 5.5 * t) / 1000)) / 1200));
    expect(s.status).toBe('done');
    if (s.status === 'done') expect(Math.abs(1200 * Math.log2(s.niHz / 147))).toBeLessThan(10);
  });

  it('ignores a single octave-glitch frame', () => {
    const c = new NiCalibrator();
    const s = run(c, 0, 1400, (t) => (t === 660 ? 294 : 147));
    expect(s.status).toBe('done');
  });

  it('does not lock while the singer slides', () => {
    const c = new NiCalibrator();
    const s = run(c, 0, 3000, (t) => 147 * Math.pow(2, t / 3000)); // a full-octave glide
    expect(s.status).toBe('listening');
  });

  it('restarts after a silence longer than 300 ms', () => {
    const c = new NiCalibrator();
    run(c, 0, 900, () => 147);
    c.push(1300, null);
    const s = c.push(1333, 147);
    expect(s.status).toBe('listening');
    if (s.status === 'listening') expect(s.progress).toBeLessThan(0.1);
  });
});

describe('niRangeTip', () => {
  it('only speaks up at the extremes', () => {
    expect(niRangeTip(80)).toMatch(/low/);
    expect(niRangeTip(400)).toMatch(/high/);
    expect(niRangeTip(147)).toBeNull();
  });
});

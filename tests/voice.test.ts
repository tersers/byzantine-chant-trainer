import { readFileSync } from 'node:fs';
import { PitchDetector } from 'pitchy';
import { describe, expect, it } from 'vitest';
import { centsOffset, frequencyForDegree } from '../src/scale';
import { findNotes, findPitchMarks, trackPitch } from '../src/voice/analysis';
import meta from '../src/voice/notes.json';
import { noteForDegree, noteSource, parseWav16, type VoiceMeta } from '../src/voice/notes';
import * as psola from '../src/voice/psola';
import type { NoteSource } from '../src/voice/psola';
import { Stretcher } from '../src/voice/stretch';

const stretcher = await Stretcher.load();
const engines = [
  { name: 'Signalsmith Stretch', renderTone: stretcher.renderTone.bind(stretcher), renderLoop: stretcher.renderLoop.bind(stretcher) },
  { name: 'PSOLA (fallback)', renderTone: psola.renderTone, renderLoop: psola.renderLoop },
];

const voice = meta as unknown as VoiceMeta;
const sources: NoteSource[] = voice.notes.map((n) => {
  const { data, sampleRate } = parseWav16(readFileSync(new URL(`../src/voice/notes/${n.file}`, import.meta.url)).buffer);
  return noteSource(n, data, sampleRate);
});

/** Median pitch over the middle of a sound. */
function pitchOf(x: Float32Array, sr: number, from = 0.35, to = 0.75): number {
  const win = 2048;
  const det = PitchDetector.forFloat32Array(win);
  const found: number[] = [];
  for (let at = Math.floor(x.length * from); at + win < x.length * to; at += 512) {
    const [hz, clarity] = det.findPitch(x.subarray(at, at + win), sr);
    if (clarity > 0.9) found.push(hz);
  }
  found.sort((a, b) => a - b);
  return found[found.length >> 1];
}

describe('the recorded scale', () => {
  it('has the eight notes from Ni to upper Ni, each sung close to the 72-moria scale', () => {
    expect(voice.notes.map((n) => n.name)).toEqual(['Ni', 'Pa', 'Vou', 'Ga', 'Di', 'Ke', 'Zo', "Ni'"]);
    voice.notes.forEach((n, d) => {
      // The singer is a person: within about 2 moria of where the scale puts each note.
      const want = frequencyForDegree(voice.notes[0].hz, d);
      expect(Math.abs(centsOffset(n.hz, want)), n.name).toBeLessThan(40);
    });
  });

  it('matches its audio: the marks sit inside each file and step at the sung pitch', () => {
    sources.forEach((s, d) => {
      expect(s.sampleRate).toBe(voice.sampleRate);
      expect(s.marks[0]).toBeGreaterThan(0);
      expect(s.marks[s.marks.length - 1]).toBeLessThan(s.data.length);
      const mid = s.marks.filter((m) => m > s.steadyStart && m < s.steadyEnd);
      const step = (mid[mid.length - 1] - mid[0]) / (mid.length - 1);
      expect(Math.abs(centsOffset(s.sampleRate / step, s.hz)), voice.notes[d].name).toBeLessThan(15);
    });
  });

  it('sings each degree with its own name, low notes from the octave above', () => {
    expect([0, 1, 6, 7].map(noteForDegree)).toEqual([0, 1, 6, 7]);
    expect([-1, -2, -3].map(noteForDegree)).toEqual([6, 5, 4]);
  });
});

describe.each(engines)('pitch shifting with $name', ({ renderTone }) => {
  for (const ni of [98, 130, 196, 262]) {
    it(`puts every note of the scale on pitch for Ni = ${ni} Hz`, () => {
      for (let d = 0; d <= 7; d++) {
        const hz = frequencyForDegree(ni, d);
        const src = sources[noteForDegree(d)];
        const out = renderTone(src, { hz, seconds: 1.2 });
        expect(out.length).toBe(Math.round(1.2 * src.sampleRate));
        // Within a fifth of a morion (about 3 cents).
        expect(Math.abs(centsOffset(pitchOf(out, src.sampleRate), hz)), `degree ${d}`).toBeLessThan(3.5);
        expect(out.every(Number.isFinite)).toBe(true);
      }
    });
  }

  it('makes a note longer or shorter without changing its pitch', () => {
    for (const seconds of [1.5, 2.5]) {
      const out = renderTone(sources[2], { hz: 150, seconds });
      expect(out.length).toBe(Math.round(seconds * sources[2].sampleRate));
      expect(Math.abs(centsOffset(pitchOf(out, sources[2].sampleRate), 150))).toBeLessThan(3.5);
    }
  });
});

describe.each(engines)('the ison loop with $name', ({ renderLoop }) => {
  for (const ni of [110, 220]) {
    it(`loops seamlessly on Ni = ${ni} Hz`, () => {
      const sr = sources[0].sampleRate;
      const loop = renderLoop(sources[0], { hz: ni, seconds: 12 });
      expect(Math.abs(centsOffset(pitchOf(loop, sr, 0, 1), ni))).toBeLessThan(2);
      // The jump from the last sample back to the first is no bigger than the steps inside the loop.
      const steps = Array.from(loop.subarray(1), (v, i) => Math.abs(v - loop[i])).sort((a, b) => a - b);
      const seam = Math.abs(loop[0] - loop[loop.length - 1]);
      expect(seam).toBeLessThanOrEqual(steps[Math.floor(steps.length * 0.999)]);
      // And the level holds steady: no second-long fade or swell.
      const sec = Array.from({ length: 12 }, (_, k) => {
        const part = loop.subarray(k * sr, (k + 1) * sr);
        return Math.sqrt(part.reduce((a, v) => a + v * v, 0) / part.length);
      });
      expect(Math.max(...sec) / Math.min(...sec)).toBeLessThan(1.5);
    });
  }
});

describe('a low voice', () => {
  /** Share of 1 ms windows in the middle of a sound that are near silent (under 5% of its level). */
  function quietShare(x: Float32Array, sr: number): number {
    const w = Math.round(sr / 1000);
    const a = Math.floor(x.length * 0.35);
    const b = Math.floor(x.length * 0.75);
    let total = 0;
    for (let i = a; i < b; i++) total += x[i] * x[i];
    const rms = Math.sqrt(total / (b - a));
    let quiet = 0;
    let windows = 0;
    for (let i = a; i + w < b; i += w) {
      let sum = 0;
      for (let j = i; j < i + w; j++) sum += x[j] * x[j];
      if (Math.sqrt(sum / w) < 0.05 * rms) quiet++;
      windows++;
    }
    return quiet / windows;
  }

  it('sounds continuous with Signalsmith Stretch, where PSOLA leaves a gap in every cycle', () => {
    // The singer's Ni is about 249 Hz; a bass's is nearer 95 Hz, well over an octave lower.
    for (const ni of [95, 125]) {
      for (const d of [0, 3, 7]) {
        const src = sources[noteForDegree(d)];
        const hz = frequencyForDegree(ni, d);
        expect(quietShare(stretcher.renderTone(src, { hz, seconds: 1.2 }), src.sampleRate), `Ni ${ni}, degree ${d}`).toBe(0);
      }
    }
    // The reason for the change: PSOLA's grains sit far apart, with silence between them.
    expect(quietShare(psola.renderTone(sources[0], { hz: 95, seconds: 1.2 }), sources[0].sampleRate)).toBeGreaterThan(0.2);
  });
});

describe('the PSOLA ison loop', () => {
  it('is a whole number of cycles, so the loop point falls on the same place in a cycle', () => {
    const sr = sources[0].sampleRate;
    const loop = psola.renderLoop(sources[0], { hz: 110, seconds: 12 });
    const cycles = (loop.length * 110) / sr;
    expect(Math.abs(cycles - Math.round(cycles))).toBeLessThan(0.01);
  });
});

describe('analysis', () => {
  /** A buzzy synthetic voice: a pulse per cycle through a resonance, gliding from `from` to `to` Hz. */
  function voiceLike(sr: number, seconds: number, from: number, to: number): Float32Array {
    const x = new Float32Array(Math.round(sr * seconds));
    let phase = 0;
    let y1 = 0;
    let y2 = 0;
    const r = 0.97;
    const w = (2 * Math.PI * 700) / sr;
    for (let i = 0; i < x.length; i++) {
      const t = i / x.length;
      const f = from + (to - from) * Math.min(1, t * 3);
      phase += f / sr;
      const pulse = phase >= 1 ? 1 : 0;
      if (phase >= 1) phase -= 1;
      const y = pulse + 2 * r * Math.cos(w) * y1 - r * r * y2 + 0.3 * Math.sin(2 * Math.PI * phase);
      y2 = y1;
      y1 = y;
      const env = Math.min(1, i / (0.05 * sr), (x.length - i) / (0.05 * sr));
      x[i] = 0.05 * y * env;
    }
    return x;
  }

  it('finds one mark per cycle, through a scoop into the note', () => {
    const sr = 32000;
    const pad = new Float32Array(sr / 2);
    const sung = voiceLike(sr, 1.5, 180, 220);
    const x = new Float32Array(pad.length * 2 + sung.length);
    x.set(sung, pad.length);
    const frames = trackPitch(x, sr);
    const notes = findNotes(frames, sr);
    expect(notes).toHaveLength(1);
    expect(Math.abs(centsOffset(notes[0].hz, 220))).toBeLessThan(5);
    const { marks, voiced } = findPitchMarks(x, sr, frames, notes[0]);
    // Voiced throughout, except perhaps a few marks in the fade in and out at the very ends.
    expect(voiced.filter((v) => !v).length).toBeLessThan(10);
    expect(voiced.slice(10, -10).every(Boolean)).toBe(true);
    for (let i = 1; i < marks.length; i++) {
      if (!voiced[i] || !voiced[i - 1]) continue;
      const hz = sr / (marks[i] - marks[i - 1]);
      expect(hz).toBeGreaterThan(170);
      expect(hz).toBeLessThan(232);
    }
    // About as many marks as cycles sung.
    const held = marks.filter((m) => m > notes[0].steadyStart && m < notes[0].steadyEnd).length;
    expect(Math.abs(held - ((notes[0].steadyEnd - notes[0].steadyStart) / sr) * 220)).toBeLessThan(3);
  });
});

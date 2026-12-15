/**
 * The recorded scale: one sung note name per degree, Ni up to the upper Ni, cut from a recording
 * of one singer by scripts/build-voice.mjs. `notes.json` holds each note's pitch and pitch marks;
 * the audio is in `notes/*.wav` (mono, 16-bit).
 */
import type { NoteSource } from './psola';

export interface NoteMeta {
  name: string;
  file: string;
  /** The pitch it was sung at (Hz). */
  hz: number;
  /** Held stretch [start, end], in samples. */
  steady: [number, number];
  /** Pitch marks, in samples. */
  marks: number[];
  /** Runs of unvoiced marks, as [first, last] indexes into `marks`. */
  unvoiced: [number, number][];
}

export interface VoiceMeta {
  sampleRate: number;
  notes: NoteMeta[];
}

/** Which recorded note sings a scale degree: its own name, from whichever octave. */
export function noteForDegree(degree: number): number {
  if (degree === 7) return 7;
  return ((degree % 7) + 7) % 7;
}

/** Samples of a mono 16-bit PCM WAV file, as written by scripts/build-voice.mjs. */
export function parseWav16(bytes: ArrayBuffer): { data: Float32Array; sampleRate: number } {
  const view = new DataView(bytes);
  const tag = (at: number) => String.fromCharCode(...new Uint8Array(bytes, at, 4));
  if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE') throw new Error('Not a WAV file');
  let at = 12;
  let sampleRate = 0;
  while (at + 8 <= bytes.byteLength) {
    const id = tag(at);
    const size = view.getUint32(at + 4, true);
    const body = at + 8;
    if (id === 'fmt ') {
      const format = view.getUint16(body, true);
      const channels = view.getUint16(body + 2, true);
      const bits = view.getUint16(body + 14, true);
      if (format !== 1 || channels !== 1 || bits !== 16) throw new Error('Expected mono 16-bit PCM');
      sampleRate = view.getUint32(body + 4, true);
    } else if (id === 'data') {
      const n = Math.floor(Math.min(size, bytes.byteLength - body) / 2);
      const data = new Float32Array(n);
      for (let i = 0; i < n; i++) data[i] = view.getInt16(body + i * 2, true) / 32768;
      return { data, sampleRate };
    }
    at = body + size + (size & 1);
  }
  throw new Error('WAV file has no data');
}

/** A note ready for the pitch shifter. */
export function noteSource(meta: NoteMeta, data: Float32Array, sampleRate: number): NoteSource {
  const voiced = meta.marks.map(() => true);
  for (const [a, b] of meta.unvoiced) for (let k = a; k <= b; k++) voiced[k] = false;
  return { data, sampleRate, marks: meta.marks, voiced, hz: meta.hz, steadyStart: meta.steady[0], steadyEnd: meta.steady[1] };
}

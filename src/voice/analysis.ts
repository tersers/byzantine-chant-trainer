/**
 * Analysis of a sung recording: pitch track, where each sung note is, and pitch marks (one per
 * vocal-cord cycle) for pitch shifting. scripts/build-voice.mjs runs this on the singer's recording
 * to cut it into one sample per note; the tests run it on synthetic voices.
 *
 * Kept free of DOM and Node APIs, and imported with an explicit extension elsewhere, so that Node can
 * run it directly (node --experimental-strip-types).
 */
import { PitchDetector } from 'pitchy';

export interface PitchFrame {
  /** Centre of the frame, in samples. */
  at: number;
  /** Detected pitch in Hz (0 when there's none). */
  hz: number;
  /** McLeod clarity, 0 to 1: how periodic the frame is. */
  clarity: number;
  /** RMS level in dBFS. */
  db: number;
}

export interface NoteSpan {
  /** First and last sample with sound in them. */
  start: number;
  end: number;
  /** The note's pitch: median over its held part, in Hz. */
  hz: number;
  /** The longest stretch held within ±35 cents of `hz`, in samples. */
  steadyStart: number;
  steadyEnd: number;
}

export interface PitchMarks {
  /** One sample position per cycle while voiced; every few ms through unvoiced sounds. */
  marks: number[];
  /** Whether each mark is in a voiced (pitched) part. */
  voiced: boolean[];
}

/** A clarity at or above this counts as voiced. */
const VOICED_CLARITY = 0.8;

const cents = (a: number, b: number) => 1200 * Math.log2(a / b);

function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Pitch and level every `hop` samples, over frames of `win` samples. */
export function trackPitch(x: Float32Array, sr: number, hop = Math.round(sr * 0.0025), win = 1024): PitchFrame[] {
  const detector = PitchDetector.forFloat32Array(win);
  detector.minVolumeDecibels = -60;
  const frames: PitchFrame[] = [];
  const buf = new Float32Array(win);
  for (let at = win / 2; at + win / 2 <= x.length; at += hop) {
    buf.set(x.subarray(at - win / 2, at + win / 2));
    let sum = 0;
    for (let i = 0; i < win; i++) sum += buf[i] * buf[i];
    const db = 10 * Math.log10(sum / win + 1e-20);
    const [hz, clarity] = detector.findPitch(buf, sr);
    frames.push({ at, hz: Number.isFinite(hz) && clarity > 0 ? hz : 0, clarity: Number.isFinite(clarity) ? clarity : 0, db });
  }
  return frames;
}

/**
 * Split a recording into sung notes: runs of sound separated by at least `minGap` seconds of quiet.
 * Short breaks inside a note, such as the stop in "Ga", stay part of it.
 */
export function findNotes(frames: PitchFrame[], sr: number, { quietDb = -42, minGap = 0.2, minLength = 0.4 } = {}): NoteSpan[] {
  const spans: [number, number][] = [];
  let open = -1;
  let lastLoud = -1;
  frames.forEach((f, i) => {
    if (f.db > quietDb) {
      if (open < 0) open = i;
      else if (frames[i].at - frames[lastLoud].at > minGap * sr) {
        spans.push([open, lastLoud]);
        open = i;
      }
      lastLoud = i;
    }
  });
  if (open >= 0) spans.push([open, lastLoud]);

  const notes: NoteSpan[] = [];
  for (const [a, b] of spans) {
    const start = frames[a].at;
    const end = frames[b].at;
    if (end - start < minLength * sr) continue;
    const span = frames.slice(a, b + 1);
    const n = span.length;
    // The held part: the middle of the note, where singers settle, minus onset and release.
    const middle = span.slice(Math.floor(n * 0.3), Math.ceil(n * 0.8)).filter((f) => f.clarity >= 0.9 && f.hz > 0);
    if (middle.length === 0) continue;
    const hz = median(middle.map((f) => f.hz));
    let best: [number, number] = [0, -1];
    let runStart = -1;
    span.forEach((f, i) => {
      const held = f.clarity >= 0.9 && f.hz > 0 && Math.abs(cents(f.hz, hz)) < 35;
      if (held && runStart < 0) runStart = i;
      if ((!held || i === n - 1) && runStart >= 0) {
        const runEnd = held ? i : i - 1;
        if (runEnd - runStart > best[1] - best[0]) best = [runStart, runEnd];
        runStart = -1;
      }
    });
    notes.push({ start, end, hz: median(span.slice(best[0], best[1] + 1).map((f) => f.hz)), steadyStart: span[best[0]].at, steadyEnd: span[best[1]].at });
  }
  return notes;
}

/** Zero-phase low-pass (a two-pole filter run forwards then backwards), for finding cycle peaks. */
export function lowPass(x: Float32Array, sr: number, hz: number): Float32Array {
  const w = (2 * Math.PI * hz) / sr;
  const q = Math.SQRT1_2;
  const alpha = Math.sin(w) / (2 * q);
  const cos = Math.cos(w);
  const a0 = 1 + alpha;
  const b0 = (1 - cos) / 2 / a0;
  const b1 = (1 - cos) / a0;
  const a1 = (-2 * cos) / a0;
  const a2 = (1 - alpha) / a0;
  const pass = (input: Float32Array, reverse: boolean) => {
    const out = new Float32Array(input.length);
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let k = 0; k < input.length; k++) {
      const i = reverse ? input.length - 1 - k : k;
      const y = b0 * input[i] + b1 * x1 + b0 * x2 - a1 * y1 - a2 * y2;
      x2 = x1; x1 = input[i]; y2 = y1; y1 = y;
      out[i] = y;
    }
    return out;
  };
  return pass(pass(x, false), true);
}

/**
 * Pitch marks for one note between `start` and `end`: the peak of each cycle of the note's
 * fundamental (low-passed so there's one clear peak per cycle), walked out from the loudest held
 * cycle in both directions. Where the voice isn't pitched (a "k", the stop in "Ga"), marks go every
 * `unvoicedStep` seconds and are flagged unvoiced, so pitch shifting copies those parts as they are.
 */
export function findPitchMarks(x: Float32Array, sr: number, frames: PitchFrame[], note: NoteSpan, unvoicedStep = 0.004): PitchMarks {
  const y = lowPass(x, sr, note.hz * 1.25);
  const hop = frames[1].at - frames[0].at;
  const first = frames[0].at;
  /** Pitch at a sample, 0 where unvoiced. */
  const pitchAt = (s: number) => {
    const i = Math.round((s - first) / hop);
    const f = frames[Math.max(0, Math.min(frames.length - 1, i))];
    // Within a note, pitch can't sensibly be more than an octave away from the note itself.
    const ok = f.clarity >= VOICED_CLARITY && f.hz > 0 && Math.abs(cents(f.hz, note.hz)) < 700;
    return ok ? f.hz : 0;
  };
  const peakIn = (a: number, b: number) => {
    let best = Math.round(a);
    for (let i = Math.max(note.start, Math.round(a)); i <= Math.min(note.end, Math.round(b)); i++) if (y[i] > y[best]) best = i;
    return best;
  };

  // Anchor: a peak in the loudest part of the held stretch.
  let anchorAt = note.steadyStart;
  let loud = -Infinity;
  for (const f of frames) {
    if (f.at >= note.steadyStart && f.at <= note.steadyEnd && f.db > loud) {
      loud = f.db;
      anchorAt = f.at;
    }
  }
  const p0 = sr / pitchAt(anchorAt);
  const anchor = peakIn(anchorAt - p0 / 2, anchorAt + p0 / 2);

  const walk = (dir: 1 | -1) => {
    const out: { at: number; voiced: boolean }[] = [];
    let m = anchor;
    let wasVoiced = true;
    for (;;) {
      // Look ahead half a cycle, so a rising or falling note steps by the cycle it's entering.
      const f = pitchAt(m + dir * (sr / (pitchAt(m) || note.hz)) * 0.5);
      let next: number;
      let voiced: boolean;
      if (f > 0) {
        const p = sr / f;
        // Coming out of an unvoiced part there's no previous peak to step from: search a whole cycle.
        const [lo, hi] = wasVoiced ? [0.7, 1.3] : [0.5, 1.5];
        const a = m + dir * p * lo;
        const b = m + dir * p * hi;
        next = peakIn(Math.min(a, b), Math.max(a, b));
        voiced = true;
      } else {
        next = Math.round(m + dir * unvoicedStep * sr);
        voiced = false;
      }
      if (next < note.start || next > note.end || next === m) break;
      out.push({ at: next, voiced });
      m = next;
      wasVoiced = voiced;
    }
    return out;
  };
  const before = walk(-1).reverse();
  const after = walk(1);
  const all = [...before, { at: anchor, voiced: true }, ...after];
  return { marks: all.map((m) => m.at), voiced: all.map((m) => m.voiced) };
}

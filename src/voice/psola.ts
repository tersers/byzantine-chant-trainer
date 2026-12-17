/**
 * Pitch shifting of a sung note by PSOLA (pitch-synchronous overlap-add).
 *
 * The recording is cut into grains, one per vocal-cord cycle, centred on the note's pitch marks and
 * two cycles long. Laying those grains down closer together raises the pitch, further apart lowers
 * it, while each grain keeps the shape of the singer's mouth (the formants). So a note moved down an
 * octave still sounds like a person singing, not like a tape slowed down, and it keeps its length.
 *
 * Also renders a seamless loop for the ison: the grains are laid around a circle, so the end of the
 * buffer runs straight into its start.
 */

export interface NoteSource {
  /** The note's samples. */
  data: Float32Array;
  sampleRate: number;
  /** Pitch marks, in samples of `data`, and whether each is voiced. */
  marks: number[];
  voiced: boolean[];
  /** The note's held pitch (Hz). */
  hz: number;
  /** The held stretch, in samples, for looping. */
  steadyStart: number;
  steadyEnd: number;
}

export interface ToneOptions {
  /** Pitch to sing at (Hz). */
  hz: number;
  /** Length of the note, in seconds. */
  seconds: number;
  /**
   * How much of the singer's own pitch movement to keep, 0 to 1: 0 is a flat note, 1 keeps their
   * scoop into the note and their wobble at full size. In between keeps it natural but closer to the
   * target.
   */
  follow?: number;
  /** RMS level to even every note out to. */
  rms?: number;
}

export interface LoopOptions {
  hz: number;
  /** Rough length of the loop: it is rounded to a whole number of cycles. */
  seconds: number;
  follow?: number;
  rms?: number;
}

export interface Grain {
  /** Centre, in source samples. */
  at: number;
  /** Half-length: one cycle, or the mark spacing where unvoiced. */
  half: number;
  voiced: boolean;
  /** Local pitch (Hz), from the spacing of neighbouring marks. */
  hz: number;
}

/** Spoken onset and release lengths kept at their own speed when a note is made longer or shorter. */
const HEAD = 0.3;
const TAIL = 0.3;
/** How far inside the held stretch the ison loop keeps (seconds). */
const LOOP_INSET = 0.15;

export function grains(src: NoteSource): Grain[] {
  const { marks, voiced, sampleRate } = src;
  return marks.map((at, i) => {
    const prev = i > 0 ? at - marks[i - 1] : marks[i + 1] - at;
    const next = i < marks.length - 1 ? marks[i + 1] - at : prev;
    const period = (prev + next) / 2;
    const v = voiced[i];
    return { at, half: Math.max(2, Math.round(period)), voiced: v, hz: v ? sampleRate / period : 0 };
  });
}

/** Index of the grain whose centre is nearest `at`. */
export function nearest(gs: Grain[], at: number): number {
  let lo = 0;
  let hi = gs.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (gs[mid].at <= at) lo = mid;
    else hi = mid;
  }
  return Math.abs(gs[lo].at - at) <= Math.abs(gs[hi].at - at) ? lo : hi;
}

/** Add grain `g` of `data`, Hann-windowed, centred at `pos` in `out` (wrapping around if `wrap`). */
function addGrain(out: Float32Array, pos: number, data: Float32Array, g: Grain, gain: number, wrap: boolean): void {
  const n = out.length;
  const centre = Math.round(pos);
  const src = Math.round(g.at);
  for (let j = -g.half + 1; j < g.half; j++) {
    const s = src + j;
    if (s < 0 || s >= data.length) continue;
    let o = centre + j;
    if (wrap) o = ((o % n) + n) % n;
    else if (o < 0 || o >= n) continue;
    const w = 0.5 + 0.5 * Math.cos((Math.PI * j) / g.half);
    out[o] += data[s] * w * gain;
  }
}

/** The output cycle length (samples) for a grain: its own pitch movement, scaled, around `hz`. */
function outPeriod(g: Grain, src: NoteSource, hz: number, follow: number, sr: number): number {
  return sr / (hz * Math.pow(g.hz / src.hz, follow));
}

export function normalise(out: Float32Array, rms: number, from = 0, to = out.length): void {
  let sum = 0;
  for (let i = from; i < to; i++) sum += out[i] * out[i];
  const now = Math.sqrt(sum / Math.max(1, to - from));
  if (now > 0) {
    const k = rms / now;
    for (let i = 0; i < out.length; i++) out[i] *= k;
  }
}

/**
 * Sing the note at `hz` for `seconds`. The onset and release keep their natural speed; the held part
 * in between is stretched or squeezed to fit.
 */
export function renderTone(src: NoteSource, opts: ToneOptions): Float32Array {
  const sr = src.sampleRate;
  const follow = opts.follow ?? 0.5;
  const gs = grains(src);
  const map = toneMap(src, opts.seconds);
  const out = new Float32Array(map.outLen);
  for (let u = 0; u < map.outLen; ) {
    const i = nearest(gs, map.srcAt(u));
    const g = gs[i];
    addGrain(out, u, src.data, g, 1, false);
    u += g.voiced ? outPeriod(g, src, opts.hz, follow, sr) : g.half;
  }
  finishTone(out, map, opts.rms ?? 0.2, sr);
  return out;
}

/** How a note of `seconds` is laid out over its recording. */
export interface ToneMap {
  /** Output length, in samples. */
  outLen: number;
  /** Onset and release lengths, in samples, kept at their own speed. */
  head: number;
  tail: number;
  /** Output sample → source sample (fractional). */
  srcAt: (u: number) => number;
}

/**
 * Output time → source time for a note of `seconds`: the onset and release play at their own speed,
 * and the held part in between is stretched or squeezed to fit.
 */
export function toneMap(src: NoteSource, seconds: number): ToneMap {
  const sr = src.sampleRate;
  const first = src.marks[0];
  const last = src.marks[src.marks.length - 1];
  const srcLen = last - first;
  const outLen = Math.max(Math.round(seconds * sr), Math.round(0.2 * sr));
  let head = Math.min(HEAD * sr, srcLen / 3);
  let tail = Math.min(TAIL * sr, srcLen / 3);
  if (head + tail > outLen) {
    const k = outLen / (head + tail);
    head *= k;
    tail *= k;
  }
  const midOut = outLen - head - tail;
  const midSrc = srcLen - head - tail;
  const srcAt = (u: number) => {
    if (u <= head) return first + u;
    if (u >= outLen - tail) return last - (outLen - u);
    return first + head + ((u - head) / Math.max(1, midOut)) * midSrc;
  };
  return { outLen, head, tail, srcAt };
}

/** Even out the level over the held part, then soften the very ends. */
export function finishTone(out: Float32Array, map: ToneMap, rms: number, sr: number): void {
  normalise(out, rms, Math.round(map.head), Math.round(map.outLen - map.tail));
  const fadeIn = Math.round(0.005 * sr);
  const fadeOut = Math.min(Math.round(0.06 * sr), out.length >> 2);
  for (let i = 0; i < fadeIn; i++) out[i] *= i / fadeIn;
  for (let i = 0; i < fadeOut; i++) out[out.length - 1 - i] *= i / fadeOut;
}

/**
 * A seamless loop of the held note at `hz`, for the ison. The grains come from the held stretch,
 * wandering back and forth through it (two slow, unrelated sweeps, so the repeat isn't obvious), each
 * evened out to the same level, and are laid around a circle: the buffer's end flows into its start
 * with no seam to click or crossfade.
 */
export function renderLoop(src: NoteSource, opts: LoopOptions): Float32Array {
  const sr = src.sampleRate;
  const follow = opts.follow ?? 0.3;
  const gs = grains(src);
  // Only voiced grains from the held stretch, kept clear of the consonant before it and the release
  // after it.
  const lo = nearest(gs, src.steadyStart + LOOP_INSET * sr);
  const hi = nearest(gs, src.steadyEnd - LOOP_INSET * sr);
  if (hi - lo < 8) throw new Error('Held stretch too short to loop');
  const held = gs.slice(lo, hi + 1).filter((g) => g.voiced);

  // Level of each grain, so every one can be evened out to the same level.
  const level = held.map((g) => {
    let sum = 0;
    for (let j = -g.half; j < g.half; j++) sum += (src.data[Math.round(g.at) + j] ?? 0) ** 2;
    return Math.sqrt(sum / (2 * g.half));
  });
  const typical = [...level].sort((a, b) => a - b)[level.length >> 1];

  const nominal = sr / opts.hz;
  const cycles = Math.max(1, Math.round((opts.seconds * sr) / nominal));
  const outLen = Math.round(cycles * nominal);
  const a = held[0].at;
  const b = held[held.length - 1].at;
  const centre = (a + b) / 2;
  const reach = (b - a) / 2;
  // Source position for output time u (0..outLen): periodic in outLen, at most about real speed.
  const srcAt = (u: number) => {
    const t = (2 * Math.PI * u) / outLen;
    return centre + reach * (0.65 * Math.sin(3 * t) + 0.35 * Math.sin(5 * t + 1.3));
  };
  const pick = (u: number) => {
    const at = srcAt(u);
    let lo2 = 0;
    let hi2 = held.length - 1;
    while (hi2 - lo2 > 1) {
      const mid = (lo2 + hi2) >> 1;
      if (held[mid].at <= at) lo2 = mid;
      else hi2 = mid;
    }
    return Math.abs(held[lo2].at - at) <= Math.abs(held[hi2].at - at) ? lo2 : hi2;
  };

  // Lay out the cycles, then scale them to fill the loop exactly, so the last runs into the first.
  const positions: number[] = [];
  const chosen: number[] = [];
  let u = 0;
  while (positions.length < cycles) {
    const i = pick(u);
    positions.push(u);
    chosen.push(i);
    u += outPeriod(held[i], src, opts.hz, follow, sr);
  }
  const scale = outLen / u;
  const out = new Float32Array(outLen);
  positions.forEach((p, k) => addGrain(out, p * scale, src.data, held[chosen[k]], typical / level[chosen[k]], true));
  normalise(out, opts.rms ?? 0.2);
  return out;
}

/**
 * Pitch shifting with Signalsmith Stretch (MIT, vendored WASM build in ./vendor).
 *
 * PSOLA (./psola.ts) moves a note by laying one grain per vocal-cord cycle closer together or
 * further apart. That works for a few steps, but the singer's Ni is about 249 Hz and many users'
 * Ni is an octave or more lower: the grains then sit so far apart that each cycle is a short burst
 * with silence after it, which sounds buzzy and robotic. Signalsmith Stretch works on the spectrum
 * instead, so a lowered note keeps a full, continuous sound. It also keeps the singer's formants
 * (the shape of the mouth), and moves them a little with large shifts, as a lower voice's would be.
 *
 * Rendering is synchronous and offline (a 1.2 s note takes a few tens of milliseconds), so notes
 * can be cached as plain buffers exactly as before.
 */
import { StretchModule, type StretchWasm } from './vendor/signalsmith-stretch.mjs';
import { finishTone, grains, nearest, normalise, renderLoop as psolaLoop, toneMap, type LoopOptions, type NoteSource, type ToneOptions } from './psola';

/** Formants move this fraction of the pitch shift (in semitones), within ±FORMANT_MAX. */
const FORMANT_FOLLOW = 0.2;
const FORMANT_MAX = 4;
/** Above this the sound is treated as breath rather than harmonics (Signalsmith's default). */
const TONALITY_HZ = 8000;
/** Samples rendered per call: how finely the pitch and the speed can change. */
const BLOCK = 128;
/** Crossfade from the end of the ison loop into its start (seconds). */
const LOOP_FADE = 0.5;

export class Stretcher {
  private sampleRate = 0;
  private inLatency = 0;
  private outLatency = 0;
  private bufLen = 0;
  private ptr = 0;

  private constructor(private readonly wasm: StretchWasm) {}

  static async load(): Promise<Stretcher> {
    const wasm = await StretchModule();
    wasm._main();
    return new Stretcher(wasm);
  }

  private setup(sampleRate: number): void {
    if (sampleRate === this.sampleRate) return;
    const w = this.wasm;
    w._presetDefault(1, sampleRate);
    this.sampleRate = sampleRate;
    this.inLatency = w._inputLatency();
    this.outLatency = w._outputLatency();
    // At least one analysis block of input before the play position, so it can seek anywhere.
    this.bufLen = this.inLatency + this.outLatency;
    this.ptr = w._setBuffers(1, this.bufLen);
  }

  private shape(src: NoteSource, semitones: number): void {
    const w = this.wasm;
    const sr = src.sampleRate;
    w._setTransposeSemitones(semitones, TONALITY_HZ / sr);
    const formant = Math.max(-FORMANT_MAX, Math.min(FORMANT_MAX, FORMANT_FOLLOW * semitones));
    w._setFormantSemitones(formant, true);
    w._setFormantBase(src.hz / sr);
  }

  /**
   * Render `outLen` samples. For each block, `at(u)` gives the source position and the pitch shift
   * (semitones) for output sample `u`; the source is read through `read`.
   */
  private render(
    outLen: number,
    read: (s: number) => number,
    at: (u: number) => { pos: number; rate: number; semitones: number },
    src: NoteSource,
  ): Float32Array {
    const w = this.wasm;
    const { bufLen, ptr, inLatency, outLatency } = this;
    const out = new Float32Array(outLen);
    w._reset();
    // The output of each call belongs to the input a latency ahead: start that much early and drop it.
    for (let u = -outLatency; u < outLen; u += BLOCK) {
      const { pos, rate, semitones } = at(u + outLatency);
      this.shape(src, semitones);
      const end = Math.round(pos) + inLatency;
      // The heap can move if the module grows its memory, so take a fresh view each time.
      const input = new Float32Array(w.HEAP8.buffer, ptr, bufLen);
      for (let i = 0; i < bufLen; i++) input[i] = read(end - bufLen + i);
      w._seek(bufLen, rate);
      w._process(0, BLOCK);
      const block = new Float32Array(w.HEAP8.buffer, ptr + bufLen * 4, BLOCK);
      for (let i = 0; i < BLOCK; i++) {
        const k = u + i;
        if (k >= 0 && k < outLen) out[k] = block[i];
      }
    }
    return out;
  }

  /** Same as psola.renderTone: the note at `hz` for `seconds`, onset and release at their own speed. */
  renderTone(src: NoteSource, opts: ToneOptions): Float32Array {
    this.setup(src.sampleRate);
    const follow = opts.follow ?? 0.5;
    const gs = grains(src);
    const map = toneMap(src, opts.seconds);
    const clamp = (u: number) => Math.max(0, Math.min(map.outLen, u));
    const read = (s: number) => (s >= 0 && s < src.data.length ? src.data[s] : 0);
    const out = this.render(
      map.outLen,
      read,
      (u) => {
        const pos = map.srcAt(clamp(u));
        const rate = (map.srcAt(clamp(u + BLOCK)) - map.srcAt(clamp(u))) / BLOCK || 1;
        // Sing at `hz`, keeping `follow` of the singer's own movement away from their note.
        const g = gs[nearest(gs, pos)];
        const local = g.voiced ? g.hz : src.hz;
        const want = opts.hz * Math.pow(local / src.hz, follow);
        return { pos, rate, semitones: 12 * Math.log2(want / local) };
      },
      src,
    );
    finishTone(out, map, opts.rms ?? 0.2, src.sampleRate);
    return out;
  }

  /**
   * A seamless loop of the held note at `hz`, for the ison. PSOLA first makes the loop at the
   * singer's own pitch (where it is at its best: grains evened out and laid around a circle, so the
   * end runs into the start); this then moves the whole loop to `hz`, reading it round and round,
   * and crossfades the end into the start.
   */
  renderLoop(src: NoteSource, opts: LoopOptions): Float32Array {
    this.setup(src.sampleRate);
    const native = psolaLoop(src, { ...opts, hz: src.hz });
    const n = native.length;
    const fade = Math.min(Math.round(LOOP_FADE * src.sampleRate), n >> 2);
    const semitones = 12 * Math.log2(opts.hz / src.hz);
    const long = this.render(
      n + fade,
      (s) => native[((s % n) + n) % n],
      (u) => ({ pos: u, rate: 1, semitones }),
      src,
    );
    const out = long.slice(0, n);
    for (let i = 0; i < fade; i++) {
      const x = ((i + 0.5) / fade) * (Math.PI / 2);
      out[i] = long[i] * Math.sin(x) + long[n + i] * Math.cos(x);
    }
    normalise(out, opts.rms ?? 0.2);
    return out;
  }
}

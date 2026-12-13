// SPDX-License-Identifier: MPL-2.0
// Ison's engine (vendor/ison/core, by Akashic Trance Machines) in the browser's audio thread, as
// WebAssembly (src/ison/ison.wasm, Ison's own web build). Adapted from Ison's webapp/worklet.js:
// one engine per node, set up from a preset plus overrides, and asleep (silent, no CPU) when not needed.
/* global AudioWorkletProcessor, registerProcessor, sampleRate */

const BLOCK = 128;

/** Untouched below 0.75; above, bends smoothly so a peak never passes 0.95. */
function softLimit(v) {
  const m = Math.abs(v);
  if (m <= 0.75) return v;
  return Math.sign(v) * (0.75 + 0.2 * Math.tanh((m - 0.75) / 0.2));
}

class IsonVoiceProcessor extends AudioWorkletProcessor {
  constructor(opts) {
    super();
    const o = opts.processorOptions;
    const x = new WebAssembly.Instance(new WebAssembly.Module(o.bytes), {}).exports;
    if (x._initialize) x._initialize();
    this.x = x;
    this.e = x.drone_create(sampleRate);
    this.L = x.malloc(BLOCK * 4);
    this.R = x.malloc(BLOCK * 4);

    // the preset, then our changes to it
    const n = o.paramCount, lfos = o.lfoCount;
    const vals = x.malloc(n * 4), mods = x.malloc(lfos * n * 4);
    x.drone_preset_get(o.preset, vals, mods);
    const v = this.f32(vals, n).slice(), m = this.f32(mods, lfos * n).slice();
    for (let i = 0; i < n; i++) {
      x.drone_set_param(this.e, i, v[i]);
      for (let l = 0; l < lfos; l++) x.drone_set_lfo_mod(this.e, l, i, m[l * n + i]);
    }
    x.free(vals);
    x.free(mods);
    this.set(o.params);
    x.drone_set_max_layers(this.e, o.layers);
    x.drone_prepare(this.e);

    this.awake = false;
    // Optional level control: Ison's vowels make some notes much louder than others, which a reference
    // tone shouldn't be. It follows the level above 250 Hz (what laptop and phone speakers play; a low
    // Ni's fundamental is below that) and evens it out towards `level` (RMS).
    this.level = o.level || 0;
    this.env = this.level * this.level;
    this.gain = 1;
    this.envK = 1 - Math.exp(-BLOCK / (sampleRate * 0.08));
    this.hpA = Math.exp((-2 * Math.PI * 250) / sampleRate);
    this.hpY = 0;
    this.hpX = 0;
    // Optional low cut (one-pole high-pass, Hz) before the gain: a low Ni's fundamental carries most of
    // the peaks but little of what speakers play, so trimming it leaves room to be louder without clipping.
    this.cutA = o.lowCut ? Math.exp((-2 * Math.PI * o.lowCut) / sampleRate) : 0;
    this.cut = [0, 0, 0, 0]; // y and x for left and right
    this.port.onmessage = (ev) => {
      const d = ev.data;
      if (d.reset) this.reset();
      if (d.params) this.set(d.params);
      if (d.awake !== undefined) this.awake = d.awake;
    };
  }

  f32(ptr, n) {
    return new Float32Array(this.x.memory.buffer, ptr, n);
  }

  /**
   * Silence everything still sounding (the last note, its ghosts and its reverb tail) and start the
   * singers afresh. Ison's engine re-initialises its audio state, keeping its parameters, when the
   * sample rate changes; it ignores the same rate, so this changes it and changes it back.
   */
  reset() {
    this.x.drone_set_sample_rate(this.e, sampleRate - 1);
    this.x.drone_set_sample_rate(this.e, sampleRate);
    this.env = this.level * this.level;
    this.gain = 1;
    this.hpY = this.hpX = 0;
    this.cut.fill(0);
  }

  set(params) {
    for (const [id, value] of params) this.x.drone_set_param(this.e, id, value);
  }

  process(_inputs, outputs) {
    if (!this.awake) return true; // the outputs are already silence
    const out = outputs[0];
    const l = out[0], r = out[1] || out[0];
    for (let at = 0; at < l.length; at += BLOCK) {
      const k = Math.min(BLOCK, l.length - at);
      this.x.drone_render(this.e, this.L, this.R, k);
      const a = this.f32(this.L, k), b = this.f32(this.R, k);
      if (this.cutA) {
        const c = this.cutA, z = this.cut;
        for (let i = 0; i < k; i++) {
          z[0] = c * (z[0] + a[i] - z[1]);
          z[1] = a[i];
          a[i] = z[0];
          z[2] = c * (z[2] + b[i] - z[3]);
          z[3] = b[i];
          b[i] = z[2];
        }
      }
      let g0 = this.gain, g1 = 1;
      if (this.level > 0) {
        let ms = 0, y = this.hpY, px = this.hpX;
        const hp = this.hpA;
        for (let i = 0; i < k; i++) {
          const m = (a[i] + b[i]) / 2;
          y = hp * (y + m - px);
          px = m;
          ms += y * y;
        }
        this.hpY = y;
        this.hpX = px;
        this.env += (ms / k - this.env) * this.envK;
        g1 = Math.min(8, Math.max(0.5, this.level / Math.sqrt(this.env + 1e-9)));
      }
      const gs = (g1 - g0) / k;
      for (let i = 0; i < k; i++) {
        l[at + i] = softLimit(a[i] * g0);
        r[at + i] = softLimit(b[i] * g0);
        g0 += gs;
      }
      this.gain = g1;
    }
    return true;
  }
}

registerProcessor('ison-voice', IsonVoiceProcessor);

import { readFileSync } from 'node:fs';
import { PitchDetector } from 'pitchy';
import { describe, expect, it } from 'vitest';
import {
  DP,
  DP_COUNT,
  DRONE_SETTINGS,
  MONKS_PRESET,
  NUM_LFOS,
  TONE_SETTINGS,
  pitchOf,
  pitchParams,
  type ParamSet,
} from '../src/ison/voice';
import { centsOffset, frequencyForDegree } from '../src/scale';

/** Ison's engine as the worklet runs it, here in Node: the same wasm, presets and settings. */
interface IsonExports {
  memory: WebAssembly.Memory;
  _initialize?: () => void;
  malloc(n: number): number;
  drone_create(sr: number): number;
  drone_preset_get(i: number, values: number, mods: number): void;
  drone_set_param(e: number, id: number, v: number): void;
  drone_set_lfo_mod(e: number, lfo: number, id: number, a: number): void;
  drone_set_max_layers(e: number, n: number): void;
  drone_prepare(e: number): void;
  drone_render(e: number, l: number, r: number, frames: number): void;
}

const SR = 48000;
const wasm = new WebAssembly.Module(readFileSync(new URL('../src/ison/ison.wasm', import.meta.url)));

function render(settings: ParamSet, hz: number, seconds: number): Float32Array {
  const x = new WebAssembly.Instance(wasm, {}).exports as unknown as IsonExports;
  x._initialize?.();
  const e = x.drone_create(SR);
  const vals = x.malloc(DP_COUNT * 4);
  const mods = x.malloc(NUM_LFOS * DP_COUNT * 4);
  x.drone_preset_get(MONKS_PRESET, vals, mods);
  const v = new Float32Array(x.memory.buffer, vals, DP_COUNT).slice();
  const m = new Float32Array(x.memory.buffer, mods, NUM_LFOS * DP_COUNT).slice();
  for (let i = 0; i < DP_COUNT; i++) {
    x.drone_set_param(e, i, v[i]);
    for (let l = 0; l < NUM_LFOS; l++) x.drone_set_lfo_mod(e, l, i, m[l * DP_COUNT + i]);
  }
  for (const [id, val] of [...settings, ...pitchParams(hz)]) x.drone_set_param(e, id, val);
  x.drone_set_max_layers(e, 6);
  x.drone_prepare(e);
  const L = x.malloc(128 * 4);
  const R = x.malloc(128 * 4);
  const out = new Float32Array(Math.floor(SR * seconds));
  for (let at = 0; at + 128 <= out.length; at += 128) {
    x.drone_render(e, L, R, 128);
    const l = new Float32Array(x.memory.buffer, L, 128);
    const r = new Float32Array(x.memory.buffer, R, 128);
    for (let k = 0; k < 128; k++) out[at + k] = (l[k] + r[k]) / 2;
  }
  return out;
}

/** Median pitch over the held part of a render, after `skip` seconds. */
function heardPitch(audio: Float32Array, skip: number): number {
  const size = 4096;
  const det = PitchDetector.forFloat32Array(size);
  const found: number[] = [];
  for (let at = Math.floor(skip * SR); at + size <= audio.length; at += 2048) {
    const [p, clarity] = det.findPitch(audio.subarray(at, at + size), SR);
    if (clarity > 0.8) found.push(p);
  }
  found.sort((a, b) => a - b);
  return found[Math.floor(found.length / 2)];
}

function rms(audio: Float32Array, skip: number): number {
  let s = 0;
  const from = Math.floor(skip * SR);
  for (let i = from; i < audio.length; i++) s += audio[i] * audio[i];
  return Math.sqrt(s / (audio.length - from));
}

describe('Ison pitch mapping', () => {
  it('asks for the exact frequency, Byzantine steps included', () => {
    for (const ni of [82, 98.5, 130.81, 196, 233]) {
      for (let d = -3; d <= 9; d++) {
        const hz = frequencyForDegree(ni, d);
        const p = pitchParams(hz);
        expect(Math.abs(centsOffset(pitchOf(p), hz))).toBeLessThan(0.01);
        const tune = p.find(([id]) => id === DP.TUNE_REF)![1];
        expect(tune).toBeGreaterThanOrEqual(400);
        expect(tune).toBeLessThanOrEqual(480);
      }
    }
  });
});

describe('Ison engine', () => {
  it.each([
    ['a low Ni', 98],
    ['a high Ga', frequencyForDegree(196, 3)],
    ['a quiet spot in the vowels', 400],
    ['a high Ni an octave and a half up', 466.16],
  ])('sings the reference tone on pitch for %s', (_label, hz) => {
    const audio = render(TONE_SETTINGS, hz, 1.5);
    expect(Math.abs(centsOffset(heardPitch(audio, 0.4), hz))).toBeLessThan(8);
    expect(rms(audio, 0.4)).toBeGreaterThan(0.02); // the worklet's level control evens notes out
  });

  it('holds the drone on Ni', () => {
    const audio = render(DRONE_SETTINGS, 110, 4);
    expect(Math.abs(centsOffset(heardPitch(audio, 2), 110))).toBeLessThan(8);
    expect(rms(audio, 2)).toBeGreaterThan(0.03);
  });
});

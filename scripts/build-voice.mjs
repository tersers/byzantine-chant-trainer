// Cut a recording of the scale, sung one note at a time from Ni up to the upper Ni, into one sample
// per note for the reference voice (src/voice/notes/*.wav), with the pitch marks the trainer needs
// to move each note to any pitch (src/voice/notes.json).
//
//   node --experimental-strip-types scripts/build-voice.mjs <recording> [--out src/voice]
//
// Needs ffmpeg on the PATH (to read .m4a and other formats). Prints each note's pitch and how far
// each step is from the 72-moria diatonic scale, so a mis-sung or mis-cut note shows up.
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { findNotes, findPitchMarks, trackPitch } from '../src/voice/analysis.ts';

const NAMES = ['Ni', 'Pa', 'Vou', 'Ga', 'Di', 'Ke', 'Zo', "Ni'"];
const FILES = ['ni', 'pa', 'vou', 'ga', 'di', 'ke', 'zo', 'ni-high'];
const STEPS_MORIA = [12, 10, 8, 12, 12, 10, 8];
const SR = 32000;
/** Level each note's held part is evened out to (RMS, about −14 dBFS). */
const NOTE_RMS = 0.2;
/** Room kept before the first and after the last pitch mark. */
const MARGIN = 0.02;

const args = process.argv.slice(2);
const input = args.find((a) => !a.startsWith('--'));
const outDir = args.includes('--out') ? args[args.indexOf('--out') + 1] : 'src/voice';
if (!input) {
  console.error('Usage: node --experimental-strip-types scripts/build-voice.mjs <recording> [--out src/voice]');
  process.exit(1);
}

// Mono, 32 kHz, with rumble below 70 Hz taken out.
const ff = spawnSync('ffmpeg', ['-v', 'error', '-i', input, '-af', 'highpass=f=70', '-ac', '1', '-ar', String(SR), '-f', 'f32le', '-'], {
  maxBuffer: 1 << 30,
});
if (ff.status !== 0) {
  console.error(ff.stderr.toString());
  process.exit(1);
}
const bytes = ff.stdout;
const x = new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));

const frames = trackPitch(x, SR);
const notes = findNotes(frames, SR);
if (notes.length !== NAMES.length) {
  console.error(`Expected ${NAMES.length} notes, found ${notes.length}:`, notes.map((n) => `${(n.start / SR).toFixed(2)}s ${n.hz.toFixed(1)} Hz`));
  process.exit(1);
}

const cents = (a, b) => 1200 * Math.log2(a / b);
console.log('note   start    held pitch   step from last (cents)   scale step   off by');
notes.forEach((n, i) => {
  const step = i ? cents(n.hz, notes[i - 1].hz) : 0;
  const want = i ? (STEPS_MORIA[i - 1] * 1200) / 72 : 0;
  console.log(
    `${NAMES[i].padEnd(5)} ${(n.start / SR).toFixed(2).padStart(6)}s  ${n.hz.toFixed(1).padStart(7)} Hz   ${i ? step.toFixed(0).padStart(6) : '     –'}`.padEnd(52) +
      `${i ? want.toFixed(0).padStart(6) : '     –'}       ${i ? (step - want).toFixed(0).padStart(4) : '   –'}`,
  );
});
console.log(`Octave Ni to Ni': ${cents(notes[7].hz, notes[0].hz).toFixed(0)} cents (1200 is exact)`);

function wav16(data, sr) {
  const buf = Buffer.alloc(44 + data.length * 2);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + data.length * 2, 4);
  buf.write('WAVEfmt ', 8);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sr, 24);
  buf.writeUInt32LE(sr * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(data.length * 2, 40);
  data.forEach((v, i) => buf.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(v * 32767))), 44 + i * 2));
  return buf;
}

mkdirSync(join(outDir, 'notes'), { recursive: true });
const meta = notes.map((n, i) => {
  const { marks, voiced } = findPitchMarks(x, SR, frames, n);
  const first = marks[0];
  const last = marks[marks.length - 1];
  const from = Math.max(0, Math.round(first - (marks[1] - first) - MARGIN * SR));
  const to = Math.min(x.length, Math.round(last + (last - marks[marks.length - 2]) + MARGIN * SR));
  const data = x.slice(from, to);
  // Even out the level over the held part.
  let sum = 0;
  for (let s = n.steadyStart - from; s < n.steadyEnd - from; s++) sum += data[s] * data[s];
  const gain = NOTE_RMS / Math.sqrt(sum / (n.steadyEnd - n.steadyStart));
  let peak = 0;
  for (let s = 0; s < data.length; s++) {
    data[s] *= gain;
    peak = Math.max(peak, Math.abs(data[s]));
  }
  if (peak > 0.99) for (let s = 0; s < data.length; s++) data[s] *= 0.99 / peak;
  const fade = Math.round(0.005 * SR);
  for (let s = 0; s < fade; s++) {
    data[s] *= s / fade;
    data[data.length - 1 - s] *= s / fade;
  }
  writeFileSync(join(outDir, 'notes', `${FILES[i]}.wav`), wav16(data, SR));
  const unvoiced = voiced.filter((v) => !v).length;
  console.log(`${FILES[i]}.wav  ${(data.length / SR).toFixed(2)} s, ${marks.length} marks (${unvoiced} unvoiced), gain ${(20 * Math.log10(gain)).toFixed(1)} dB`);
  return {
    name: NAMES[i],
    file: `${FILES[i]}.wav`,
    hz: Math.round(n.hz * 100) / 100,
    steady: [n.steadyStart - from, n.steadyEnd - from],
    marks: marks.map((m) => m - from),
    // Unvoiced marks as index ranges [first, last], which keeps the file small.
    unvoiced: voiced.reduce((runs, v, k) => {
      if (!v) {
        const r = runs[runs.length - 1];
        if (r && r[1] === k - 1) r[1] = k;
        else runs.push([k, k]);
      }
      return runs;
    }, []),
  };
});

const json = { source: 'Sung by Celeste Lingas: the diatonic scale from Ni up to the upper Ni, one sung note name at a time.', sampleRate: SR, notes: meta };
writeFileSync(join(outDir, 'notes.json'), JSON.stringify(json) + '\n');
console.log(`Wrote ${join(outDir, 'notes.json')}`);

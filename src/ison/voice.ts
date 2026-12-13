/**
 * Settings for Ison's engine (vendor/ison, by Akashic Trance Machines, MPL-2.0), which sings the
 * reference tones and the ison drone. The parameter ids follow vendor/ison/core/include/dronedsp.h.
 *
 * Ison is a drone synth built around keys and semitones; this file is how the trainer asks it for an
 * exact frequency (Byzantine steps are not semitones) and how its "Monks in a Cave" choir is set up
 * for a pitch trainer.
 */

// Global parameters (dronedsp.h, enum DP_*).
export const DP = {
  KEY: 0,
  REVERB: 5,
  VOLUME: 6,
  TUNE_REF: 8,
  JUST: 9,
  GLIDE: 10,
  REV_DECAY: 11,
  POWER: 15,
  SHIMMER: 16,
  SEQ_ON: 23,
  SEQ_LEN: 26,
  SEQ_DEG0: 27,
  SEQ_OCT0: 35,
  BREATHE: 43,
  VOICE_BASE: 48,
} as const;

// Per-voice parameters (enum DV_*): id = DP.VOICE_BASE + voice * DV_COUNT + DV.x
export const DV = {
  CHORD: 0,
  OCT: 1,
  SPREAD: 2,
  VOL: 11,
  LOWS: 18,
  FOLLOW: 20,
} as const;
export const DV_COUNT = 21;
export const DP_COUNT = DP.VOICE_BASE + 2 * DV_COUNT;
export const NUM_LFOS = 3;

/** Voice A is Ison's swarm pad; voice B is its choir of singers, the one we use. */
export const VOICE_A = 0;
export const VOICE_B = 1;
export const dv = (voice: number, param: number): number => DP.VOICE_BASE + voice * DV_COUNT + param;

/** Index of "Monks in a Cave" in Ison's presets (drone_presets.c): the choir with vowels and breathing. */
export const MONKS_PRESET = 1;

export type ParamSet = readonly (readonly [id: number, value: number])[];

/** Changes to "Monks in a Cave" that every use here shares. */
const COMMON: ParamSet = [
  // Only the choir: voice A (a low pad an octave down) would blur which note is meant.
  [dv(VOICE_A, DV.VOL), 0],
  // One note per voice, never shifted by octaves across the swarm.
  [dv(VOICE_B, DV.CHORD), 0],
  [dv(VOICE_B, DV.SPREAD), 0],
  [dv(VOICE_B, DV.FOLLOW), 1],
  // Let more of the low end past the vowel filters (a crossover near 360 Hz instead of Ison's 140 Hz), so the
  // fundamental stays strong and a note never sounds like the octave above.
  [dv(VOICE_B, DV.LOWS), 0.9],
  // Shimmer adds an octave-up ring to the reverb, which would muddle pitch hearing.
  [DP.SHIMMER, 0],
  // The sequencer only lends its octave (see pitchParams): one step, on the key itself.
  [DP.SEQ_ON, 1],
  [DP.SEQ_LEN, 1],
  [DP.SEQ_DEG0, 0],
  [DP.JUST, 0],
  [DP.VOLUME, 1],
];

/** The ison drone: the monks as Ison has them, breathing in turn, in a slightly smaller room. */
export const DRONE_SETTINGS: ParamSet = [
  ...COMMON,
  [DP.REVERB, 0.7],
  [DP.REV_DECAY, 0.75],
  [DP.GLIDE, 0.6],
  [DP.POWER, 1],
];

/**
 * "Give me the note": the same choir, held steady (no breaths in a 1.2 s note), drier so its tail
 * doesn't ring into the singer's attempt, and quick to move to a new note.
 */
export const TONE_SETTINGS: ParamSet = [
  ...COMMON,
  [DP.BREATHE, 0],
  [DP.REVERB, 0.4],
  [DP.REV_DECAY, 0.45],
  [DP.GLIDE, 0.05],
  [DP.POWER, 1],
];

/** Ison's lowest and highest playable notes (MIDI) with the octave ranges used here. */
const MIDI_LO = 24;
const MIDI_HI = 83;

/**
 * Parameters that make Ison sing exactly `hz`.
 *
 * Ison plays MIDI note 36 + key + 12 × octave at the tuning reference A4 = TUNE_REF Hz. The nearest
 * semitone goes into the key and octave, and the remaining cents (±50) into TUNE_REF, which then stays
 * well inside its 400–480 Hz range. Voice B's own octave covers −2..2 and the sequencer's step adds
 * −1..1 more.
 */
export function pitchParams(hz: number): ParamSet {
  const midiExact = 69 + 12 * Math.log2(hz / 440);
  const midi = Math.min(MIDI_HI, Math.max(MIDI_LO, Math.round(midiExact)));
  const cents = Math.max(-50, Math.min(50, (midiExact - midi) * 100));
  const fromC2 = midi - 36;
  const key = ((fromC2 % 12) + 12) % 12;
  const shift = Math.floor(fromC2 / 12); // -1..3
  const seqOct = shift > 2 ? shift - 2 : shift < -2 ? shift + 2 : 0;
  return [
    [DP.KEY, key],
    [dv(VOICE_B, DV.OCT), shift - seqOct],
    [DP.SEQ_OCT0, seqOct],
    [DP.TUNE_REF, 440 * 2 ** (cents / 1200)],
  ];
}

/** The frequency Ison sings for parameters from pitchParams (for tests). */
export function pitchOf(params: ParamSet): number {
  const get = (id: number) => params.find(([i]) => i === id)?.[1] ?? 0;
  const midi = 36 + get(DP.KEY) + 12 * (get(dv(VOICE_B, DV.OCT)) + get(DP.SEQ_OCT0));
  return get(DP.TUNE_REF) * 2 ** ((midi - 69) / 12);
}

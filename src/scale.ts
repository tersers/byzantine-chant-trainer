/**
 * Byzantine diatonic scale, measured in moria.
 *
 * The standard taught today comes from the 1881 Patriarchal Music Committee,
 * which divides the octave into 72 moria. The diatonic scale from Ni is:
 *
 *   Ni –12– Pa –10– Vou –8– Ga –12– Di –12– Ke –10– Zo –8– Ni'
 *
 * Chrysanthos of Madytos (1832) used a 68-moria octave with steps 12-9-7-12-12-9-7.
 * Both are kept here; the app uses the 72-moria system.
 */

export interface ScaleSystem {
  id: string;
  name: string;
  /** Moria in one octave. */
  octaveMoria: number;
  /** Seven step sizes in moria, from Ni upwards. */
  steps: readonly number[];
}

export const DIATONIC_72: ScaleSystem = {
  id: 'diatonic-72',
  name: 'Diatonic (Patriarchal Committee, 72 moria)',
  octaveMoria: 72,
  steps: [12, 10, 8, 12, 12, 10, 8],
};

export const DIATONIC_68: ScaleSystem = {
  id: 'diatonic-68',
  name: 'Diatonic (Chrysanthos, 68 moria)',
  octaveMoria: 68,
  steps: [12, 9, 7, 12, 12, 9, 7],
};

/** Moria in one piano semitone (an equal-tempered half step) in a 72-moria octave: 72 / 12. */
export const SEMITONE_MORIA = 6;

/**
 * "Western" version of a 72-moria scale: every step rounded to the nearest piano tone (12 moria)
 * or semitone (6 moria). The diatonic 12-10-8 steps become tone, tone, semitone, so the scale
 * from Ni is a major scale (C D E F G A B C). Only Vou and Zo move: each goes up 2 moria.
 */
export function roundToSemitones(system: ScaleSystem): ScaleSystem {
  const semi = system.octaveMoria / 12;
  return {
    id: `${system.id}-western`,
    name: 'Western (tones and semitones)',
    octaveMoria: system.octaveMoria,
    steps: system.steps.map((s) => Math.max(1, Math.round(s / semi)) * semi),
  };
}

export const WESTERN_DIATONIC: ScaleSystem = roundToSemitones(DIATONIC_72);

export const DEGREE_NAMES = ['Ni', 'Pa', 'Vou', 'Ga', 'Di', 'Ke', 'Zo'] as const;
export const DEGREE_NAMES_GREEK = ['Νη', 'Πα', 'Βου', 'Γα', 'Δι', 'Κε', 'Ζω'] as const;

/** Cents in one morion of the given system. */
export function centsPerMorion(system: ScaleSystem = DIATONIC_72): number {
  return 1200 / system.octaveMoria;
}

/**
 * Moria above Ni for a scale degree. Degree 0 is Ni, 1 is Pa, … 7 is upper Ni.
 * Negative degrees are below Ni: −1 is low Zo, −2 low Ke, −3 low Di.
 */
export function degreeToMoria(degree: number, system: ScaleSystem = DIATONIC_72): number {
  if (!Number.isInteger(degree)) throw new Error(`Degree must be an integer, got ${degree}`);
  const octave = Math.floor(degree / 7);
  const index = degree - octave * 7;
  let moria = octave * system.octaveMoria;
  for (let i = 0; i < index; i++) moria += system.steps[i];
  return moria;
}

export function degreeToCents(degree: number, system: ScaleSystem = DIATONIC_72): number {
  return degreeToMoria(degree, system) * centsPerMorion(system);
}

export function frequencyForDegree(niHz: number, degree: number, system: ScaleSystem = DIATONIC_72): number {
  return niHz * Math.pow(2, degreeToCents(degree, system) / 1200);
}

/**
 * Scale-degree name. Lower-octave notes take a trailing comma (Di, Ke, Zo,) and
 * upper-octave notes a trailing apostrophe (Ni' Pa'), as in chant textbooks.
 */
export function degreeName(degree: number, greek = false): string {
  const octave = Math.floor(degree / 7);
  const index = degree - octave * 7;
  const base = (greek ? DEGREE_NAMES_GREEK : DEGREE_NAMES)[index];
  if (octave > 0) return base + "'".repeat(octave);
  if (octave < 0) return base + ','.repeat(-octave);
  return base;
}

/** Signed distance in cents from target to measured frequency. Positive = sharp (too high). */
export function centsOffset(measuredHz: number, targetHz: number): number {
  return 1200 * Math.log2(measuredHz / targetHz);
}

export function centsToMoria(cents: number, system: ScaleSystem = DIATONIC_72): number {
  return cents / centsPerMorion(system);
}

/** The scale degree closest to a sung frequency, given Ni. */
export function nearestDegree(niHz: number, hz: number, system: ScaleSystem = DIATONIC_72): number {
  const cents = centsOffset(hz, niHz);
  const approx = Math.round((cents / 1200) * 7);
  let best = approx;
  let bestDist = Infinity;
  for (let d = approx - 2; d <= approx + 2; d++) {
    const dist = Math.abs(degreeToCents(d, system) - cents);
    if (dist < bestDist) {
      bestDist = dist;
      best = d;
    }
  }
  return best;
}

const WESTERN = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'B♭', 'B'];

/** Nearest equal-tempered note name (A4 = 440 Hz), for orientation only. */
export function nearestWesternNote(hz: number): { name: string; cents: number } {
  const midi = 69 + 12 * Math.log2(hz / 440);
  const rounded = Math.round(midi);
  const name = WESTERN[((rounded % 12) + 12) % 12] + (Math.floor(rounded / 12) - 1);
  return { name, cents: Math.round((midi - rounded) * 100) };
}

/**
 * Plain-language label for the nearest piano note, e.g. "Near piano G2" and "43 cents below".
 * A cent is a hundredth of a piano semitone. `offset` is empty when the note is spot on.
 */
export function pianoNoteLabel(hz: number): { note: string; offset: string } {
  const { name, cents } = nearestWesternNote(hz);
  if (cents === 0) return { note: `Piano ${name}`, offset: '' };
  const n = Math.abs(cents);
  return { note: `Near piano ${name}`, offset: `${n} ${n === 1 ? 'cent' : 'cents'} ${cents < 0 ? 'below' : 'above'}` };
}

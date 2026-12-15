import { FLAT_ZO_DEFAULT, FLAT_ZO_MAX, FLAT_ZO_MIN } from './attraction';
import type { ExerciseMode } from './exercise';
import { centsPerMorion, DIATONIC_72, WESTERN_DIATONIC, type ScaleSystem } from './scale';

export type RangeId = 'ni-di' | 'ni-ni' | 'low' | 'wide';

/** How the trainer shows pitch: plain words ("A bit high") or the moving gauge. */
export type FeedbackStyle = 'simple' | 'gauge';

/** Who sings the reference notes and the ison: the recorded singer, or Ison's synthesised choir. */
export type VoiceKind = 'recorded' | 'choir';

/**
 * Which tuning the targets, reference notes and ladder use: the Byzantine 72-moria scale, or
 * each step rounded to the nearest piano tone or semitone (a major scale from Ni).
 */
export type TuningId = 'byzantine' | 'western';

export interface Settings {
  /** How far from the target still counts as in tune, either side, in moria. */
  toleranceMoria: number;
  mode: ExerciseMode;
  length: number;
  range: RangeId;
  showNoteNames: boolean;
  drone: boolean;
  feedback: FeedbackStyle;
  voice: VoiceKind;
  tuning: TuningId;
  /** Sing Zo lower when the line comes down from Ni and keeps going down (Ni' Zo Ke). */
  flatZo: boolean;
  /** How far that Zo is lowered, in whole moria (2 to 6). */
  flatZoMoria: number;
}

export const DEFAULT_SETTINGS: Settings = {
  toleranceMoria: 1.5,
  mode: 'random',
  length: 12,
  range: 'ni-ni',
  showNoteNames: true,
  drone: false,
  feedback: 'simple',
  voice: 'recorded',
  tuning: 'byzantine',
  flatZo: false,
  flatZoMoria: FLAT_ZO_DEFAULT,
};

export const RANGES: Record<RangeId, { label: string; min: number; max: number }> = {
  'ni-di': { label: 'Ni to Di (beginner)', min: 0, max: 4 },
  'ni-ni': { label: "Ni to Ni' (one octave)", min: 0, max: 7 },
  low: { label: 'Di, to Ni (low tetrachord)', min: -3, max: 0 },
  wide: { label: "Di, to Ni' (wide)", min: -3, max: 7 },
};

export const MODES: Record<ExerciseMode, string> = {
  random: 'Random melody',
  scale: 'Scale up and down',
};

export const FEEDBACK_STYLES: Record<FeedbackStyle, string> = {
  simple: 'Simple words',
  gauge: 'Gauge',
};

export const VOICES: Record<VoiceKind, string> = {
  recorded: 'Recorded singer',
  choir: 'Synth choir (Ison)',
};

export const TUNINGS: Record<TuningId, { label: string; system: ScaleSystem }> = {
  byzantine: { label: 'Byzantine (72 moria)', system: DIATONIC_72 },
  western: { label: 'Western (tones and semitones)', system: WESTERN_DIATONIC },
};

export function tuningSystem(s: Pick<Settings, 'tuning'>): ScaleSystem {
  return TUNINGS[s.tuning].system;
}

/** Moria to lower Zo by on the way down, or 0 when the setting is off. */
export function flatZoMoria(s: Pick<Settings, 'flatZo' | 'flatZoMoria'>): number {
  return s.flatZo ? s.flatZoMoria : 0;
}

export const LENGTHS = [8, 12, 16] as const;

/** In-tune range choices, either side of the target, in moria (1 morion ≈ 16.7 cents). */
export const TOLERANCES = [
  { moria: 0.5, label: '±½ morion (very strict)' },
  { moria: 1, label: '±1 morion (strict)' },
  { moria: 1.5, label: '±1½ moria (standard)' },
  { moria: 2, label: '±2 moria' },
  { moria: 2.5, label: '±2½ moria (relaxed)' },
  { moria: 3, label: '±3 moria' },
  { moria: 4, label: '±4 moria (very relaxed)' },
];

/** The in-tune range in cents, which is what the pitch maths works in. */
export function toleranceCents(s: Pick<Settings, 'toleranceMoria'>): number {
  return s.toleranceMoria * centsPerMorion();
}

/** Earlier versions stored the range in cents (15, 25 or 40): map that to the nearest moria choice. */
function toleranceFromCents(cents: unknown): number | null {
  if (typeof cents !== 'number' || !Number.isFinite(cents) || cents <= 0) return null;
  const m = cents / centsPerMorion();
  return TOLERANCES.reduce((best, t) => (Math.abs(t.moria - m) < Math.abs(best - m) ? t.moria : best), TOLERANCES[0].moria);
}

export const SETTINGS_KEY = 'bct.settings.v1';
export const NI_KEY = 'bct.ni.v1';
export const NI_MIN_HZ = 65;
export const NI_MAX_HZ = 1100;

function storage(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

/** Read settings, repairing any missing, unknown or out-of-range values. */
export function loadSettings(): Settings {
  let parsed: Partial<Settings> & { toleranceCents?: unknown } = {};
  try {
    const raw = storage()?.getItem(SETTINGS_KEY);
    if (raw) parsed = JSON.parse(raw) ?? {};
  } catch {
    parsed = {};
  }
  const d = DEFAULT_SETTINGS;
  return {
    toleranceMoria: TOLERANCES.some((t) => t.moria === parsed.toleranceMoria)
      ? parsed.toleranceMoria!
      : (toleranceFromCents(parsed.toleranceCents) ?? d.toleranceMoria),
    mode: parsed.mode && parsed.mode in MODES ? parsed.mode : d.mode,
    length: (LENGTHS as readonly number[]).includes(parsed.length as number) ? parsed.length! : d.length,
    range: parsed.range && parsed.range in RANGES ? parsed.range : d.range,
    showNoteNames: typeof parsed.showNoteNames === 'boolean' ? parsed.showNoteNames : d.showNoteNames,
    drone: typeof parsed.drone === 'boolean' ? parsed.drone : d.drone,
    feedback: parsed.feedback && parsed.feedback in FEEDBACK_STYLES ? parsed.feedback : d.feedback,
    voice: parsed.voice && parsed.voice in VOICES ? parsed.voice : d.voice,
    tuning: parsed.tuning && parsed.tuning in TUNINGS ? parsed.tuning : d.tuning,
    flatZo: typeof parsed.flatZo === 'boolean' ? parsed.flatZo : d.flatZo,
    flatZoMoria:
      Number.isInteger(parsed.flatZoMoria) && parsed.flatZoMoria! >= FLAT_ZO_MIN && parsed.flatZoMoria! <= FLAT_ZO_MAX
        ? parsed.flatZoMoria!
        : d.flatZoMoria,
  };
}

export function saveSettings(s: Settings): void {
  try {
    storage()?.setItem(SETTINGS_KEY, JSON.stringify(s));
  } catch {
    /* storage full or blocked: settings simply won't persist */
  }
}

export function loadNi(): number | null {
  try {
    const raw = storage()?.getItem(NI_KEY);
    if (raw === null || raw === undefined) return null;
    const v = Number(raw);
    return Number.isFinite(v) && v >= NI_MIN_HZ && v <= NI_MAX_HZ ? v : null;
  } catch {
    return null;
  }
}

export function saveNi(hz: number): void {
  try {
    storage()?.setItem(NI_KEY, String(hz));
  } catch {
    /* ignore */
  }
}

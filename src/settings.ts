import type { ExerciseMode } from './exercise';

export type RangeId = 'ni-di' | 'ni-ni' | 'low' | 'wide';

export interface Settings {
  toleranceCents: number;
  mode: ExerciseMode;
  length: number;
  range: RangeId;
  showNoteNames: boolean;
  drone: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  toleranceCents: 25,
  mode: 'random',
  length: 12,
  range: 'ni-ni',
  showNoteNames: true,
  drone: false,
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

export const LENGTHS = [8, 12, 16] as const;

export const TOLERANCES = [
  { cents: 15, label: 'Strict (±1 morion)' },
  { cents: 25, label: 'Standard (±1½ moria)' },
  { cents: 40, label: 'Relaxed (±2½ moria)' },
];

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
  let parsed: Partial<Settings> = {};
  try {
    const raw = storage()?.getItem(SETTINGS_KEY);
    if (raw) parsed = JSON.parse(raw) ?? {};
  } catch {
    parsed = {};
  }
  const d = DEFAULT_SETTINGS;
  return {
    toleranceCents: TOLERANCES.some((t) => t.cents === parsed.toleranceCents) ? parsed.toleranceCents! : d.toleranceCents,
    mode: parsed.mode && parsed.mode in MODES ? parsed.mode : d.mode,
    length: (LENGTHS as readonly number[]).includes(parsed.length as number) ? parsed.length! : d.length,
    range: parsed.range && parsed.range in RANGES ? parsed.range : d.range,
    showNoteNames: typeof parsed.showNoteNames === 'boolean' ? parsed.showNoteNames : d.showNoteNames,
    drone: typeof parsed.drone === 'boolean' ? parsed.drone : d.drone,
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

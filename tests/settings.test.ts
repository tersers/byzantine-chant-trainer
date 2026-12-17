import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_SETTINGS,
  NI_KEY,
  SETTINGS_KEY,
  loadNi,
  loadSettings,
  saveNi,
  saveSettings,
  toleranceCents,
  tuningSystem,
  flatZoMoria,
} from '../src/settings';

class MemoryStorage {
  data = new Map<string, string>();
  getItem(k: string) {
    return this.data.has(k) ? this.data.get(k)! : null;
  }
  setItem(k: string, v: string) {
    this.data.set(k, v);
  }
}

let store: MemoryStorage;
beforeEach(() => {
  store = new MemoryStorage();
  vi.stubGlobal('localStorage', store);
});
afterEach(() => vi.unstubAllGlobals());

describe('settings', () => {
  it('returns defaults when nothing is stored', () => {
    expect(loadSettings()).toEqual(DEFAULT_SETTINGS);
  });
  it('round-trips saved settings', () => {
    const s = { ...DEFAULT_SETTINGS, toleranceMoria: 2, feedback: 'gauge' as const, mode: 'scale' as const, range: 'wide' as const, drone: true };
    saveSettings(s);
    expect(loadSettings()).toEqual(s);
  });
  it('repairs invalid values field by field', () => {
    store.setItem(SETTINGS_KEY, JSON.stringify({ toleranceMoria: 7, feedback: 'loud', mode: 'x', length: 9, range: 'nope', showNoteNames: false }));
    expect(loadSettings()).toEqual({ ...DEFAULT_SETTINGS, showNoteNames: false });
  });
  it('turns flat Zo on by default at 4 moria, and repairs a bad amount', () => {
    expect(DEFAULT_SETTINGS.flatZo).toBe(true);
    expect(DEFAULT_SETTINGS.flatZoMoria).toBe(4);
    expect(flatZoMoria(DEFAULT_SETTINGS)).toBe(4);
    store.setItem(SETTINGS_KEY, JSON.stringify({ flatZo: true, flatZoMoria: 9, rev: 2 }));
    expect(loadSettings()).toMatchObject({ flatZo: true, flatZoMoria: 4 });
    saveSettings({ ...DEFAULT_SETTINGS, flatZo: true, flatZoMoria: 6 });
    expect(flatZoMoria(loadSettings())).toBe(6);
  });
  it('keeps flat Zo off once it is switched off', () => {
    saveSettings({ ...DEFAULT_SETTINGS, flatZo: false });
    expect(loadSettings().flatZo).toBe(false);
  });
  it('turns flat Zo on for settings saved while it was off by default', () => {
    store.setItem(SETTINGS_KEY, JSON.stringify({ ...DEFAULT_SETTINGS, flatZo: false, flatZoMoria: 3 }));
    expect(loadSettings()).toMatchObject({ flatZo: true, flatZoMoria: 3 });
  });
  it('defaults to simple word feedback and a ±1½ moria range', () => {
    expect(DEFAULT_SETTINGS.feedback).toBe('simple');
    expect(toleranceCents(DEFAULT_SETTINGS)).toBeCloseTo(25);
  });
  it('carries an old cents tolerance over to the nearest moria choice', () => {
    for (const [cents, moria] of [
      [15, 1],
      [25, 1.5],
      [40, 2.5],
    ]) {
      store.setItem(SETTINGS_KEY, JSON.stringify({ toleranceCents: cents }));
      expect(loadSettings().toleranceMoria).toBe(moria);
    }
  });
  it('survives corrupt JSON', () => {
    store.setItem(SETTINGS_KEY, '{not json');
    expect(loadSettings()).toEqual(DEFAULT_SETTINGS);
  });
  it('survives localStorage that throws', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    });
    expect(loadSettings()).toEqual(DEFAULT_SETTINGS);
    expect(() => saveSettings(DEFAULT_SETTINGS)).not.toThrow();
    expect(loadNi()).toBeNull();
  });
});

describe('tuning setting', () => {
  it('defaults to Byzantine tuning', () => {
    expect(loadSettings().tuning).toBe('byzantine');
    expect(tuningSystem(DEFAULT_SETTINGS).steps).toEqual([12, 10, 8, 12, 12, 10, 8]);
  });
  it('saves and restores Western tuning', () => {
    saveSettings({ ...DEFAULT_SETTINGS, tuning: 'western' });
    expect(loadSettings().tuning).toBe('western');
    expect(tuningSystem(loadSettings()).steps).toEqual([12, 12, 6, 12, 12, 12, 6]);
  });
  it('repairs an unknown tuning', () => {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify({ tuning: 'just' }));
    expect(loadSettings().tuning).toBe('byzantine');
  });
});

describe('stored Ni', () => {
  it('round-trips and validates the range', () => {
    expect(loadNi()).toBeNull();
    saveNi(146.8);
    expect(loadNi()).toBe(146.8);
    store.setItem(NI_KEY, '20');
    expect(loadNi()).toBeNull();
    store.setItem(NI_KEY, 'abc');
    expect(loadNi()).toBeNull();
  });
});

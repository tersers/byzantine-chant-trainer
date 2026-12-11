import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS, NI_KEY, SETTINGS_KEY, loadNi, loadSettings, saveNi, saveSettings } from '../src/settings';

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
    const s = { ...DEFAULT_SETTINGS, toleranceCents: 15, mode: 'scale' as const, range: 'wide' as const, drone: true };
    saveSettings(s);
    expect(loadSettings()).toEqual(s);
  });
  it('repairs invalid values field by field', () => {
    store.setItem(SETTINGS_KEY, JSON.stringify({ toleranceCents: 3, mode: 'x', length: 9, range: 'nope', showNoteNames: false }));
    expect(loadSettings()).toEqual({ ...DEFAULT_SETTINGS, showNoteNames: false });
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

import type { App } from '../app';
import { FEEDBACK_STYLES, LENGTHS, MODES, RANGES, TOLERANCES, TUNINGS, VOICES, type Settings } from '../settings';

export function settingsPanelHtml(s: Settings, open = false): string {
  const opt = (value: string | number, label: string, current: string | number) =>
    `<option value="${value}" ${value === current ? 'selected' : ''}>${label}</option>`;
  return `<details class="settings" ${open ? 'open' : ''}>
    <summary>Practice settings</summary>
    <div class="settings-grid">
      <label>Exercise
        <select name="mode">${Object.entries(MODES).map(([k, l]) => opt(k, l, s.mode)).join('')}</select>
      </label>
      <label>Range
        <select name="range">${Object.entries(RANGES).map(([k, r]) => opt(k, r.label, s.range)).join('')}</select>
      </label>
      <label>Notes per melody
        <select name="length" ${s.mode === 'scale' ? 'disabled' : ''}>${LENGTHS.map((n) => opt(n, String(n), s.length)).join('')}</select>
      </label>
      <label>Tuning
        <select name="tuning">${Object.entries(TUNINGS).map(([k, t]) => opt(k, t.label, s.tuning)).join('')}</select>
      </label>
      <label>Counts as in tune within
        <select name="toleranceMoria">${TOLERANCES.map((t) => opt(t.moria, t.label, s.toleranceMoria)).join('')}</select>
      </label>
      <label>Pitch feedback
        <select name="feedback">${Object.entries(FEEDBACK_STYLES).map(([k, l]) => opt(k, l, s.feedback)).join('')}</select>
      </label>
      <label>Reference voice
        <select name="voice">${Object.entries(VOICES).map(([k, l]) => opt(k, l, s.voice)).join('')}</select>
      </label>
      <label class="check"><input type="checkbox" name="showNoteNames" ${s.showNoteNames ? 'checked' : ''}/> Show note names under the neumes</label>
      <label class="check"><input type="checkbox" name="drone" ${s.drone ? 'checked' : ''}/> Ison drone on Ni (headphones recommended)</label>
    </div>
  </details>`;
}

export function bindSettingsPanel(app: App, root: ParentNode): void {
  root.querySelectorAll<HTMLInputElement | HTMLSelectElement>('.settings [name]').forEach((el) => {
    el.addEventListener('change', () => {
      const name = el.name as keyof Settings;
      let value: unknown = el instanceof HTMLInputElement && el.type === 'checkbox' ? el.checked : el.value;
      if (name === 'toleranceMoria' || name === 'length') value = Number(value);
      app.updateSettings({ [name]: value } as Partial<Settings>);
      if (name === 'mode') {
        const len = root.querySelector<HTMLSelectElement>('.settings [name="length"]');
        if (len) len.disabled = value === 'scale';
      }
    });
  });
}

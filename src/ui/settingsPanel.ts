import type { App } from '../app';
import { FLAT_ZO_MAX, FLAT_ZO_MIN } from '../attraction';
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
      <div class="flat-zo">
        <label class="check"><input type="checkbox" name="flatZo" ${s.flatZo ? 'checked' : ''}/> Flat Zo going down</label>
        <p class="small muted">When the line comes down from Ni' and keeps going down (Ni' Zo Ke), sing Zo a little lower,
          leaning toward Ke. If it stops on Zo or goes back up, Zo stays where it is.</p>
        <label class="slider">
          <span>Lower Zo by <output class="flat-zo-out">${moriaWord(s.flatZoMoria)}</output></span>
          <input type="range" name="flatZoMoria" min="${FLAT_ZO_MIN}" max="${FLAT_ZO_MAX}" step="1" value="${s.flatZoMoria}"
            aria-label="How many moria to lower Zo" ${s.flatZo ? '' : 'disabled'}/>
        </label>
      </div>
    </div>
  </details>`;
}

const moriaWord = (n: number) => `${n} moria`;

export function bindSettingsPanel(app: App, root: ParentNode): void {
  root.querySelectorAll<HTMLInputElement | HTMLSelectElement>('.settings [name]').forEach((el) => {
    el.addEventListener('change', () => {
      const name = el.name as keyof Settings;
      let value: unknown = el instanceof HTMLInputElement && el.type === 'checkbox' ? el.checked : el.value;
      if (name === 'toleranceMoria' || name === 'length' || name === 'flatZoMoria') value = Number(value);
      app.updateSettings({ [name]: value } as Partial<Settings>);
      if (name === 'mode') {
        const len = root.querySelector<HTMLSelectElement>('.settings [name="length"]');
        if (len) len.disabled = value === 'scale';
      }
      if (name === 'flatZo') {
        const slider = root.querySelector<HTMLInputElement>('.settings [name="flatZoMoria"]');
        if (slider) slider.disabled = !value;
      }
    });
  });
  // Show the slider's value as it moves, not only once it is let go.
  const slider = root.querySelector<HTMLInputElement>('.settings [name="flatZoMoria"]');
  const out = root.querySelector<HTMLOutputElement>('.settings .flat-zo-out');
  slider?.addEventListener('input', () => {
    if (out) out.textContent = moriaWord(Number(slider.value));
  });
}

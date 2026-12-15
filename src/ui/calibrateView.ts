import type { App } from '../app';
import { NiCalibrator, niRangeTip } from '../calibrate';
import { frequencyForDegree, pianoNoteLabel } from '../scale';
import { RANGES, tuningSystem } from '../settings';
import { $, esc, fmtHz, IOS_HEADPHONES_TIP, isIOS } from './dom';

/** Equal-tempered notes offered for choosing Ni by ear when the microphone capture struggles. */
const MANUAL_NOTES = ['A2', 'B♭2', 'B2', 'C3', 'C♯3', 'D3', 'E♭3', 'E3', 'F3', 'F♯3', 'G3', 'G♯3', 'A3', 'B♭3', 'B3', 'C4'];
const noteHz = (i: number) => 110 * Math.pow(2, i / 12); // index 0 = A2

export function renderCalibrate(app: App): void {
  const previousNi = app.niHz;
  app.ref?.forgetDrone();
  app.root.innerHTML = `
  <main class="screen calibrate">
    <h1 tabindex="-1">Sing your Ni</h1>
    <p class="lede">Choose a comfortable, low-to-middle note in your voice and hold it steadily on “Ni” (Νη)
    for a couple of seconds. Every other note is measured from this one.</p>
    ${isIOS() ? `<p class="tip">🎧 ${IOS_HEADPHONES_TIP}</p>` : ''}
    <div class="ring-wrap" aria-live="polite">
      <svg class="ring" viewBox="0 0 120 120" aria-hidden="true"><circle class="track" cx="60" cy="60" r="52"/><circle class="fill" cx="60" cy="60" r="52" pathLength="100"/></svg>
      <div class="ring-text"><div class="hz" id="cal-hz">–</div><div class="small" id="cal-note" title="A cent is a hundredth of a piano semitone.">Listening…</div></div>
    </div>
    <p class="status" id="cal-status">Start singing when you are ready.</p>
    <div id="cal-tip"></div>
    <div class="actions" id="cal-actions">
      <button id="back">Back</button>
      ${previousNi ? `<button id="last">Use last Ni (${fmtHz(previousNi)})</button>` : ''}
    </div>
    <details class="manual">
      <summary>Trouble being heard? Pick your Ni by ear instead</summary>
      <div class="manual-row">
        <select id="manual-note" aria-label="Ni note">${MANUAL_NOTES.map((n, i) => `<option value="${i}" ${n === 'C3' ? 'selected' : ''}>${n} (${fmtHz(noteHz(i))})</option>`).join('')}</select>
        <button id="manual-hear">Hear it</button>
        <button id="manual-use">Use this note</button>
      </div>
    </details>
    ${app.simulate ? simCalibrateHtml() : ''}
  </main>`;

  const fill = $<SVGCircleElement>(app.root, '.ring .fill');
  const hzEl = $(app.root, '#cal-hz');
  const noteEl = $(app.root, '#cal-note');
  const statusEl = $(app.root, '#cal-status');
  const tracker = app.tracker!;
  const cal = new NiCalibrator();
  let unsubscribe: (() => void) | null = null;

  const listen = () => {
    cal.reset();
    app.root.querySelector('.ring')!.classList.remove('done');
    fill.style.strokeDashoffset = '100';
    unsubscribe = tracker.onFrame((f) => {
      const s = cal.push(f.t, f.hz);
      if (s.status === 'listening') {
        fill.style.strokeDashoffset = String(100 - s.progress * 100);
        if (s.currentHz) {
          hzEl.textContent = fmtHz(s.currentHz);
          noteEl.textContent = pianoNoteLabel(s.currentHz).note;
          statusEl.textContent = s.steady ? 'Good, keep holding…' : 'Hold the note steady…';
        } else {
          statusEl.textContent = f.silent
            ? 'No sound is reaching the trainer from your microphone. Check that no other app (a call, a recorder) is using it, then tap Back and Start again.'
            : f.rms > 0.015
              ? 'I can hear sound but not a clear note. Sing a steady vowel.'
              : 'Start singing when you are ready.';
        }
      } else {
        unsubscribe?.();
        unsubscribe = null;
        captured(s.niHz);
      }
    });
  };
  app.onLeave(() => {
    unsubscribe?.();
    // The simulated singer "stops singing" when Ni is accepted, like a real one would.
    app.simVoice?.setMuted(true);
  });

  const accept = (hz: number) => {
    app.setNi(hz);
    app.go({ name: 'train' });
  };

  const captured = (hz: number) => {
    const w = pianoNoteLabel(hz);
    app.root.querySelector('.ring')!.classList.add('done');
    fill.style.strokeDashoffset = '0';
    hzEl.textContent = fmtHz(hz);
    noteEl.innerHTML = esc(w.note) + (w.offset ? `<br>${esc(w.offset)}` : '');
    statusEl.innerHTML = `Your Ni is <strong>${fmtHz(hz)}</strong>.`;
    const range = RANGES[app.settings.range];
    const tip = niRangeTip(hz);
    app.root.querySelector('#cal-tip')!.innerHTML = tip
      ? `<p class="tip">${esc(tip)} This exercise runs from ${fmtHz(frequencyForDegree(hz, range.min, tuningSystem(app.settings)))} to ${fmtHz(frequencyForDegree(hz, range.max, tuningSystem(app.settings)))}.</p>`
      : '';
    const actions = $(app.root, '#cal-actions');
    actions.innerHTML = `
      <button id="hear">Hear it</button>
      <button id="again">Try again</button>
      <button class="primary" id="use">Use this Ni</button>`;
    $(actions, '#hear').addEventListener('click', () => app.ref?.playTone(hz));
    $(actions, '#again').addEventListener('click', () => app.go({ name: 'calibrate' }));
    $(actions, '#use').addEventListener('click', () => accept(hz));
  };

  app.root.querySelector('#back')!.addEventListener('click', () => app.go({ name: 'welcome' }));
  app.root.querySelector('#last')?.addEventListener('click', () => accept(previousNi!));
  const manual = $<HTMLSelectElement>(app.root, '#manual-note');
  $(app.root, '#manual-hear').addEventListener('click', () => app.ref?.playTone(noteHz(Number(manual.value)), 1.5));
  $(app.root, '#manual-use').addEventListener('click', () => accept(noteHz(Number(manual.value))));
  if (app.simulate) bindSimCalibrate(app);

  listen();
}

function simCalibrateHtml(): string {
  return `<div class="sim" aria-label="Simulated voice controls">
    <span class="small"><strong>Simulated voice</strong></span>
    <button data-hz="146.83">Sing D3</button>
    <button data-hz="130.81">Sing C3</button>
    <button data-hz="off">Silence</button>
  </div>`;
}

function bindSimCalibrate(app: App) {
  app.root.querySelectorAll<HTMLButtonElement>('.sim [data-hz]').forEach((b) =>
    b.addEventListener('click', () => {
      const v = b.dataset.hz!;
      if (v === 'off') app.simVoice?.setMuted(true);
      else {
        app.simVoice?.setFrequency(Number(v));
        app.simVoice?.setMuted(false);
      }
    }),
  );
}

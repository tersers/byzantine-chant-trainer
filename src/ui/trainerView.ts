import type { App } from '../app';
import { generateExercise, seededRandom } from '../exercise';
import { Smoother } from '../feedback';
import { neumeSvg } from '../neumes';
import { centsOffset, degreeName, nearestWesternNote } from '../scale';
import { flatZoMoria, RANGES, toleranceCents, tuningSystem, type TuningId } from '../settings';
import { Trainer } from '../trainer';
import { $, esc, fmtHz, IOS_HEADPHONES_TIP, isIOS } from './dom';
import { highlightRung, ladderSvg, placeVoice } from './ladder';
import { Meter, meterHtml, toggleLabel } from './meter';
import { NeumeStrip, neumeStripHtml } from './neumeStrip';

export function renderTrainer(app: App): void {
  const ni = app.niHz;
  const tracker = app.tracker;
  if (!ni || !tracker) {
    app.go({ name: 'calibrate' });
    return;
  }
  const s = app.settings;
  const range = RANGES[s.range];
  const tolerance = toleranceCents(s);
  const system = tuningSystem(s);
  const steps = generateExercise({
    mode: s.mode,
    length: s.length,
    minDegree: range.min,
    maxDegree: range.max,
    random: app.seed !== null ? seededRandom(app.seed) : Math.random,
  });
  const trainer = new Trainer(steps, ni, { toleranceCents: tolerance, system, flatZoMoria: flatZoMoria(s) });

  app.root.innerHTML = `
  <main class="screen train fb-${s.feedback}${s.showNoteNames ? '' : ' hide-names'}">
    <h1 class="visually-hidden" tabindex="-1">Singing exercise</h1>
    <div class="topbar">
      <div class="ni-badge"><span class="small">Ni</span> <strong>${fmtHz(ni)}</strong> <span class="small">≈ ${nearestWesternNote(ni).name}</span> ${tuningChip(s.tuning)}</div>
      <div class="small" id="progress" aria-live="polite"></div>
      <div class="top-actions">
        <button id="pause" class="ghost">Pause</button>
        <button id="names" class="ghost" aria-pressed="${s.showNoteNames}">Note names</button>
        <button id="change-ni" class="ghost">Change Ni</button>
        <button id="settings" class="ghost">Settings</button>
        <button id="end" class="ghost">End</button>
      </div>
    </div>

    ${neumeStripHtml(steps, trainer.offsetsMoria)}

    <section class="stage">
      <div class="current-card">
        <div class="current-neume" id="cur-neume"></div>
        <div class="current-name" id="cur-name"></div>
        <div class="current-desc" id="cur-desc"></div>
        <div class="target small" id="cur-target"></div>
        <div class="actions">
          <button id="play">▶ Play note</button>
          <button id="drone" aria-pressed="${s.drone}">Ison drone: ${s.drone ? 'on' : 'off'}</button>
          <button id="back" class="ghost" title="Previous note (←)" aria-keyshortcuts="ArrowLeft" disabled>◀ Back</button>
          <button id="skip" class="ghost" title="Skip note (→)" aria-keyshortcuts="ArrowRight">Skip note</button>
        </div>
        <p class="small muted">${isIOS() ? IOS_HEADPHONES_TIP : 'Use headphones for the drone so the microphone only hears you.'}</p>
      </div>
      ${meterHtml(tolerance, s.feedback)}
      <div class="ladder-wrap">${tuningChip(s.tuning)}${ladderSvg({ min: range.min, max: range.max, target: 0, height: 320, system })}</div>
    </section>

    <div class="verdict silent" id="verdict" aria-live="polite">Sing your Ni</div>
    <div class="hold" aria-hidden="true"><div class="hold-fill" id="hold"></div></div>
    <div class="readout small" id="readout">&nbsp;</div>
    <div class="paused-overlay" id="paused" hidden>
      <div><p>Paused</p><button class="primary" id="resume">Resume</button></div>
    </div>
    ${app.simulate ? simHtml() : ''}
  </main>`;

  const root = app.root;
  const strip = new NeumeStrip(root);
  const meter = new Meter(root, tolerance, s.feedback, system);
  // Ease the ladder's voice dot too, so it glides instead of twitching.
  const dotEase = new Smoother(120);
  const ladder = $<SVGSVGElement>(root, '.ladder');
  let simTarget = trainer.targetHz(0);
  const backBtn = $<HTMLButtonElement>(root, '#back');

  const showStep = (i: number) => {
    const step = steps[i];
    strip.setCurrent(i);
    $(root, '#cur-neume').innerHTML = neumeSvg(step.neume, 'neume huge');
    $(root, '#cur-name').innerHTML = `${step.neume.name} <span class="greek">${step.neume.greekName}</span>`;
    $(root, '#cur-desc').textContent =
      i === 0 ? 'Begin on your Ni.' : `${step.neume.description} ${degreeName(steps[i - 1].degree)} → ${degreeName(step.degree)}`;
    const shift = trainer.offsetMoria(i);
    $(root, '#cur-target').innerHTML = `Target: ${esc(degreeName(step.degree))}${shift ? ' <span class="flat-tag">♭</span>' : ''} (${esc(
      degreeName(step.degree, true),
    )}) · ${fmtHz(trainer.targetHz(i))}${shift ? `<br>Flat Zo: sung ${-shift} moria lower on the way down` : ''}`;
    $(root, '#progress').textContent = `Note ${i + 1} of ${steps.length}`;
    highlightRung(ladder, step.degree, shift);
    simTarget = trainer.targetHz(i);
    backBtn.disabled = i === 0;
  };
  showStep(0);

  // ----- controls
  const ref = app.ref!;
  if (s.drone) ref.startDrone(ni);
  let playbackTimer = 0;
  $(root, '#play').addEventListener('click', () => {
    const ms = ref.playTone(trainer.targetHz(), 1.2, steps[trainer.currentIndex].degree);
    trainer.setPausedForPlayback(true);
    clearTimeout(playbackTimer);
    playbackTimer = window.setTimeout(() => trainer.setPausedForPlayback(false), ms);
  });
  $(root, '#drone').addEventListener('click', (e) => {
    const on = !app.settings.drone;
    app.updateSettings({ drone: on });
    if (on) ref.startDrone(ni);
    else ref.forgetDrone();
    const b = e.currentTarget as HTMLButtonElement;
    b.textContent = `Ison drone: ${on ? 'on' : 'off'}`;
    b.setAttribute('aria-pressed', String(on));
  });
  $(root, '#names').addEventListener('click', (e) => {
    const on = !app.settings.showNoteNames;
    app.updateSettings({ showNoteNames: on });
    root.querySelector('.train')!.classList.toggle('hide-names', !on);
    (e.currentTarget as HTMLButtonElement).setAttribute('aria-pressed', String(on));
  });
  const skip = () => {
    const i = trainer.currentIndex;
    trainer.skip(performance.now());
    strip.mark(i, 'skipped');
    tracker.resetSmoothing();
    if (trainer.finished) finish();
    else showStep(trainer.currentIndex);
  };
  const back = () => {
    if (!trainer.back(performance.now())) return;
    strip.unmark(trainer.currentIndex);
    tracker.resetSmoothing();
    showStep(trainer.currentIndex);
  };
  $(root, '#feedback-toggle').addEventListener('click', (e) => {
    const style = app.settings.feedback === 'simple' ? 'gauge' : 'simple';
    app.updateSettings({ feedback: style });
    meter.style = style;
    const screen = root.querySelector('.train')!;
    screen.classList.toggle('fb-simple', style === 'simple');
    screen.classList.toggle('fb-gauge', style === 'gauge');
    (e.currentTarget as HTMLButtonElement).textContent = toggleLabel(style);
  });
  $(root, '#skip').addEventListener('click', skip);
  backBtn.addEventListener('click', back);
  // ← goes back a note, → skips one. Ignored while typing or with a modifier held.
  const onKey = (e: KeyboardEvent) => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || done) return;
    if ((e.target as HTMLElement | null)?.closest('input, select, textarea, [contenteditable]')) return;
    if (e.key === 'ArrowLeft') back();
    else if (e.key === 'ArrowRight') skip();
    else return;
    e.preventDefault();
  };
  document.addEventListener('keydown', onKey);
  $(root, '#change-ni').addEventListener('click', () => app.go({ name: 'calibrate' }));
  $(root, '#settings').addEventListener('click', () => app.go({ name: 'welcome' }));
  $(root, '#end').addEventListener('click', () => finish());

  const pausedEl = $(root, '#paused');
  const setPaused = (p: boolean) => {
    trainer.setPaused(p, performance.now());
    pausedEl.hidden = !p;
    $(root, '#pause').textContent = p ? 'Resume' : 'Pause';
    ref.muteDrone(p);
    if (p) tracker.suspend();
    else tracker.resume();
  };
  $(root, '#pause').addEventListener('click', () => setPaused(!trainer.paused));
  $(root, '#resume').addEventListener('click', () => setPaused(false));
  const onVisibility = () => {
    if (document.hidden && !trainer.paused && !trainer.finished) setPaused(true);
  };
  document.addEventListener('visibilitychange', onVisibility);

  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    app.go({ name: 'summary', trainer });
  };

  // ----- pitch loop
  trainer.start(performance.now());
  const unsubscribe = tracker.onFrame((f) => {
    const fr = trainer.push(f.t, f.hz);
    meter.update(fr, { t: f.t, niHz: ni, hz: f.hz, targetDegree: steps[fr.index]?.degree ?? 0 });
    placeVoice(ladder, dotEase.push(f.t, f.hz && fr.verdict !== 'paused' ? centsOffset(f.hz, ni) : null));
    if (fr.advanced) {
      strip.mark(fr.index, 'hit');
      tracker.resetSmoothing();
      if (fr.finished) finish();
      else showStep(trainer.currentIndex);
    }
  });

  app.onLeave(() => {
    unsubscribe();
    clearTimeout(playbackTimer);
    document.removeEventListener('visibilitychange', onVisibility);
    document.removeEventListener('keydown', onKey);
    ref.stopDrone();
    tracker.resume();
    app.simVoice?.setMuted(true);
  });

  // ----- simulated voice controls (demo builds only)
  if (app.simulate) {
    root.querySelectorAll<HTMLButtonElement>('.sim [data-cents]').forEach((b) =>
      b.addEventListener('click', () => {
        const v = b.dataset.cents!;
        if (v === 'off') app.simVoice?.setMuted(true);
        else {
          app.simVoice?.setFrequency(simTarget * Math.pow(2, Number(v) / 1200));
          app.simVoice?.setMuted(false);
        }
      }),
    );
    (window as unknown as { __bctTarget: () => number }).__bctTarget = () => simTarget;
  }
}

function simHtml(): string {
  return `<div class="sim" aria-label="Simulated voice controls">
    <span class="small"><strong>Simulated voice</strong></span>
    <button data-cents="0">Sing target</button>
    <button data-cents="50">Sing sharp</button>
    <button data-cents="-50">Sing flat</button>
    <button data-cents="off">Silence</button>
  </div>`;
}

/** A small chip naming the tuning in use: shown above the scale, and in the top bar on phones (where the scale is hidden). */
function tuningChip(tuning: TuningId): string {
  return tuning === 'western'
    ? '<span class="tuning-badge western" title="Steps rounded to piano tones and semitones">Western tuning</span>'
    : '<span class="tuning-badge byzantine" title="Steps in moria, as sung in Byzantine chant">Byzantine tuning</span>';
}

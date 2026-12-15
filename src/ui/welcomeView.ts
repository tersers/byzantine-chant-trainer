import type { App } from '../app';
import { NEUMES, neumeSvg } from '../neumes';
import { fmtHz, IOS_HEADPHONES_TIP, isIOS } from './dom';
import { showError } from './errors';
import { ladderSvg } from './ladder';
import { bindSettingsPanel, settingsPanelHtml } from './settingsPanel';
import { TUNINGS, type TuningId } from '../settings';

export function renderWelcome(app: App): void {
  const ni = app.niHz;
  app.root.innerHTML = `
  <main class="screen welcome">
    <header class="hero">
      <div class="hero-neumes" aria-hidden="true">${NEUMES.map((n) => neumeSvg(n)).join('')}</div>
      <h1 tabindex="-1">Byzantine Chant Trainer</h1>
      <p class="lede">Practise singing the diatonic scale in tune. Set your <strong>Ni</strong>, then follow the
      neumes up and down the scale while the trainer listens and tells you if you are too high or too low.</p>
    </header>

    <section class="cards" aria-label="The neumes in this trainer">
      ${NEUMES.map(
        (n) => `<article class="card">
          ${neumeSvg(n, 'neume big')}
          <h2>${n.name} <span class="greek">${n.greekName}</span></h2>
          <p>${n.description}</p>
        </article>`,
      ).join('')}
    </section>

    <div class="actions">
      <button class="primary" id="start">${ni ? 'Set my Ni again' : 'Start: set my Ni'}</button>
      ${ni ? `<button id="reuse">Use my last Ni (${fmtHz(ni)})</button>` : ''}
    </div>
    <p class="small centre">The trainer listens through your microphone. Audio stays in your browser and is never recorded or uploaded.
    ${app.simulate ? '<br><strong>Simulated voice mode:</strong> no microphone is used.' : ''}</p>
    ${isIOS() ? `<p class="tip">🎧 ${IOS_HEADPHONES_TIP}</p>` : ''}
    <div id="error" role="alert"></div>

    ${aboutHtml(app.settings.tuning)}

    ${settingsPanelHtml(app.settings)}

    <p class="small centre credit">Reference notes and the ison drone are sung by Celeste Lingas,
    recorded one note at a time. The synth choir voice is
    <a href="https://akashic-trance-machines.github.io/Ison/" target="_blank" rel="noopener">Ison</a>,
    a drone choir by Akashic Trance Machines.</p>
  </main>`;
  bindSettingsPanel(app, app.root);
  // Redraw the scale and its explanation when the tuning changes.
  app.root.querySelector('.settings [name="tuning"]')?.addEventListener('change', () => {
    app.root.querySelector('.about')!.outerHTML = aboutHtml(app.settings.tuning);
  });

  const begin = async (next: 'calibrate' | 'train') => {
    app.audioContext(); // unlock audio inside the click
    try {
      await app.ensureInput();
    } catch (e) {
      showError(app.root, e);
      return;
    }
    app.go({ name: next });
  };
  app.root.querySelector('#start')!.addEventListener('click', () => void begin('calibrate'));
  app.root.querySelector('#reuse')?.addEventListener('click', () => void begin('train'));
}

function aboutHtml(tuning: TuningId): string {
  const using =
    tuning === 'western'
      ? `<p><strong>Western tuning is on</strong>, so the trainer uses the rounded scale. Switch <em>Tuning</em>
        back to Byzantine in the settings below to practise the true chant intervals.</p>`
      : `<p>The trainer uses the Byzantine scale. To practise the rounded scale instead, pick Western under
        <em>Tuning</em> in the settings below.</p>`;
  const figure = (id: TuningId, title: string, sub: string) => `<figure class="scale-fig${id === tuning ? ' in-use' : ''}">
      <figcaption><strong>${title}</strong><span class="small">${sub}</span>${
        id === tuning ? '<span class="in-use-tag">In use</span>' : ''
      }</figcaption>
      ${ladderSvg({ min: 0, max: 7, system: TUNINGS[id].system, rounding: id === 'western' })}
    </figure>`;
  return `<section class="about">
      <div>
        <h2>The diatonic scale</h2>
        <p>Byzantine chant doesn’t use the piano’s equal steps. The octave is divided into 72 <em>moria</em>
        (each about 17 cents), and the diatonic scale from Ni uses three sizes of step: a major tone of 12 moria,
        a minor tone of 10 and a small tone of 8.</p>
        <p>In the West, it is common to round each step to the nearest tone or semitone, as on a piano.
        The steps of 12 and 10 moria both become a whole tone, and the steps of 8 become a semitone.
        That gives a major scale (like C D E F G A B C), where <strong>Vou</strong> and <strong>Zo</strong>
        sit 2 moria higher than in Byzantine chant. The dashed marks show where they would be.</p>
        ${using}
        <p class="small">Each neume is relative: it tells you how to move from the note you just sang.
        The <em>martyria</em> at the start of a line shows the starting note, Ni.</p>
      </div>
      <div class="scale-figs">
        ${figure('byzantine', 'Byzantine', 'steps in moria')}
        ${figure('western', 'Western', 'rounded to tones and semitones')}
      </div>
    </section>`;
}

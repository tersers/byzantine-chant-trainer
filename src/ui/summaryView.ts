import type { App, Screen } from '../app';
import { neumeSvg } from '../neumes';
import { centsToMoria, degreeName } from '../scale';
import { esc, signed } from './dom';

export function renderSummary(app: App, screen: Screen): void {
  if (screen.name !== 'summary') return;
  const trainer = screen.trainer;
  const res = trainer.results;
  const hit = res.filter((r) => !r.skipped);
  const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
  const avgAbs = mean(hit.map((r) => r.meanAbsCents).filter(Number.isFinite));
  const avgTime = mean(hit.map((r) => r.timeToLockMs));
  const all = hit.length === trainer.steps.length;
  const perDegree = trainer.perDegree();
  const maxAbs = Math.max(30, ...perDegree.map((d) => Math.abs(d.meanOffsetCents)));

  const tendency = (c: number) => (Math.abs(c) < 8 ? 'on pitch' : c > 0 ? 'sharp' : 'flat');
  const degreeRows = perDegree
    .slice()
    .reverse()
    .map((d) => {
      const w = (Math.abs(d.meanOffsetCents) / maxAbs) * 50;
      return `<div class="deg-row">
        <span class="deg-name">${esc(degreeName(d.degree))} <span class="greek">${esc(degreeName(d.degree, true))}</span></span>
        <span class="bar"><span class="axis"></span><span class="fill ${d.meanOffsetCents >= 0 ? 'sharp' : 'flat'}" style="${d.meanOffsetCents >= 0 ? 'left:50%' : `right:50%`};width:${w}%"></span></span>
        <span class="deg-val">${signed(centsToMoria(d.meanOffsetCents))} moria · ${tendency(d.meanOffsetCents)}</span>
      </div>`;
    })
    .join('');

  const noteItems = trainer.steps
    .map((s, i) => {
      const r = res[i];
      const cls = !r ? 'none' : r.skipped ? 'skipped' : 'hit';
      const detail = !r
        ? 'not reached'
        : r.skipped
          ? 'skipped'
          : `${signed(centsToMoria(r.meanOffsetCents))} moria · ${(r.timeToLockMs / 1000).toFixed(1)} s`;
      return `<li class="${cls}">${neumeSvg(s.neume)}<span class="label">${esc(degreeName(s.degree))}</span><span class="small">${detail}</span></li>`;
    })
    .join('');

  app.root.innerHTML = `
  <main class="screen summary">
    <h1 tabindex="-1">${all ? 'Well sung!' : 'Exercise finished'}</h1>
    <div class="stats">
      <div><div class="big">${hit.length}/${trainer.steps.length}</div><div class="small">notes held in tune</div></div>
      <div><div class="big">${Number.isFinite(avgAbs) ? centsToMoria(avgAbs).toFixed(1) : '–'}</div><div class="small">average moria off</div></div>
      <div><div class="big">${Number.isFinite(avgTime) ? (avgTime / 1000).toFixed(1) + ' s' : '–'}</div><div class="small">average time to find a note</div></div>
    </div>
    ${
      perDegree.length
        ? `<section class="by-degree"><h2>Your tendencies by note</h2>
            <p class="small">Average offset while you sang each note. Bars to the right are sharp, to the left flat.</p>
            ${degreeRows}</section>`
        : ''
    }
    <section><h2>Note by note</h2><ol class="results">${noteItems}</ol></section>
    <div class="actions">
      <button id="home">Settings</button>
      <button id="reni">Change Ni</button>
      <button class="primary" id="again">New exercise</button>
    </div>
  </main>`;
  app.root.querySelector('#home')!.addEventListener('click', () => app.go({ name: 'welcome' }));
  app.root.querySelector('#reni')!.addEventListener('click', () => app.go({ name: 'calibrate' }));
  app.root.querySelector('#again')!.addEventListener('click', () => app.go({ name: 'train' }));
}

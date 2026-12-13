import { degreeName, degreeToCents, degreeToMoria } from '../scale';
import { esc } from './dom';

const PAD = 16;

/**
 * A vertical "ladder" of the diatonic scale with rung spacing proportional to moria,
 * so the uneven 12 / 10 / 8 steps are visible. Includes a dot that can follow the voice.
 */
export function ladderSvg(opts: { min: number; max: number; target?: number; height?: number }): string {
  const { min, max, target } = opts;
  const height = opts.height ?? 360;
  const minM = degreeToMoria(min);
  const maxM = degreeToMoria(max);
  const y = (m: number) => PAD + ((maxM - m) / (maxM - minM)) * (height - 2 * PAD);
  let out = '';
  for (let d = max; d >= min; d--) {
    const m = degreeToMoria(d);
    const yy = y(m);
    const isNi = ((d % 7) + 7) % 7 === 0;
    out += `<g class="rung${d === target ? ' target' : ''}${isNi ? ' ni' : ''}" data-degree="${d}">
      <line x1="60" x2="148" y1="${yy}" y2="${yy}"/>
      <text class="deg" x="52" y="${yy + 5}" text-anchor="end">${esc(degreeName(d))}</text>
      <text class="greek" x="156" y="${yy + 5}">${esc(degreeName(d, true))}</text>
    </g>`;
    if (d > min) {
      const below = y(degreeToMoria(d - 1));
      out += stepMarker(m - degreeToMoria(d - 1), yy, below);
    }
  }
  return `<svg class="ladder" viewBox="0 0 200 ${height}" data-min="${min}" data-max="${max}" role="img"
    aria-label="Diatonic scale from ${esc(degreeName(min))} to ${esc(degreeName(max))}, step sizes in moria">
    ${out}<circle class="voice" cx="104" cy="-20" r="7"/></svg>`;
}

const STEP_X = 104;
const r = (n: number) => Math.round(n * 100) / 100;
/** Half the height of the step number's digits, measured from its visual centre. */
const DIGIT_HALF = 5;
const LINE_MIN = 2;

/**
 * The step size between two rungs, with a short vertical line above and below it reaching
 * toward the rungs it spans. The lines are left out when a gap is too tight for them.
 */
function stepMarker(moria: number, top: number, bottom: number): string {
  const mid = (top + bottom) / 2;
  const room = (bottom - top) / 2 - DIGIT_HALF;
  // Clear space at each end of a line (by the rung and by the digits), tighter in small gaps.
  const gap = Math.min(3, Math.max(1.5, room * 0.25));
  let lines = '';
  if (room - 2 * gap >= LINE_MIN) {
    const near = DIGIT_HALF + gap;
    const line = (y1: number, y2: number) =>
      `<line class="step-line" x1="${STEP_X}" x2="${STEP_X}" y1="${r(y1)}" y2="${r(y2)}"/>`;
    lines = line(top + gap, mid - near) + line(mid + near, bottom - gap);
  }
  return `<g class="step" aria-hidden="true">${lines}<text x="${STEP_X}" y="${r(mid + 4)}" text-anchor="middle">${moria}</text></g>`;
}

/** Move the ladder's voice dot to a pitch given in cents above Ni (null hides it). */
export function placeVoice(svg: SVGSVGElement, centsAboveNi: number | null): void {
  const dot = svg.querySelector<SVGCircleElement>('.voice');
  if (!dot) return;
  if (centsAboveNi === null) {
    dot.classList.remove('on');
    return;
  }
  const min = Number(svg.dataset.min);
  const max = Number(svg.dataset.max);
  const h = svg.viewBox.baseVal.height;
  const minC = degreeToCents(min) - 60;
  const maxC = degreeToCents(max) + 60;
  const c = Math.max(minC, Math.min(maxC, centsAboveNi));
  const top = degreeToCents(max);
  const bottom = degreeToCents(min);
  dot.setAttribute('cy', String(PAD + ((top - c) / (top - bottom)) * (h - 2 * PAD)));
  dot.classList.add('on');
}

export function highlightRung(svg: SVGSVGElement, degree: number): void {
  svg.querySelectorAll<SVGGElement>('.rung').forEach((r) => r.classList.toggle('target', Number(r.dataset.degree) === degree));
}

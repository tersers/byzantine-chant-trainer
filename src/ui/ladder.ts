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
/** Space kept clear between an arrow's tip and its rung. */
const RUNG_GAP = 2;
const ARROW_MAX = 5;
const ARROW_MIN = 2.5;

/**
 * The step size between two rungs, with a small ▲ above it and ▼ below it pointing at the
 * rungs it spans. The arrows shrink to fit tight gaps and are left out when there is no room.
 */
function stepMarker(moria: number, top: number, bottom: number): string {
  const mid = (top + bottom) / 2;
  const room = (bottom - top) / 2 - DIGIT_HALF - RUNG_GAP;
  const gap = Math.min(3, Math.max(1, room * 0.3));
  const base = DIGIT_HALF + gap;
  const h = Math.min(ARROW_MAX, room - gap);
  let arrows = '';
  if (h >= ARROW_MIN) {
    const w = h * 0.8;
    const tri = (baseY: number, tipY: number) =>
      `<path class="step-arrow" d="M${STEP_X - w} ${r(baseY)}L${STEP_X + w} ${r(baseY)}L${STEP_X} ${r(tipY)}Z"/>`;
    arrows = tri(mid - base, mid - base - h) + tri(mid + base, mid + base + h);
  }
  return `<g class="step" aria-hidden="true">${arrows}<text x="${STEP_X}" y="${r(mid + 4)}" text-anchor="middle">${moria}</text></g>`;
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

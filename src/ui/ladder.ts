import { DIATONIC_72, WESTERN_DIATONIC, degreeName, degreeToCents, degreeToMoria, type ScaleSystem } from '../scale';
import { esc } from './dom';

const SYSTEMS: readonly ScaleSystem[] = [DIATONIC_72, WESTERN_DIATONIC];
const systemById = (id: string | undefined) => SYSTEMS.find((x) => x.id === id) ?? DIATONIC_72;

const PAD = 16;

/**
 * A vertical "ladder" of the diatonic scale with rung spacing proportional to moria,
 * so the uneven 12 / 10 / 8 steps are visible. Includes a dot that can follow the voice.
 *
 * In Western tuning the steps are labelled "tone" and "semitone", and a short dashed mark
 * shows where each moved note (Vou and Zo) sits in Byzantine tuning.
 */
export function ladderSvg(opts: {
  min: number;
  max: number;
  target?: number;
  height?: number;
  system?: ScaleSystem;
  /** In Western tuning, label each step with the Byzantine size it was rounded from ("10 → tone"). */
  rounding?: boolean;
}): string {
  const { min, max, target } = opts;
  const system = opts.system ?? DIATONIC_72;
  const western = system.id === WESTERN_DIATONIC.id;
  const height = opts.height ?? 360;
  const moria = (d: number) => degreeToMoria(d, system);
  const minM = moria(min);
  const maxM = moria(max);
  const y = (m: number) => PAD + ((maxM - m) / (maxM - minM)) * (height - 2 * PAD);
  let out = '';
  let moved = false;
  for (let d = max; d >= min; d--) {
    const m = moria(d);
    const yy = y(m);
    const isNi = ((d % 7) + 7) % 7 === 0;
    const byz = degreeToMoria(d, DIATONIC_72);
    // In Western tuning, a faint dashed mark where the note would sit in Byzantine tuning.
    const ghost = western && byz !== m ? byzantineMark(y(byz)) : '';
    if (ghost) moved = true;
    out += `${ghost}<g class="rung${d === target ? ' target' : ''}${isNi ? ' ni' : ''}" data-degree="${d}">
      <line x1="60" x2="148" y1="${yy}" y2="${yy}"/>
      <text class="deg" x="52" y="${yy + 5}" text-anchor="end">${esc(degreeName(d))}<tspan class="flat-sign">♭</tspan></text>
      <text class="greek" x="156" y="${yy + 5}">${esc(degreeName(d, true))}</text>
    </g>`;
    if (d > min) {
      const size = m - moria(d - 1);
      const word = size >= 12 ? 'tone' : 'semitone';
      const from = degreeToMoria(d, DIATONIC_72) - degreeToMoria(d - 1, DIATONIC_72);
      const label = !western ? String(size) : opts.rounding ? `${from} → ${word}` : word;
      out += stepMarker(label, yy, y(moria(d - 1)));
    }
  }
  const label = western
    ? `Diatonic scale from ${degreeName(min)} to ${degreeName(max)} in Western tuning: piano tones and semitones${
        moved ? '. Dashed marks show where Vou and Zo sit in Byzantine tuning' : ''
      }`
    : `Diatonic scale from ${degreeName(min)} to ${degreeName(max)}, step sizes in moria`;
  return `<svg class="ladder${western ? ' western' : ''}" viewBox="0 0 200 ${height}" data-min="${min}" data-max="${max}"
    data-system="${esc(system.id)}" role="img" aria-label="${esc(label)}">
    ${out}<g class="flat-mark" aria-hidden="true" hidden><line x1="60" x2="82" y1="0" y2="0"/><line x1="126" x2="148" y1="0" y2="0"/></g>
    <circle class="voice" cx="104" cy="-20" r="7"/></svg>`;
}

/** Short dashed ends of a rung, left clear in the middle for the step label. */
function byzantineMark(yy: number): string {
  const line = (x1: number, x2: number) =>
    `<line class="byz-mark" x1="${x1}" x2="${x2}" y1="${r(yy)}" y2="${r(yy)}"/>`;
  return line(60, 78) + line(130, 148);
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
function stepMarker(label: string, top: number, bottom: number): string {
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
  return `<g class="step" aria-hidden="true">${lines}<text x="${STEP_X}" y="${r(mid + 4)}" text-anchor="middle">${label}</text></g>`;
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
  const system = systemById(svg.dataset.system);
  const minC = degreeToCents(min, system) - 60;
  const maxC = degreeToCents(max, system) + 60;
  const c = Math.max(minC, Math.min(maxC, centsAboveNi));
  const top = degreeToCents(max, system);
  const bottom = degreeToCents(min, system);
  dot.setAttribute('cy', String(PAD + ((top - c) / (top - bottom)) * (h - 2 * PAD)));
  dot.classList.add('on');
}

/** Height in the ladder's own units for a pitch given in moria above Ni. */
function yForMoria(svg: SVGSVGElement, m: number): number {
  const system = systemById(svg.dataset.system);
  const top = degreeToMoria(Number(svg.dataset.max), system);
  const bottom = degreeToMoria(Number(svg.dataset.min), system);
  return PAD + ((top - m) / (top - bottom)) * (svg.viewBox.baseVal.height - 2 * PAD);
}

/**
 * Mark the note to sing. `offsetMoria` moves the target off its rung (a flattened Zo): the rung
 * then fades to a dashed line, its name gets a ♭, and a red line shows where to sing instead
 * (open in the middle so the step size stays readable).
 */
export function highlightRung(svg: SVGSVGElement, degree: number, offsetMoria = 0): void {
  svg.querySelectorAll<SVGGElement>('.rung').forEach((r) => {
    const on = Number(r.dataset.degree) === degree;
    r.classList.toggle('target', on);
    r.classList.toggle('moved', on && offsetMoria !== 0);
  });
  const mark = svg.querySelector<SVGGElement>('.flat-mark');
  if (!mark) return;
  mark.toggleAttribute('hidden', offsetMoria === 0);
  if (offsetMoria === 0) return;
  const system = systemById(svg.dataset.system);
  const yy = r(yForMoria(svg, degreeToMoria(degree, system) + offsetMoria));
  mark.setAttribute('transform', `translate(0 ${yy})`);
}

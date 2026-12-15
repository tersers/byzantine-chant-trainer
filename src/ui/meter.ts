import { BAND_WORDS, BANDS, Smoother, StableBand, type Band } from '../feedback';
import { centsPerMorion, DIATONIC_72, degreeName, nearestDegree, type ScaleSystem } from '../scale';
import type { FeedbackStyle } from '../settings';
import type { TrainerFrame } from '../trainer';
import { signed } from './dom';

/** Cents shown either side of the target: ±150 ¢ = ±9 moria, wide enough to watch a glide. */
export const METER_RANGE = 150;

/** Easing for the gauge needle, in ms: long enough to stop the jitter, short enough to follow a glide. */
const NEEDLE_TAU_MS = 120;

/**
 * Both pitch displays share the column beside the note card: the simple word ladder and the gauge.
 * The `.fb-simple` / `.fb-gauge` class on the trainer screen picks which one shows, so switching
 * is instant and both stay up to date.
 */
export function meterHtml(toleranceCents: number, style: FeedbackStyle): string {
  const tolPct = (toleranceCents / METER_RANGE) * 50;
  const ticks = [-6, -3, 0, 3, 6]
    .map((m) => `<span style="top:${50 - ((m * centsPerMorion()) / METER_RANGE) * 50}%">${m > 0 ? '+' : ''}${m}</span>`)
    .join('');
  const levels = BANDS.map(
    (b) => `<div class="level ${b}" data-band="${b}">${BAND_WORDS[b].word.replace(' ✓', '')}</div>`,
  ).join('');
  return `<div class="meter-wrap">
    <div class="words-meter" aria-hidden="true">${levels}</div>
    <div class="meter" style="--tol:${tolPct}%" aria-hidden="true">
      <div class="meter-end up">Too high</div>
      <div class="zone"></div>
      <div class="ticks">${ticks}</div>
      <div class="needle"><span class="overflow"></span></div>
      <div class="meter-end down">Too low</div>
    </div>
    <div class="small centre gauge-only">moria from target</div>
    <button type="button" class="ghost feedback-toggle" id="feedback-toggle">${toggleLabel(style)}</button>
  </div>`;
}

export function toggleLabel(style: FeedbackStyle): string {
  return style === 'simple' ? 'Show gauge' : 'Show words';
}

export class Meter {
  private needle: HTMLElement;
  private overflow: HTMLElement;
  private verdict: HTMLElement;
  private readout: HTMLElement;
  private hold: HTMLElement;
  private levels: HTMLElement[];
  private band: StableBand;
  private needleEase = new Smoother(NEEDLE_TAU_MS);
  private lastIndex = -1;
  private lit: Band | null = null;

  constructor(
    root: HTMLElement,
    tolerance: number,
    public style: FeedbackStyle,
    private readonly system: ScaleSystem = DIATONIC_72,
  ) {
    this.needle = root.querySelector('.needle')!;
    this.overflow = root.querySelector('.needle .overflow')!;
    this.verdict = root.querySelector('#verdict')!;
    this.readout = root.querySelector('#readout')!;
    this.hold = root.querySelector('#hold')!;
    this.levels = [...root.querySelectorAll<HTMLElement>('.words-meter .level')];
    this.band = new StableBand(tolerance);
  }

  update(fr: TrainerFrame, ctx: { t: number; niHz: number; hz: number | null; targetDegree: number }): void {
    this.hold.style.width = `${fr.holdProgress * 100}%`;
    if (fr.index !== this.lastIndex) {
      // New target: start fresh rather than easing in from the last note's offset.
      this.lastIndex = fr.index;
      this.band.reset();
      this.needleEase.reset();
    }
    if (fr.verdict === 'paused') {
      this.band.reset();
      this.needleEase.reset();
      this.needle.classList.remove('on');
      this.light(null);
      this.setVerdict('paused', 'Paused');
      this.readout.innerHTML = '&nbsp;';
      return;
    }

    const band = this.band.push(ctx.t, fr.cents);
    const eased = this.needleEase.push(ctx.t, fr.cents);
    this.light(band);

    if (eased === null) {
      this.needle.classList.remove('on');
    } else {
      const clamped = Math.max(-METER_RANGE, Math.min(METER_RANGE, eased));
      this.needle.style.top = `${50 - (clamped / METER_RANGE) * 50}%`;
      this.needle.classList.add('on');
      this.needle.dataset.verdict = band === 'in-tune' ? 'in-tune' : eased > 0 ? 'high' : 'low';
      this.overflow.textContent = eased > METER_RANGE ? '▲' : eased < -METER_RANGE ? '▼' : '';
    }

    if (band === null) {
      this.setVerdict('silent', fr.index === 0 ? 'Sing your Ni' : 'Listening…');
      this.readout.innerHTML = '&nbsp;';
      return;
    }
    const { word, hint } = BAND_WORDS[band];
    const kind = band === 'in-tune' ? 'in-tune' : band.endsWith('high') ? 'high' : 'low';
    this.setVerdict(kind, hint ? `${word} — ${hint}` : word);

    // The numbers only make sense next to the gauge; the "near Pa" hint helps in both modes.
    const c = this.band.smoothed ?? eased ?? 0;
    const parts: string[] = [];
    if (this.style === 'gauge' && eased !== null) parts.push(`${signed(eased / centsPerMorion())} moria (${signed(eased, 0)}¢)`);
    if (ctx.hz && (band === 'too-high' || band === 'too-low') && Math.abs(c) > 60) {
      const near = nearestDegree(ctx.niHz, ctx.hz, this.system);
      if (near !== ctx.targetDegree) parts.push(`you are near ${degreeName(near)}`);
    }
    const text = parts.join(' · ');
    if (text) this.readout.textContent = text;
    else this.readout.innerHTML = '&nbsp;';
  }

  private light(band: Band | null) {
    if (band === this.lit) return;
    this.lit = band;
    for (const el of this.levels) el.classList.toggle('lit', el.dataset.band === band);
  }

  private setVerdict(kind: string, text: string) {
    const cls = `verdict ${kind}`;
    if (this.verdict.className !== cls) this.verdict.className = cls;
    if (this.verdict.textContent !== text) this.verdict.textContent = text;
  }
}

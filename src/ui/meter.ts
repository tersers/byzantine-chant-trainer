import { centsPerMorion, degreeName, nearestDegree } from '../scale';
import type { TrainerFrame } from '../trainer';
import { signed } from './dom';

/** Cents shown either side of the target: ±150 ¢ = ±9 moria, wide enough to watch a glide. */
export const METER_RANGE = 150;

export function meterHtml(toleranceCents: number): string {
  const tolPct = (toleranceCents / METER_RANGE) * 50;
  const ticks = [-6, -3, 0, 3, 6]
    .map((m) => `<span style="top:${50 - ((m * centsPerMorion()) / METER_RANGE) * 50}%">${m > 0 ? '+' : ''}${m}</span>`)
    .join('');
  return `<div class="meter-wrap">
    <div class="meter" style="--tol:${tolPct}%" aria-hidden="true">
      <div class="meter-end up">Too high</div>
      <div class="zone"></div>
      <div class="ticks">${ticks}</div>
      <div class="needle"><span class="overflow"></span></div>
      <div class="meter-end down">Too low</div>
    </div>
    <div class="small centre">moria from target</div>
  </div>`;
}

export class Meter {
  private needle: HTMLElement;
  private overflow: HTMLElement;
  private verdict: HTMLElement;
  private readout: HTMLElement;
  private hold: HTMLElement;

  constructor(root: HTMLElement) {
    this.needle = root.querySelector('.needle')!;
    this.overflow = root.querySelector('.needle .overflow')!;
    this.verdict = root.querySelector('#verdict')!;
    this.readout = root.querySelector('#readout')!;
    this.hold = root.querySelector('#hold')!;
  }

  update(fr: TrainerFrame, ctx: { niHz: number; hz: number | null; targetDegree: number; tolerance: number }): void {
    this.hold.style.width = `${fr.holdProgress * 100}%`;
    if (fr.verdict === 'paused') {
      this.needle.classList.remove('on');
      this.setVerdict('paused', 'Paused');
      this.readout.innerHTML = '&nbsp;';
      return;
    }
    if (fr.cents === null) {
      this.needle.classList.remove('on');
      this.setVerdict('silent', fr.index === 0 ? 'Sing your Ni' : 'Listening…');
      this.readout.innerHTML = '&nbsp;';
      return;
    }
    const clamped = Math.max(-METER_RANGE, Math.min(METER_RANGE, fr.cents));
    this.needle.style.top = `${50 - (clamped / METER_RANGE) * 50}%`;
    this.needle.classList.add('on');
    this.needle.dataset.verdict = fr.verdict;
    this.overflow.textContent = fr.cents > METER_RANGE ? '▲' : fr.cents < -METER_RANGE ? '▼' : '';
    this.setVerdict(
      fr.verdict,
      fr.verdict === 'in-tune' ? 'In tune ✓' : fr.verdict === 'high' ? 'Too high — sing lower ↓' : 'Too low — sing higher ↑',
    );
    let text = `${signed(fr.moria!)} moria (${signed(fr.cents, 0)}¢)`;
    if (ctx.hz && Math.abs(fr.cents) > Math.max(60, ctx.tolerance * 2)) {
      const near = nearestDegree(ctx.niHz, ctx.hz);
      if (near !== ctx.targetDegree) text += ` · you are near ${degreeName(near)}`;
    }
    this.readout.textContent = text;
  }

  private setVerdict(kind: string, text: string) {
    this.verdict.className = `verdict ${kind}`;
    if (this.verdict.textContent !== text) this.verdict.textContent = text;
  }
}

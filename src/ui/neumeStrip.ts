import type { ExerciseStep } from '../exercise';
import { neumeSvg, niMartyriaSvg } from '../neumes';
import { degreeName } from '../scale';
import { esc } from './dom';

/** The exercise as a line of notation: the Ni martyria (not sung), then one neume per note. */
/** `offsetsMoria` marks notes sung off their scale pitch (a flattened Zo) with a ♭. */
export function neumeStripHtml(steps: readonly ExerciseStep[], offsetsMoria: readonly number[] = []): string {
  return `<ol class="strip" aria-label="Exercise notation">
    <li class="martyria-cell" aria-label="Starting note: Ni">${niMartyriaSvg()}<span class="label">start</span></li>
    ${steps
      .map(
        (s, i) => `<li class="step${i === 0 ? ' current' : ''}" data-i="${i}">
          ${neumeSvg(s.neume)}
          <span class="label">${esc(degreeName(s.degree))}${offsetsMoria[i] ? '<span class="flat-tag">♭</span>' : ''}</span>
          <span class="mark" aria-hidden="true"></span>
        </li>`,
      )
      .join('')}
  </ol>`;
}

export class NeumeStrip {
  private items: HTMLLIElement[];
  constructor(private root: HTMLElement) {
    this.items = [...root.querySelectorAll<HTMLLIElement>('.step')];
  }

  setCurrent(i: number): void {
    this.items.forEach((el, j) => {
      el.classList.toggle('current', j === i);
      if (j === i) el.setAttribute('aria-current', 'step');
      else el.removeAttribute('aria-current');
    });
    const el = this.items[i];
    if (el) {
      const strip = this.root.querySelector<HTMLElement>('.strip');
      // Keep the current neume about a third of the way in, so the notes just sung stay in view.
      if (strip) strip.scrollTo({ left: Math.max(0, el.offsetLeft - strip.clientWidth / 3), behavior: 'smooth' });
    }
  }

  mark(i: number, state: 'hit' | 'skipped'): void {
    const el = this.items[i];
    if (!el) return;
    el.classList.add(state);
    el.querySelector('.mark')!.textContent = state === 'hit' ? '✓' : '–';
    el.setAttribute('aria-label', `${el.querySelector('svg')?.getAttribute('aria-label')}: ${state === 'hit' ? 'sung in tune' : 'skipped'}`);
  }

  /** Clear a note's mark when the singer goes back to it. */
  unmark(i: number): void {
    const el = this.items[i];
    if (!el) return;
    el.classList.remove('hit', 'skipped');
    el.querySelector('.mark')!.textContent = '';
    el.removeAttribute('aria-label');
  }
}

/**
 * Quantity neumes (pitch-change signs) of the New Method of Byzantine notation.
 *
 * Every quantity neume is relative: it says how far to move from the previous note.
 * Future single-note neumes fit directly as registry entries (Petasti +1, Kentimata +1,
 * Elaphron −2, Ypsili +4, Chamili −4). Multi-note neumes such as Hyporroe (two descending
 * steps, [−1, −1], not a single −2 leap) and stacked compounds (e.g. Oligon + Kentima) will
 * need `interval` to become `steps: number[]` and composite glyphs when they are added.
 *
 * Glyphs are drawn in a 100 × 60 viewBox, baseline around y = 40, authored for this project.
 */

export interface Neume {
  id: string;
  name: string;
  greekName: string;
  /** Diatonic steps from the previous note: 0 = same, +1 = one step up, −1 = one step down. */
  interval: number;
  description: string;
  /** SVG path data in a 100 × 60 viewBox. */
  path: string;
}

export const ISON: Neume = {
  id: 'ison',
  name: 'Ison',
  greekName: 'Ίσον',
  interval: 0,
  description: 'Repeat the same note.',
  // A flat stroke whose left end curls up into a hook, with a rounded right end.
  path:
    'M12 16 C9 16 8 19 9 22 C11 33 18 41 32 41 L84 41 C89 41 91 38 91 35 C91 32 89 30 84 30 ' +
    'L33 30 C26 30 22 27 20 22 C18 17 16 16 12 16 Z',
};

export const OLIGON: Neume = {
  id: 'oligon',
  name: 'Olígon',
  greekName: 'Ολίγον',
  interval: 1,
  description: 'Move up one step.',
  // A slightly rising bar, thin on the left and thickening to a blunt right end.
  path: 'M12 40 C30 37 55 32 80 25 C86 23 91 25 91 30 C91 35 87 38 82 39 C58 42 34 43 13 43 C10 43 10 40 12 40 Z',
};

export const APOSTROPHOS: Neume = {
  id: 'apostrophos',
  name: 'Apóstrophos',
  greekName: 'Απόστροφος',
  interval: -1,
  description: 'Move down one step.',
  // A comma-like crescent: a round head at the top curving down and to the left into a tail.
  path:
    'M56 14 C64 14 69 20 68 28 C67 38 58 47 45 52 C43 53 42 51 44 50 C52 45 56 39 56 34 ' +
    'C50 35 45 31 45 25 C45 18 50 14 56 14 Z',
};

export const NEUMES: readonly Neume[] = [ISON, OLIGON, APOSTROPHOS];

export function neumeById(id: string): Neume {
  const n = NEUMES.find((x) => x.id === id);
  if (!n) throw new Error(`Unknown neume: ${id}`);
  return n;
}

export function neumeSvg(neume: Neume, className = 'neume'): string {
  return `<svg class="${className}" viewBox="0 0 100 60" role="img" aria-label="${neume.name}"><path d="${neume.path}"/></svg>`;
}

/**
 * The Ni martyria (μαρτυρία, "witness"): written at the start of a line to state the
 * starting note. It is not sung. Drawn as the letter Ν over the diatonic Ni sign.
 */
export function niMartyriaSvg(className = 'martyria'): string {
  return `<svg class="${className}" viewBox="0 0 60 80" role="img" aria-label="Martyria: Ni">
    <text x="30" y="36" text-anchor="middle" font-family="Georgia, 'Times New Roman', serif" font-size="34" font-style="italic">Νη</text>
    <path d="M18 52 C24 46 36 46 40 52 C43 57 38 63 31 62 C26 61 25 56 29 55 C32 54 34 57 32 58 M40 52 C44 56 46 62 44 70"
      fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round"/>
  </svg>`;
}

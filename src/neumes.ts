/**
 * Quantity neumes (pitch-change signs) of the New Method of Byzantine notation.
 *
 * Every quantity neume is relative: it says how far to move from the previous note.
 * Future single-note neumes fit directly as registry entries (Petasti +1, Kentimata +1,
 * Elaphron −2, Ypsili +4, Chamili −4). Multi-note neumes such as Hyporroe (two descending
 * steps, [−1, −1], not a single −2 leap) and stacked compounds (e.g. Oligon + Kentima) will
 * need `interval` to become `steps: number[]` and composite glyphs when they are added.
 *
 * Glyphs come from the Neanes font (src/fonts/Neanes.woff2), which follows the SBMuFL layout:
 * each sign sits at a fixed Private Use Area codepoint, listed in Neanes's
 * `sbmufl/glyphnames.json` (e.g. ison = U+E000). Stacked signs, such as the martyria's note and
 * root sign, are placed by the font's own mark positioning when typed one after the other.
 */

export interface Neume {
  id: string;
  name: string;
  greekName: string;
  /** Diatonic steps from the previous note: 0 = same, +1 = one step up, −1 = one step down. */
  interval: number;
  description: string;
  /** SBMuFL glyph name, as in Neanes's glyphnames.json. */
  glyphName: string;
  /** The glyph's character (SBMuFL codepoint) in the Neanes font. */
  glyph: string;
}

/** Font family name registered by the @font-face rule in style.css. */
export const NEUME_FONT = 'Neanes';

export const ISON: Neume = {
  id: 'ison',
  name: 'Ison',
  greekName: 'Ίσον',
  interval: 0,
  description: 'Repeat the same note.',
  glyphName: 'ison',
  glyph: '',
};

export const OLIGON: Neume = {
  id: 'oligon',
  name: 'Olígon',
  greekName: 'Ολίγον',
  interval: 1,
  description: 'Move up one step.',
  glyphName: 'oligon',
  glyph: '',
};

export const APOSTROPHOS: Neume = {
  id: 'apostrophos',
  name: 'Apóstrophos',
  greekName: 'Απόστροφος',
  interval: -1,
  description: 'Move down one step.',
  glyphName: 'apostrofos',
  glyph: '',
};

export const NEUMES: readonly Neume[] = [ISON, OLIGON, APOSTROPHOS];

/** Martyria signs (SBMuFL names): the note letter Ni, and the diatonic root sign used on Ni. */
export const MARTYRIA_NOTE_NI = ''; // martyriaNoteNi
export const MARTYRIA_ROOT_DELTA = ''; // martyriaDeltaBelow

export function neumeById(id: string): Neume {
  const n = NEUMES.find((x) => x.id === id);
  if (!n) throw new Error(`Unknown neume: ${id}`);
  return n;
}

/**
 * A neume as an inline SVG holding one character of the Neanes font. The SVG keeps a fixed
 * 100 × 60 frame (in tenths: 1000 × 600) so that CSS can size it like an image, and all neumes
 * share one baseline, as they do on a line of notation.
 */
export function neumeSvg(neume: Neume, className = 'neume'): string {
  return `<svg class="${className}" viewBox="0 0 1000 600" role="img" aria-label="${neume.name}"><text x="500" y="536" font-size="620" text-anchor="middle" font-family="${NEUME_FONT}">${neume.glyph}</text></svg>`;
}

/**
 * The Ni martyria (μαρτυρία, "witness"): written at the start of a line to state the
 * starting note. It is not sung. In the diatonic scale it is the note letter Ni over the
 * delta-shaped root sign; the font stacks the two.
 */
export function niMartyriaSvg(className = 'martyria'): string {
  return `<svg class="${className}" viewBox="0 0 600 800" role="img" aria-label="Martyria: Ni"><text x="-64" y="337" font-size="750" font-family="${NEUME_FONT}">${MARTYRIA_NOTE_NI}${MARTYRIA_ROOT_DELTA}</text></svg>`;
}

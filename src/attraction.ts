/**
 * Melodic attraction of Zo on the way down.
 *
 * Many teachers have Zo sung lower when the line comes down from Ni and keeps going down
 * (Ni' Zo Ke): Zo leans toward Ke instead of sitting under Ni. If the line stops on Zo or
 * turns back up to Ni, Zo keeps its normal pitch.
 */

/** Scale degree of Zo within an octave (Ni = 0). */
const ZO = 6;

/** Lowering choices for the setting, in moria. */
export const FLAT_ZO_MIN = 2;
export const FLAT_ZO_MAX = 6;
export const FLAT_ZO_DEFAULT = 4;

const isZo = (degree: number) => ((degree % 7) + 7) % 7 === ZO;

/**
 * For each note of a melody, how many moria to lower it (0 for most notes). A Zo is lowered
 * when the note before it is the Ni just above and the note after it is lower. Repeated Zos
 * (an Ison on Zo) count as one held note, so they are lowered together or not at all.
 */
export function flatZoOffsets(degrees: readonly number[], moria: number): number[] {
  const out = degrees.map(() => 0);
  if (!(moria > 0)) return out;
  let i = 0;
  while (i < degrees.length) {
    const d = degrees[i];
    let end = i;
    while (end + 1 < degrees.length && degrees[end + 1] === d) end++;
    if (isZo(d) && i > 0 && degrees[i - 1] === d + 1 && end + 1 < degrees.length && degrees[end + 1] < d) {
      for (let j = i; j <= end; j++) out[j] = -moria;
    }
    i = end + 1;
  }
  return out;
}

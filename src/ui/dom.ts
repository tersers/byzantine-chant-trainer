export const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export const fmtHz = (hz: number): string => `${hz.toFixed(1)} Hz`;

export function signed(n: number, digits = 1): string {
  const v = n.toFixed(digits);
  return n > 0 && Number(v) !== 0 ? `+${v}` : Number(v) === 0 ? (0).toFixed(digits) : v;
}

export function $<T extends Element = HTMLElement>(root: ParentNode, sel: string): T {
  const el = root.querySelector<T>(sel);
  if (!el) throw new Error(`Missing element ${sel}`);
  return el;
}

/** iPhone, iPod, or an iPad (which reports itself as a Mac, but with a touch screen). */
export const isIOS = (): boolean =>
  /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.userAgent.includes('Macintosh') && navigator.maxTouchPoints > 1);

/**
 * While the microphone is open, iOS plays page audio quietly through the earpiece (echo
 * cancellation is off for pitch accuracy), so reference notes need headphones there.
 */
export const IOS_HEADPHONES_TIP =
  'On iPhone and iPad, use headphones or AirPods. While the microphone is on, iOS plays the reference notes quietly through the earpiece.';

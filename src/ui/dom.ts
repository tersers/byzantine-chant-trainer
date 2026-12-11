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

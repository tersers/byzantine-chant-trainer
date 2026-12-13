import { describe, expect, it } from 'vitest';
import { APOSTROPHOS, ISON, NEUMES, OLIGON, neumeById, neumeSvg, niMartyriaSvg } from '../src/neumes';

describe('neumes', () => {
  it('have the right relative intervals', () => {
    expect(ISON.interval).toBe(0);
    expect(OLIGON.interval).toBe(1);
    expect(APOSTROPHOS.interval).toBe(-1);
  });
  it('have unique ids and Greek names', () => {
    expect(new Set(NEUMES.map((n) => n.id)).size).toBe(NEUMES.length);
    expect(NEUMES.map((n) => n.greekName)).toEqual(['Ίσον', 'Ολίγον', 'Απόστροφος']);
  });
  it('look up by id', () => {
    expect(neumeById('oligon')).toBe(OLIGON);
    expect(() => neumeById('petasti')).toThrow();
  });
  it('use the SBMuFL codepoints of the Neanes font', () => {
    expect(ISON.glyph).toBe(String.fromCodePoint(0xe000));
    expect(OLIGON.glyph).toBe(String.fromCodePoint(0xe001));
    expect(APOSTROPHOS.glyph).toBe(String.fromCodePoint(0xe021));
  });
  it('render accessible SVG', () => {
    const svg = neumeSvg(APOSTROPHOS);
    expect(svg).toMatch(/^<svg[^>]+role="img"[^>]+aria-label="Apóstrophos"/);
    expect(svg).toContain('font-family="Neanes"');
    expect(svg).toContain('\uE021');
    expect(niMartyriaSvg()).toContain('aria-label="Martyria: Ni"');
    expect(niMartyriaSvg()).toContain('\uE138\uE151');
  });
});

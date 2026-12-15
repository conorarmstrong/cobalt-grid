import { afterEach, describe, expect, it } from 'vitest';
import { defineCobaltGridElement, type CobaltGridElement } from '../index';
import {
  applyTheme,
  builtInThemes,
  builtInThemesToDtcg,
  createTheme,
  ICON_SET_NAMES,
  iconSetVars,
  themeFromTokens,
  themeToDtcg,
  themesToTokensStudio,
  BUILT_IN_THEME_NAMES,
} from '../theme';
import { HEADER_CSS } from '@cobalt-grid/dom/header-css';

defineCobaltGridElement();

type Row = Record<string, unknown>;

function mount(): CobaltGridElement<Row> {
  const el = document.createElement('cobalt-grid') as CobaltGridElement<Row>;
  document.body.appendChild(el);
  el.columns = [{ key: 'name', title: 'Name', width: 120 }];
  el.rows = [{ id: 1, name: 'Anvil' }];
  return el;
}

afterEach(() => document.body.replaceChildren());

describe('createTheme for the element', () => {
  it('builds a theme with no framework: tokens, class, css and the icon set name', () => {
    const theme = createTheme({ name: 'Brand', base: 'alpine', accent: '#e11d48', density: 'compact', icons: 'bold' });
    expect(theme.className).toBe('cg-custom-brand');
    expect(theme.tokens['--cg-accent']).toBe('#e11d48');
    expect(theme.rowHeight).toBe(28);
    expect(theme.iconSet).toBe('bold');
    // The icons are code of a framework, so the element's theme keeps the name only
    expect(theme.icons).toBeUndefined();
    expect(theme.css()).toContain('--cg-accent: #e11d48;');
    expect(Object.keys(builtInThemes())).toEqual([...BUILT_IN_THEME_NAMES]);
    expect(() => createTheme({ icons: 'nope' as never })).toThrow(/Unknown icon set/);
  });

  it('reads and writes design token files', () => {
    const theme = createTheme({ name: 'Brand', base: 'paper', accent: '#0f766e', icons: 'duotone' });
    const back = themeFromTokens(themeToDtcg(theme));
    expect(back.tokens).toEqual(theme.tokens);
    expect(back.iconSet).toBe('duotone');
    expect(Object.keys(builtInThemesToDtcg()).length).toBeGreaterThan(0);
    expect(Object.keys(themesToTokensStudio([theme]))).toContain('Brand');
  });

  it('keeps the icon sets of the React grid by name', () => {
    expect([...ICON_SET_NAMES]).toEqual(['cobalt', 'bold', 'duotone']);
    expect(iconSetVars('cobalt')).toEqual({});
    expect(iconSetVars('bold')['--cg-icon-stroke']).toBe('2.2');
    expect(iconSetVars('duotone')['--cg-icon-closed-opacity']).toBe('0.22');
    expect(() => iconSetVars('x' as never)).toThrow();
  });
});

describe('applyTheme', () => {
  it('sets the theme attribute, the tokens that differ, the row height and the icon variables', () => {
    const el = mount();
    const theme = createTheme({ base: 'alpine', accent: '#e11d48', radius: 14, density: 'comfortable', icons: 'duotone' });
    applyTheme(el, theme);
    expect(el.getAttribute('theme')).toBe('alpine');
    expect(el.getAttribute('row-height')).toBe('44');
    expect(el.style.getPropertyValue('--cg-accent')).toBe('#e11d48');
    expect(el.style.getPropertyValue('--cg-radius')).toBe('14px');
    expect(el.style.getPropertyValue('--cg-icon-stroke')).toBe('1.4');
    expect(el.style.getPropertyValue('--cg-icon-closed-fill')).toBe('currentColor');
    // A token the theme leaves at the base value is not written
    expect(el.style.getPropertyValue('--cg-bg')).toBe('');
  });

  it('writes color-scheme with its CSS name', () => {
    const el = mount();
    applyTheme(el, createTheme({ base: 'obsidian', colours: 'alpine' }));
    expect(el.style.getPropertyValue('color-scheme')).toBe('light');
  });

  it('takes the theme off again and puts back what the element had', () => {
    const el = mount();
    el.setAttribute('theme', 'paper');
    el.style.setProperty('--cg-accent', 'red');
    const remove = applyTheme(el, createTheme({ base: 'midnight', accent: '#00ff00', rowHeight: 30, icons: 'bold' }));
    expect(el.getAttribute('theme')).toBe('midnight');
    remove();
    expect(el.getAttribute('theme')).toBe('paper');
    expect(el.hasAttribute('row-height')).toBe(false);
    expect(el.style.getPropertyValue('--cg-accent')).toBe('red');
    expect(el.style.getPropertyValue('--cg-icon-stroke')).toBe('');
  });

  it('draws the grid with the theme, and the header icons read the icon variables', () => {
    const el = mount();
    applyTheme(el, createTheme({ base: 'alpine', icons: 'bold' }));
    expect(el.shadowRoot!.querySelector('.cg-header-cell')).toBeTruthy();
    expect(HEADER_CSS).toContain('stroke-width:var(--cg-icon-stroke,1.5)');
    expect(HEADER_CSS).toContain('.cg-icon-closed');
  });
});

describe('createThemeCode quoting', () => {
  it('escapes newlines and line separators, and leaves out numbers that are not finite', async () => {
    const { createThemeCode } = await import('@cobalt-grid/dom/theme');
    const code = createThemeCode({ name: 'a\nb\r  c', rowHeight: NaN, radius: Infinity, fontSize: 14 } as never);
    expect(code).toContain("name: 'a\\nb\\r\\u2028\\u2029c',");
    expect(code).not.toMatch(/NaN|Infinity/);
    expect(code).toContain('fontSize: 14,');
    expect(() => new Function(code.replace(/^import .*\n/, '').replace('export const', 'const').replace('createTheme(', '((x)=>x)('))).not.toThrow();
  });
});

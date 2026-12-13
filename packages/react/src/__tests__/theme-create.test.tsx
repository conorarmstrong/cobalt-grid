import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { CobaltGrid } from '../index';
import {
  createTheme,
  builtInTokens,
  builtInThemes,
  iconSet,
  ICON_SET_NAMES,
  THEME_TOKEN_NAMES,
  BUILT_IN_THEME_NAMES,
  TOKEN_PART,
} from '../theme';
import { parseColour, contrastRatio } from '../theming/colour';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { BASE_TOKENS, THEME_TOKEN_OVERRIDES } from '../theming/tokens.generated';

beforeAll(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
const live: Root[] = [];
afterEach(() => {
  for (const r of live.splice(0)) act(() => r.unmount());
  document.body.innerHTML = '';
});
function render(node: React.ReactElement) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  const root = createRoot(el);
  live.push(root);
  act(() => root.render(node));
  return { container: el };
}

describe('createTheme', () => {
  it('with no options is obsidian', () => {
    const t = createTheme();
    expect(t.base).toBe('obsidian');
    expect(t.tokens).toEqual(BASE_TOKENS);
    expect(t.style).toEqual({});
    expect(t.props).toEqual({ theme: 'obsidian', style: {} });
  });

  it('gives a value for every token of every built-in theme', () => {
    for (const name of BUILT_IN_THEME_NAMES) {
      const tokens = builtInTokens(name);
      for (const k of THEME_TOKEN_NAMES) expect(typeof tokens[k]).toBe('string');
      expect({ ...BASE_TOKENS, ...THEME_TOKEN_OVERRIDES[name] }).toEqual(tokens);
    }
  });

  it('places every token in a part', () => {
    for (const k of THEME_TOKEN_NAMES) expect(TOKEN_PART[k]).toBeTruthy();
  });

  it('takes parts from different themes', () => {
    const t = createTheme({ base: 'alpine', colours: 'midnight', inputs: 'paper' });
    const mid = builtInTokens('midnight');
    const paper = builtInTokens('paper');
    expect(t.tokens['--cg-bg']).toBe(mid['--cg-bg']);
    expect(t.tokens['color-scheme']).toBe(mid['color-scheme']);
    expect(t.tokens['--cg-radius']).toBe(paper['--cg-radius']);
    expect(t.tokens['--cg-radius-sm']).toBe(paper['--cg-radius-sm']);
    // Not taken from either, so it stays alpine's
    expect(t.tokens['--cg-font-family']).toBe(builtInTokens('alpine')['--cg-font-family']);
    expect(t.props.theme).toBe('alpine');
    expect(t.style).toMatchObject({ '--cg-bg': mid['--cg-bg'], colorScheme: 'dark' });
  });

  it('maps density to row height and spacing', () => {
    const c = createTheme({ density: 'compact' });
    expect(c.rowHeight).toBe(28);
    expect(c.tokens['--cg-cell-padding']).toBe('8px');
    expect(c.props.rowHeight).toBe(28);
    expect(createTheme({ density: 'comfortable' }).rowHeight).toBe(44);
    expect(createTheme({ density: 'default' }).rowHeight).toBeUndefined();
    expect(createTheme({ density: 'compact', rowHeight: 30.4 }).rowHeight).toBe(30);
    expect(() => createTheme({ rowHeight: 0 })).toThrow(/rowHeight/);
    expect(() => createTheme({ density: 'tiny' as never })).toThrow(/density/);
  });

  it('derives the accent tints and a readable text colour', () => {
    const light = createTheme({ accent: '#ffe066' });
    expect(light.tokens['--cg-accent']).toBe('#ffe066');
    expect(light.tokens['--cg-accent-soft']).toBe('rgba(255, 224, 102, 0.16)');
    expect(light.tokens['--cg-range-bg']).toBe('rgba(255, 224, 102, 0.12)');
    expect(light.tokens['--cg-accent-contrast']).toBe('#0b0d12');
    expect(createTheme({ accent: '#1a237e' }).tokens['--cg-accent-contrast']).toBe('#ffffff');
    // A value it cannot read is used as given, with nothing derived
    const odd = createTheme({ accent: 'var(--brand)' });
    expect(odd.tokens['--cg-accent']).toBe('var(--brand)');
    expect(odd.tokens['--cg-accent-soft']).toBe(BASE_TOKENS['--cg-accent-soft']);
  });

  it('applies fonts, radius and the tokens map last', () => {
    const t = createTheme({ fontFamily: 'Georgia, serif', fontSize: 15, radius: 20, tokens: { '--cg-radius-sm': '1px', '--cg-bg': '#000' } });
    expect(t.tokens['--cg-font-family']).toBe('Georgia, serif');
    expect(t.tokens['--cg-font-size']).toBe('15px');
    expect(t.tokens['--cg-radius']).toBe('20px');
    expect(t.tokens['--cg-radius-sm']).toBe('1px');
    expect(t.tokens['--cg-bg']).toBe('#000');
  });

  it('rejects unknown names', () => {
    expect(() => createTheme({ base: 'nope' as never })).toThrow(/Unknown theme/);
    expect(() => createTheme({ colours: 'nope' as never })).toThrow(/Unknown theme/);
    expect(() => createTheme({ icons: 'nope' as never })).toThrow(/Unknown icon set/);
    expect(() => createTheme({ tokens: { '--cg-nope': 'x' } as never })).toThrow(/Unknown theme token/);
    expect(() => createTheme({ base: 'constructor' as never })).toThrow(/Unknown theme/);
  });

  it('writes a CSS rule with every token', () => {
    const t = createTheme({ name: 'Brand Blue!', accent: '#336699' });
    expect(t.className).toBe('cg-custom-brand-blue');
    const css = t.css();
    expect(css.startsWith('.cg-vars.cg-custom-brand-blue {')).toBe(true);
    for (const k of THEME_TOKEN_NAMES) expect(css).toContain(`  ${k}: ${t.tokens[k]};`);
    expect(t.css('.mine')).toMatch(/^\.mine \{/);
  });

  it('lists every built-in theme', () => {
    const all = builtInThemes();
    expect(Object.keys(all)).toEqual([...BUILT_IN_THEME_NAMES]);
    expect(all.paper.tokens).toEqual(builtInTokens('paper'));
  });

  it('puts the theme on a grid', () => {
    const t = createTheme({ base: 'alpine', accent: '#e11d48', density: 'compact', icons: 'bold' });
    const { container } = render(
      <CobaltGrid rows={[{ id: 1, name: 'A' }]} columns={[{ key: 'name', title: 'Name' }]} height={200} {...t.props} />
    );
    const root = container.querySelector('.cg-root') as HTMLElement;
    expect(root.classList.contains('cg-theme-alpine')).toBe(true);
    expect(root.style.getPropertyValue('--cg-accent')).toBe('#e11d48');
    expect(root.dataset.theme).toBe('alpine');
  });
});

describe('icon sets', () => {
  it('ships cobalt, bold and duotone', () => {
    expect([...ICON_SET_NAMES]).toEqual(['cobalt', 'bold', 'duotone']);
    expect(iconSet('cobalt')).toEqual({});
    expect(Object.keys(iconSet('bold')).length).toBeGreaterThan(30);
    expect(Object.keys(iconSet('bold')).sort()).toEqual(Object.keys(iconSet('duotone')).sort());
    expect(iconSet('bold')).toBe(iconSet('bold'));
  });

  it('swaps through the icons prop', () => {
    const draw = (icons?: ReturnType<typeof iconSet>) =>
      render(<CobaltGrid rows={[{ id: 1, name: 'A' }]} columns={[{ key: 'name', title: 'Name' }]} height={200} icons={icons} />).container;
    const plain = draw();
    expect(plain.querySelector('.cg-icon-custom')).toBeNull();
    const bold = draw(iconSet('bold'));
    expect(bold.querySelector('.cg-icon-custom svg')?.getAttribute('stroke-width')).toBe('2.2');
    const duo = draw(iconSet('duotone'));
    expect(duo.querySelector('.cg-icon-custom svg')?.getAttribute('stroke-width')).toBe('1.4');
  });

  it('draws a size from the grid and tints only closed shapes in duotone', () => {
    const duo = iconSet('duotone');
    const open = (duo.sortAsc as (p: { name: 'sortAsc'; size: number }) => React.ReactElement)({ name: 'sortAsc', size: 20 });
    const closed = (duo.columns as (p: { name: 'columns'; size: number }) => React.ReactElement)({ name: 'columns', size: 20 });
    expect(open.props.fill).toBe('none');
    expect(closed.props.fill).toBe('currentColor');
    expect(open.props.width).toBe(20);
  });
});

describe('colour helpers', () => {
  it('parses and measures', () => {
    expect(parseColour('#fff')).toEqual([255, 255, 255, 1]);
    expect(parseColour('rgba(0, 0, 0, 50%)')).toEqual([0, 0, 0, 0.5]);
    expect(parseColour('var(--x)')).toBeNull();
    expect(contrastRatio([0, 0, 0, 1], [255, 255, 255, 1])).toBeCloseTo(21, 0);
  });
});

describe('first load', () => {
  it('is not reached from the main entry', () => {
    const main = readFileSync(resolve(__dirname, '../index.ts'), 'utf8');
    expect(main).not.toMatch(/theming|\/theme\.js|designer/);
  });
});

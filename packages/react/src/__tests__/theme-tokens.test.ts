import { describe, expect, it } from 'vitest';
import {
  createTheme,
  builtInThemes,
  builtInThemesToDtcg,
  builtInThemesToTokensStudio,
  themeToDtcg,
  themesToTokensStudio,
  themeFromTokens,
  THEME_TOKEN_NAMES,
  BUILT_IN_THEME_NAMES,
} from '../theme';
import { parseColour } from '../theming/colour';

const tokensEqual = (a: Record<string, string>, b: Record<string, string>) => {
  for (const k of THEME_TOKEN_NAMES) {
    if (a[k] === b[k]) continue;
    const x = parseColour(a[k]);
    const y = parseColour(b[k]);
    expect(x && y, `${k}: ${a[k]} vs ${b[k]}`).toBeTruthy();
    x!.forEach((n, i) => expect(Math.abs(n - y![i])).toBeLessThan(i === 3 ? 0.01 : 1.01));
  }
};

describe('DTCG export', () => {
  it('writes typed tokens in groups', () => {
    const f = themeToDtcg(createTheme({ base: 'alpine' })) as Record<string, Record<string, Record<string, unknown>>>;
    expect(Object.keys(f).filter((k) => !k.startsWith('$')).sort()).toEqual(['colours', 'density', 'shape', 'typography']);
    expect(f.colours.bg).toMatchObject({ $type: 'color', $extensions: { 'cobalt-grid': { token: '--cg-bg' } } });
    expect(f.typography['font-family'].$type).toBe('fontFamily');
    expect(f.shape.radius).toMatchObject({ $type: 'dimension', $value: '10px' });
    expect(f.colours['color-scheme']).toMatchObject({ $type: 'string', $value: 'light' });
    expect(f.colours.shadow.$type).toBe('string');
  });

  it('writes 2025.10 objects when asked', () => {
    const f = themeToDtcg(createTheme(), { valueFormat: 'object' }) as Record<string, Record<string, { $value: unknown }>>;
    expect(f.colours.bg.$value).toEqual({ colorSpace: 'srgb', components: [0.043, 0.051, 0.071], hex: '#0b0d12' });
    expect(f.colours['accent-soft'].$value).toMatchObject({ alpha: 0.16, hex: '#6d7cff' });
    expect(f.shape.radius.$value).toEqual({ value: 10, unit: 'px' });
  });

  it('exports every built-in theme', () => {
    const dtcg = builtInThemesToDtcg();
    expect(Object.keys(dtcg)).toEqual([...BUILT_IN_THEME_NAMES]);
    const studio = builtInThemesToTokensStudio() as Record<string, unknown>;
    for (const n of BUILT_IN_THEME_NAMES) expect(studio[n]).toBeTruthy();
    expect((studio.$metadata as { tokenSetOrder: string[] }).tokenSetOrder).toEqual([...BUILT_IN_THEME_NAMES]);
    expect((studio.$themes as Array<{ name: string }>).map((t) => t.name)).toEqual([...BUILT_IN_THEME_NAMES]);
  });

  it('writes Tokens Studio types', () => {
    const f = themesToTokensStudio([createTheme({ name: 'mine' })]) as Record<string, Record<string, Record<string, { value: string; type: string }>>>;
    expect(f.mine.colours.bg).toMatchObject({ value: '#0b0d12', type: 'color' });
    expect(f.mine.shape.radius.type).toBe('borderRadius');
    expect(f.mine.density['font-size'].type).toBe('fontSizes');
    expect(f.mine.typography['font-family'].type).toBe('fontFamilies');
    expect(f.mine.colours.shadow.type).toBe('other');
  });
});

describe('themeFromTokens round trip', () => {
  const custom = createTheme({ name: 'brand', base: 'alpine', colours: 'midnight', inputs: 'paper', density: 'compact', icons: 'duotone', accent: '#e11d48', fontFamily: "'Fira Sans', sans-serif" });

  it('reads back a DTCG file exactly', () => {
    const back = themeFromTokens(JSON.stringify(themeToDtcg(custom)));
    expect(back.tokens).toEqual(custom.tokens);
    expect(back.name).toBe('brand');
    expect(back.base).toBe('alpine');
    expect(back.rowHeight).toBe(28);
    expect(back.iconSet).toBe('duotone');
    expect(back.props).toEqual(custom.props);
  });

  it('reads back object values', () => {
    const back = themeFromTokens(themeToDtcg(custom, { valueFormat: 'object' }));
    tokensEqual(back.tokens, custom.tokens);
  });

  it('reads back a Tokens Studio file, one set', () => {
    const file = themesToTokensStudio([custom, createTheme({ name: 'other', base: 'paper' })]);
    const back = themeFromTokens(file, { theme: 'brand' });
    expect(back.tokens).toEqual(custom.tokens);
    expect(themeFromTokens(file).name).toBe('brand');
    expect(themeFromTokens(file, { theme: 'other' }).base).toBe('paper');
  });

  it('reads one theme from a many-theme DTCG file', () => {
    const all = builtInThemesToDtcg();
    const t = themeFromTokens(all, { theme: 'high-contrast' });
    expect(t.tokens).toEqual(builtInThemes()['high-contrast'].tokens);
    expect(t.base).toBe('high-contrast');
    expect(() => themeFromTokens(all, { theme: 'nope' })).toThrow(/no theme/);
  });

  it('round trips every built-in theme', () => {
    for (const [n, theme] of Object.entries(builtInThemes())) {
      expect(themeFromTokens(themeToDtcg(theme)).tokens, n).toEqual(theme.tokens);
    }
  });
});

describe('themeFromTokens on files from elsewhere', () => {
  it('matches names by path and resolves references', () => {
    const skipped: string[] = [];
    const t = themeFromTokens(
      {
        Colour: {
          $type: 'color',
          Brand: { $value: '#ff0066' },
          'Row hover': { $value: '{Colour.Brand}' },
          Background: { $value: '#101010' },
          surface: { $value: '#202020' },
          textMuted: { $value: { colorSpace: 'srgb', components: [1, 0, 0], alpha: 0.5 } },
        },
        Size: { radius: { $type: 'dimension', $value: { value: 3, unit: 'px' } }, 'font-size': { $value: 15 }, 'cell-padding': { $value: '6' } },
        Type: { 'font family': { $type: 'fontFamily', $value: ['Open Sans', 'sans-serif'] } },
      },
      { onSkip: (p, why) => skipped.push(`${p}: ${why}`), map: { 'colour.brand': '--cg-accent' } }
    );
    expect(t.tokens['--cg-accent']).toBe('#ff0066');
    expect(t.tokens['--cg-row-hover']).toBe('#ff0066');
    expect(t.tokens['--cg-surface']).toBe('#202020');
    expect(t.tokens['--cg-text-muted']).toBe('#ff000080');
    expect(t.tokens['--cg-radius']).toBe('3px');
    expect(t.tokens['--cg-font-size']).toBe('15px');
    expect(t.tokens['--cg-cell-padding']).toBe('6px');
    expect(t.tokens['--cg-font-family']).toBe("'Open Sans', sans-serif");
    // Background is not a token name, so the base keeps its colour
    expect(t.tokens['--cg-bg']).toBe('#0b0d12');
    expect(skipped).toEqual(['Colour.Background: not a Cobalt Grid token']);
    expect(t.base).toBe('obsidian');
  });

  it('skips unusable values and broken references without throwing', () => {
    const skipped: string[] = [];
    const t = themeFromTokens(
      { a: { bg: { $value: '{nowhere.at.all}' }, text: { $value: { colorSpace: 'display-p3', components: [1, 1, 1] } }, border: { $value: '{a.border}' }, accent: { $value: '#123456' } } },
      { onSkip: (p) => skipped.push(p) }
    );
    expect(skipped.sort()).toEqual(['a.bg', 'a.border', 'a.text']);
    expect(t.tokens['--cg-accent']).toBe('#123456');
  });

  it('takes the base option over the file', () => {
    const t = themeFromTokens(themeToDtcg(createTheme({ base: 'alpine' })), { base: 'paper', name: 'x' });
    expect(t.base).toBe('paper');
    expect(t.name).toBe('x');
  });

  it('rejects input that is not an object', () => {
    expect(() => themeFromTokens('[1]')).toThrow(/object/);
    expect(() => themeFromTokens('{')).toThrow();
  });
});

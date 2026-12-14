import { describe, expect, it } from 'vitest';
import { createTheme } from '../../../dom/src/theme/createTheme.js';
import { themeFromTokens } from '../../../dom/src/theme/tokenFiles.js';

describe('createTheme refuses values that would escape their declaration', () => {
  const bad = [
    'red; } body { display: none',
    'red } .x { color: blue',
    '</style><script>1</script>',
    'url(https://example.test/x.png)',
    'URL( "https://example.test/x" )',
    'image-set("https://example.test/x.png" 1x)',
    'red\\3b color: blue',
    '@import "https://example.test/x.css"',
    'expression(alert(1))',
    'red /* closes */',
  ];
  it.each(bad)('rejects %s as a token value', (value) => {
    expect(() => createTheme({ tokens: { '--cg-bg': value } })).toThrow(/not allowed/);
    expect(() => createTheme({ tokens: { '--cg-shadow': value } })).toThrow(/not allowed/);
    expect(() => createTheme({ fontFamily: value })).toThrow(/not allowed/);
    expect(() => createTheme({ fontMono: value })).toThrow(/not allowed/);
    expect(() => createTheme({ fontSize: value })).toThrow(/not allowed/);
    expect(() => createTheme({ radius: value })).toThrow(/not allowed/);
    expect(() => createTheme({ accent: value })).toThrow(/not allowed/);
  });

  it('keeps accepting ordinary values', () => {
    const t = createTheme({
      accent: '#3366ff',
      fontFamily: "'Segoe UI', system-ui, sans-serif",
      fontMono: 'ui-monospace, "SF Mono", monospace',
      fontSize: 13,
      radius: '0.5rem',
      tokens: {
        '--cg-bg': 'rgb(10 12 18 / 90%)',
        '--cg-border': 'var(--my-border)',
        '--cg-shadow': '0 4px 12px rgba(0, 0, 0, 0.3)',
        '--cg-header-height': 'calc(2rem + 4px)',
        'color-scheme': 'light dark',
      },
    });
    expect(t.tokens['--cg-radius']).toBe('0.5rem');
    expect(t.tokens['--cg-shadow']).toBe('0 4px 12px rgba(0, 0, 0, 0.3)');
    expect(t.css()).toContain('--cg-font-size: 13px;');
  });

  it('skips a bad value of a token file and keeps the base value', () => {
    const skipped: string[] = [];
    const theme = themeFromTokens(
      { bg: { $value: 'red; } body { x: y' }, accent: { $value: '#3366ff' }, border: { $value: 'url(https://example.test/a)' } },
      { onSkip: (where) => skipped.push(where), map: { bg: '--cg-bg', accent: '--cg-accent', border: '--cg-border' } }
    );
    expect(skipped.sort()).toEqual(['bg', 'border']);
    expect(theme.tokens['--cg-accent']).toBe('#3366ff');
    expect(theme.css()).not.toContain('body');
  });
});

describe('themeFromTokens references', () => {
  it('does not expand a fan-out of references without end', () => {
    const file: Record<string, unknown> = { 'cg-bg': { $value: '{t0}' } };
    const fan = '{t1}'.repeat(20);
    for (let i = 0; i < 12; i++) file[`t${i}`] = { $value: i === 11 ? 'red' : `{t${i + 1}}`.repeat(20) };
    file.t0 = { $value: fan.replace(/t1/g, 't1') };
    const skipped: string[] = [];
    const started = Date.now();
    const theme = themeFromTokens(file, { onSkip: (w) => skipped.push(w), map: { 'cg-bg': '--cg-bg' } });
    expect(Date.now() - started).toBeLessThan(2000);
    expect(theme.tokens['--cg-bg'].length).toBeLessThan(2000);
  }, 20_000);
});

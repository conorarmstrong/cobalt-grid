import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

// The element's chart stack sets its own series colours, so the light themes' darker series must be repeated there
const root = path.resolve(__dirname, '../../../..');
const tokens = JSON.parse(readFileSync(path.join(root, 'scripts/theme-tokens.json'), 'utf8')) as {
  themes: Array<{ name: string; vars: Record<string, string> }>;
};
const chartCss = readFileSync(path.join(root, 'packages/web-components/src/ext/chart.ts'), 'utf8');

describe('element chart colours follow the theme tokens', () => {
  for (const name of ['alpine', 'paper']) {
    it(`${name} uses its own chart series in the element`, () => {
      const vars = tokens.themes.find((t) => t.name === name)!.vars;
      const series = Object.entries(vars).filter(([k]) => /^--cg-chart-\d$/.test(k));
      expect(series.length).toBeGreaterThan(0);
      const rule = chartCss.match(new RegExp(`:host\\(\\[theme="${name}"\\]\\) \\.cg-chart-stack\\{([^}]*)\\}`));
      expect(rule, `no rule for ${name}`).not.toBeNull();
      for (const [k, v] of series) expect(rule![1]).toContain(`${k}:${v}`);
    });
  }

  it('auto uses the alpine series when the system is light', () => {
    const vars = tokens.themes.find((t) => t.name === 'alpine')!.vars;
    const rule = chartCss.match(/prefers-color-scheme:light\)\{:host\(\[theme="auto"\]\) \.cg-chart-stack\{([^}]*)\}/);
    expect(rule).not.toBeNull();
    for (const [k, v] of Object.entries(vars).filter(([k]) => /^--cg-chart-\d$/.test(k))) expect(rule![1]).toContain(`${k}:${v}`);
  });
});

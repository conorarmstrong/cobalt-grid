// @vitest-environment node
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
// @ts-expect-error plain .mjs without types
import { diffRules, parseRules } from './css-rules.mjs';
// @ts-expect-error plain .mjs without types
import { CSS_DIR, concatCss, cssParts } from '../packages/dom/scripts/css.mjs';

const root = path.resolve(__dirname, '..');

describe('css rule sets', () => {
  it('ignores comments, whitespace and the order of selectors in a rule only as written', () => {
    const a = '/* x */ .a  ,\n.b { color : red;\n margin:0 }';
    const b = '.a,.b{color:red;margin:0}';
    expect(diffRules(a, b)).toMatchObject({ same: true, reordered: false });
  });

  it('reports a changed declaration, a missing rule and an extra rule', () => {
    const d = diffRules('.a{color:red}.b{top:0}', '.a{color:blue}.c{top:0}');
    expect(d.same).toBe(false);
    expect(d.missing).toHaveLength(2);
    expect(d.extra).toHaveLength(2);
  });

  it('tells a reorder from a change', () => {
    expect(diffRules('.a{top:0}.b{top:1}', '.b{top:1}.a{top:0}')).toMatchObject({ same: true, reordered: true });
  });

  it('keys a rule by its at-rule context and reads keyframes as one rule', () => {
    const rules = parseRules('@media (min-width: 1px) { .a { top: 0 } } @keyframes k { from { top: 0 } to { top: 1px } }');
    expect(rules.map((r: { key: string }) => r.key)).toEqual(['@media (min-width:1px) > .a', '@keyframes k']);
    expect(rules[1].body).toBe('from{top:0}to{top:1px}');
  });
});

describe('the split stylesheet', () => {
  it('lists every part file and no other', () => {
    const files = readdirSync(CSS_DIR).filter((f: string) => f.endsWith('.css')).map((f: string) => f.slice(0, -4)).sort();
    expect([...cssParts()].sort()).toEqual(files);
  });

  it('joins into the sheet that tests and the dev aliases read, with the same rules in the same order', () => {
    const sheet = readFileSync(path.join(root, 'packages/react/src/styles/cobalt-grid.css'), 'utf8');
    expect(concatCss()).toBe(sheet);
    expect(diffRules(concatCss(), sheet)).toMatchObject({ same: true, reordered: false });
  });

  it('keeps the header rules the element adopts in step with the stylesheet', async () => {
    // @ts-expect-error plain .mjs without types
    const { headerCss } = await import('../packages/dom/scripts/header-css.mjs');
    const { HEADER_CSS } = await import('../packages/dom/src/header-css');
    const { HEADER_FEATURE_CSS } = await import('../packages/dom/src/header-feature-css');
    expect(HEADER_CSS).toBe(headerCss());
    expect(HEADER_FEATURE_CSS).toBe(headerCss(true));
    expect(HEADER_FEATURE_CSS).toContain('.cg-floating-filter-cell{');
    expect(HEADER_CSS).toContain('.cg-header-cell{');
    expect(HEADER_CSS).not.toContain('.cg-row');
  });

  it('keeps the base part first among the parts that carry rules for the grid body', () => {
    const parts: string[] = cssParts();
    expect(parts.indexOf('base')).toBeLessThan(parts.indexOf('chrome'));
  });
});

import { describe, it, expect } from 'vitest';
import {
  cellCopyText,
  cellText,
  coercePastedValue,
  dataColumns,
  exportToCSV,
  exportToJSON,
  formatCellValue,
  isCellEditable,
  markdownPlainText,
  maskText,
  parseInlineMarkdown,
  safeHref,
  parseTagsText,
  tagItems,
  tagValues,
  tagsText,
  type ColumnDef,
  type GridRow,
} from '../index';

const row = (data: Record<string, unknown>): GridRow => ({ id: 1, data });
const options = [
  { value: 'a', label: 'Alpha', color: '#f00' },
  { value: 'b', label: 'Beta' },
];
const tags: ColumnDef = { key: 't', title: 'T', dataType: 'tags', options };

describe('tags', () => {
  it('reads arrays, comma text and empties', () => {
    expect(tagValues(['a', '', null, 'b'])).toEqual(['a', 'b']);
    expect(tagValues('a, b ,,c')).toEqual(['a', 'b', 'c']);
    expect(tagValues(null)).toEqual([]);
    expect(tagValues(5)).toEqual([5]);
  });
  it('gives labels and colours from options', () => {
    expect(tagItems(['a', 'zz'], tags)).toEqual([
      { value: 'a', label: 'Alpha', color: '#f00' },
      { value: 'zz', label: 'zz', color: undefined },
    ]);
    expect(tagsText(['a', 'b'], tags)).toBe('Alpha, Beta');
  });
  it('formats, copies and exports as label text', () => {
    expect(formatCellValue(['a', 'b'], row({}), tags)).toBe('Alpha, Beta');
    expect(cellCopyText(['a'], tags)).toBe('Alpha');
    expect(exportToCSV([row({ t: ['a', 'b'] })], [{ ...tags, field: 't' }])).toContain('"Alpha, Beta"');
  });
  it('reads pasted text back to values, by label or value', () => {
    expect(parseTagsText('alpha, b, other', tags)).toEqual(['a', 'b', 'other']);
    expect(coercePastedValue('Alpha, Beta', tags)).toEqual(['a', 'b']);
    expect(coercePastedValue('', tags)).toEqual([]);
  });
});

describe('masked', () => {
  it('hides all but the end, and caps the length', () => {
    expect(maskText('secret')).toBe('•'.repeat(6));
    expect(maskText('4111111111111111', 4)).toBe('•'.repeat(12) + '1111');
    expect(maskText('x'.repeat(100))).toBe('•'.repeat(16));
    expect(maskText('ab', 5)).toBe('•' + 'b');
    expect(maskText('', 4)).toBe('');
    expect(maskText('abc', 0, '*')).toBe('***');
  });
  it('never leaks through format, copy, search text, csv or json', () => {
    const col: ColumnDef = { key: 'pw', title: 'P', dataType: 'masked', content: { keep: 2 } };
    const r = row({ pw: 'hunter2' });
    const dots = '•'.repeat(5) + 'r2';
    expect(formatCellValue('hunter2', r, col)).toBe(dots);
    expect(cellText('hunter2', col)).toBe(dots);
    expect(cellCopyText('hunter2', col)).toBe(dots);
    expect(exportToCSV([r], [col])).not.toContain('hunter');
    expect(exportToJSON([r], [col])).not.toContain('hunter');
  });
});

describe('button', () => {
  it('holds no data: not exported, not copied, not editable', () => {
    const col: ColumnDef = { key: 'go', title: 'Go', dataType: 'button', editable: true };
    expect(dataColumns([col, { key: 'x', title: 'X' }]).map((c) => c.key)).toEqual(['x']);
    expect(isCellEditable(col, row({}))).toBe(false);
    expect(formatCellValue('x', row({}), col)).toBe('');
  });
});

describe('inline markdown', () => {
  it('reads the inline forms', () => {
    const nodes = parseInlineMarkdown('a **b** _c_ `d` ~~e~~ [f](https://x.test)');
    expect(nodes.map((n) => n.type)).toEqual(['text', 'strong', 'text', 'em', 'text', 'code', 'text', 'del', 'text', 'link']);
    const link = nodes[9];
    expect(link.type === 'link' && link.href).toBe('https://x.test');
  });
  it('never makes HTML: tags stay text', () => {
    const nodes = parseInlineMarkdown('<img src=x onerror=alert(1)> **b**');
    expect(nodes[0]).toEqual({ type: 'text', text: '<img src=x onerror=alert(1)> ' });
    expect(markdownPlainText(nodes)).toBe('<img src=x onerror=alert(1)> b');
  });
  it('leaves a link to a hostile address as its text', () => {
    expect(parseInlineMarkdown('[x](javascript:alert)')).toEqual([{ type: 'text', text: 'x' }]);
    expect(parseInlineMarkdown('[x](data:text/html,hi)')).toEqual([{ type: 'text', text: 'x' }]);
    expect(parseInlineMarkdown('[**x**](javascript:1)').map((n) => n.type)).toEqual(['strong']);
    expect(parseInlineMarkdown('[x](/docs/a)')).toEqual([{ type: 'link', href: '/docs/a', children: [{ type: 'text', text: 'x' }] }]);
  });
  it('safeHref refuses every scheme but http, https, mailto and tel', () => {
    expect(safeHref('javascript:alert(1)')).toBeUndefined();
    expect(safeHref('java\tscript:alert(1)')).toBeUndefined();
    expect(safeHref('data:text/html,hi')).toBeUndefined();
    expect(safeHref(undefined)).toBeUndefined();
    expect(safeHref(' https://x.test ')).toBe('https://x.test');
    expect(safeHref('mailto:a@b.c')).toBe('mailto:a@b.c');
    expect(safeHref('/relative/path')).toBe('/relative/path');
  });
  it('does not italicise sums, keeps escapes, and shows image text only', () => {
    expect(markdownPlainText(parseInlineMarkdown('2 * 3 * 4'))).toBe('2 * 3 * 4');
    expect(markdownPlainText(parseInlineMarkdown('\\*not\\*'))).toBe('*not*');
    expect(parseInlineMarkdown('![cat](https://x/c.png)')).toEqual([{ type: 'text', text: 'cat' }]);
  });
  it('bounds nesting and length', () => {
    expect(() => parseInlineMarkdown('*'.repeat(5000))).not.toThrow();
    expect(() => parseInlineMarkdown('**_~~**_~~**x**~~_**'.repeat(50))).not.toThrow();
  });
});

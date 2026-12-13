import { describe, expect, it } from 'vitest';
import type { ColumnDef } from '@cobalt-grid/core';
import { buildModels, fakeEngine, modelEnv, writeDom, writeHtml, normalise } from '../testing/index.js';
import { buildRowModel } from '../model/row-model.js';
import { createModelEnv } from '../model/cell-model.js';
import { spans } from '../features/spans.js';

type Rec = Record<string, unknown>;
const COLS: ColumnDef<Rec>[] = ['a', 'b', 'c', 'd', 'e'].map((key) => ({ key, title: key.toUpperCase(), width: 100 }));
const ROWS: Rec[] = Array.from({ length: 4 }, (_, i) => ({ id: i + 1, a: `a${i}`, b: `b${i}`, c: `c${i}`, d: `d${i}`, e: `e${i}` }));
type Span = { colSpan: number; rowSpan: number; covered: boolean };
const SPANS = new Map<string, Span>([
  ['0:0', { colSpan: 2, rowSpan: 1, covered: false }],
  ['0:1', { colSpan: 1, rowSpan: 1, covered: true }],
  ['1:2', { colSpan: 1, rowSpan: 2, covered: false }],
  ['2:2', { colSpan: 1, rowSpan: 1, covered: true }],
]);
const withSpans = { get: (ri: number, ci: number) => SPANS.get(`${ri}:${ci}`), maxColSpan: 2 };
const engine = () => fakeEngine(ROWS, COLS);
const build = (map = withSpans) => buildModels(engine(), [spans as never], { spans: map });

describe('spans', () => {
  it('is needed only when the adapter hands over spans', () => {
    const state = engine().getState() as never;
    expect(spans.needed({ spans: withSpans } as never, state)).toBe(true);
    expect(spans.needed({} as never, state)).toBe(false);
  });

  it('draws a cell that spans columns at their width, and leaves the covered cell out', () => {
    const row = build()[0];
    expect(row.cells.map((c) => c.colKey)).toEqual(['a', 'c', 'd', 'e']);
    expect(row.cells[0].style.width).toBe(200);
    expect(row.cells[0].span).toEqual({ colSpan: 2, rowSpan: 1 });
  });

  it('says the span to assistive technology', () => {
    const rows = build();
    expect(rows[0].cells[0].attrs['aria-colspan']).toBe('2');
    expect(rows[0].cells[0].attrs['aria-rowspan']).toBeUndefined();
    expect(rows[1].cells.find((c) => c.colKey === 'c')!.attrs['aria-rowspan']).toBe('2');
  });

  it('draws a cell that spans rows at the height of its rows', () => {
    const rows = build();
    const origin = rows[1].cells.find((c) => c.colKey === 'c')!;
    expect(origin.style.height).toBe(72);
    expect(origin.cls).toContain('cg-cell-spanned');
    expect(rows[2].cells.map((c) => c.colKey)).toEqual(['a', 'b', 'd', 'e']);
  });

  it('gives a spanned cell another key than the same cell without a span', () => {
    const plain = buildModels(engine(), [], {})[0];
    expect(build()[0].cells[0].key).not.toBe(plain.cells[0].key);
  });

  it('draws a span that starts before the drawn columns and reaches into them', () => {
    const env = modelEnv(engine(), [spans as never], { spans: withSpans });
    const from = (colStart: number) => buildRowModel(createModelEnv({ engine: env.engine, options: env.options, layout: env.layout, scale: env.scale, colStart, colEnd: 4, hooks: env.hooks }), env.state.visibleRows[0], 0);
    // Column 1 is covered by the span from column 0, which reaches into a range that starts at 1
    expect(from(1).cells.map((c) => c.colKey)).toEqual(['a', 'c', 'd']);
    expect(from(2).cells.map((c) => c.colKey)).toEqual(['c', 'd']);
  });

  it('draws no span in a pinned row', () => {
    const e = fakeEngine(ROWS, COLS, { pinnedTopRows: [ROWS[0]] } as never);
    const env = modelEnv(e, [spans as never], { spans: withSpans });
    const m = buildRowModel(env, e.getState().pinnedTopRows[0], 0, 'pinnedTop');
    expect(m.cells).toHaveLength(5);
  });

  it('writes the same markup in the DOM and in HTML', () => {
    const m = build()[1];
    const holder = document.createElement('div');
    holder.innerHTML = writeHtml(m);
    expect(normalise(writeDom(m))).toBe(normalise(holder.firstElementChild!));
  });
});

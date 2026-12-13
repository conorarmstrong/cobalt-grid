import { describe, expect, it } from 'vitest';
import type { ColumnDef } from '@cobalt-grid/core';
import { buildModels, fakeEngine, modelEnv, normalise, writeDom, writeHtml } from '../testing/index.js';
import { buildRowModel } from '../model/row-model.js';
import { rowSpacing, rowStyling } from '../features/row-styling.js';

type Rec = Record<string, unknown>;
const COLS: ColumnDef<Rec>[] = [{ key: 'a', title: 'A', width: 100 }];
const ROWS: Rec[] = [1, 2, 3].map((id) => ({ id, a: `a${id}` }));
const engine = () => fakeEngine(ROWS, COLS);
const options = {
  getRowClass: (r: { id: unknown }) => (r.id === 2 ? 'hot' : r.id === 3 ? ['x', 'y'] : ''),
  getRowStyle: (r: { id: unknown }) => (r.id === 2 ? { backgroundColor: 'red', height: 5, '--k': '1' } : undefined),
};

describe('rowStyling', () => {
  it('is needed only with getRowClass or getRowStyle', () => {
    const state = engine().getState() as never;
    expect(rowStyling.needed({} as never, state)).toBe(false);
    expect(rowStyling.needed({ getRowClass: () => '' } as never, state)).toBe(true);
    expect(rowStyling.needed({ getRowStyle: () => undefined } as never, state)).toBe(true);
  });

  it('adds the class a function or a list gives, and nothing for an empty one', () => {
    const [r1, r2, r3] = buildModels(engine(), [rowStyling as never], options as never);
    expect(r1.cls).toEqual(['cg-row', 'cg-row-even']);
    expect(r2.cls).toContain('hot');
    expect(r3.cls.join(' ').split(' ')).toEqual(expect.arrayContaining(['x', 'y']));
  });

  it('adds the style in CSS names and keeps the height the grid set', () => {
    const [, r2] = buildModels(engine(), [rowStyling as never], options as never);
    expect(r2.style).toMatchObject({ 'background-color': 'red', '--k': '1', height: 36 });
  });

  it('gives a row with another class another key', () => {
    const [plain] = buildModels(engine(), [], {});
    const rows = buildModels(engine(), [rowStyling as never], options as never);
    expect(rows[1].key).not.toBe(buildModels(engine(), [], {})[1].key);
    expect(rows[0].key).toBe(plain.key);
  });

  it('writes the same markup in the DOM and in HTML', () => {
    const m = buildModels(engine(), [rowStyling as never], options as never)[1];
    const holder = document.createElement('div');
    holder.innerHTML = writeHtml(m);
    expect(normalise(writeDom(m))).toBe(normalise(holder.firstElementChild!));
  });
});

describe('rowSpacing', () => {
  it('is needed only with a gap', () => {
    const state = engine().getState() as never;
    expect(rowSpacing.needed({} as never, state)).toBe(false);
    expect(rowSpacing.needed({ rowGap: 0 } as never, state)).toBe(false);
    expect(rowSpacing.needed({ rowGap: 4 } as never, state)).toBe(true);
  });

  it('draws each row shorter than the space it takes, and leaves its top alone', () => {
    const e = fakeEngine(ROWS, COLS);
    e.setRowSpacing(4);
    const rows = buildModels(e, [rowSpacing as never], { rowGap: 4 } as never);
    expect(rows[0].height).toBe(40);
    expect(rows[0].style.height).toBe(36);
    expect(rows[1].style.top).toBe(40);
  });

  it('draws a pinned row at its own height', () => {
    const e = fakeEngine(ROWS, COLS, { pinnedTopRows: [ROWS[0]] } as never);
    e.setRowSpacing(4);
    const env = modelEnv(e, [rowSpacing as never], { rowGap: 4 } as never);
    const m = buildRowModel(env, e.getState().pinnedTopRows[0], 0, 'pinnedTop');
    expect(m.style.height).toBe(36);
  });
});

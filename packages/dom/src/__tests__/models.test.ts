import { describe, expect, it } from 'vitest';
import type { ColumnDef } from '@cobalt-grid/core';
import type { FeatureHooks, RenderFeature } from '../contracts/feature.js';
import { Dirty } from '../contracts/view.js';
import { buildModels, fakeEngine, modelEnv, recordingSlots } from '../testing/index.js';
import { buildRowModel } from '../model/row-model.js';
import { createModelEnv } from '../model/cell-model.js';

type Rec = Record<string, unknown>;
const COLS: ColumnDef<Rec>[] = [
  { key: 'name', title: 'Name', width: 120 },
  { key: 'qty', title: 'Qty', dataType: 'number', width: 90 },
  { key: 'done', title: 'Done', dataType: 'boolean', width: 80, pinned: 'right' },
  { key: 'team', title: 'Team', width: 100, pinned: 'left' },
];
const ROWS: Rec[] = Array.from({ length: 5 }, (_, i) => ({ id: i + 1, name: `n${i}`, qty: i * 10, done: i % 2 === 1, team: 'A' }));
const engine = () => fakeEngine(ROWS, COLS);

const feature = (id: string, hooks: FeatureHooks<Rec>): RenderFeature<Rec> => ({ id, part: id, cssParts: [], needed: () => true, deps: Dirty.DATA, install: () => hooks });

describe('the row and cell models of a plain grid', () => {
  it('builds the classes, attributes and style of the React data row', () => {
    const [r0, r1] = buildModels(engine());
    expect(r0.kind).toBe('data');
    expect(r0.cls).toEqual(['cg-row', 'cg-row-even']);
    expect(r1.cls).toEqual(['cg-row', 'cg-row-odd']);
    expect(r1.attrs['data-ri']).toBe('1');
    expect(r1.ariaRowIndex).toBe(3);
    expect(r1.style).toMatchObject({ height: 36, top: 36 });
    expect(r1.top).toBe(36);
  });

  it('puts pinned cells first and last and the centre in between, with widths and insets', () => {
    const [r] = buildModels(engine());
    expect(r.cells.map((c) => `${c.zone}:${c.colKey}`)).toEqual(['left:team', 'center:name', 'center:qty', 'right:done']);
    const name = r.cells[1];
    expect(name.cls).toEqual(['cg-cell', 'cg-cell-center-zone']);
    expect(name.role).toBe('gridcell');
    expect(name.attrs['aria-colindex']).toBe('2');
    expect(name.attrs['data-ci']).toBe('1');
    expect(name.style).toMatchObject({ width: 120, 'inset-inline-start': '0' });
    expect(name.content).toEqual({ kind: 'text', text: 'n0' });
    expect(r.cells[2].cls).toContain('cg-cell-right');
    const pinned = r.cells[0];
    expect(pinned.cls).toEqual(['cg-cell', 'cg-pinned-left', 'cg-pinned-left-last']);
    expect(r.cells[3].cls).toContain('cg-pinned-right-first');
  });

  it('leaves the active cell and the selected range out of a pinned row, which is not among the rows', () => {
    const e = fakeEngine(ROWS, COLS, { pinnedTopRows: [ROWS[0]] } as never);
    e.setActiveCell({ rowIndex: 0, colIndex: 1 });
    e.setSelectionRanges([{ start: { rowIndex: 0, colIndex: 0 }, end: { rowIndex: 0, colIndex: 3 } }]);
    const env = modelEnv(e);
    const pinned = buildRowModel(env, e.getState().pinnedTopRows[0], 0, 'pinnedTop');
    const body = buildRowModel(env, e.getState().visibleRows[0], 0);
    expect(pinned.cells.some((c) => c.cls.includes('cg-cell-in-range') || c.cls.includes('cg-cell-active'))).toBe(false);
    expect(body.cells.every((c) => c.cls.includes('cg-cell-in-range'))).toBe(true);
  });

  it('draws a boolean as a disabled box', () => {
    const [, r1] = buildModels(engine());
    const done = r1.cells[3];
    expect(done.content.kind).toBe('nodes');
    const node = (done.content as { nodes: Array<{ attrs?: Record<string, unknown> }> }).nodes[0];
    expect(node.attrs).toMatchObject({ type: 'checkbox', disabled: true, checked: true });
  });

  it('gives a box another key when its value changes, so the cell is written again', () => {
    const e = engine();
    const [, before] = buildModels(e);
    e.updateCell(before.rowId, 'done', false);
    const [, after] = buildModels(e);
    expect(before.cells[3].key).not.toBe(after.cells[3].key);
  });

  it('marks the active cell, the range edges and the selected row', () => {
    const e = engine();
    e.setActiveCell({ rowIndex: 1, colIndex: 1 });
    e.setSelectionRanges([{ start: { rowIndex: 1, colIndex: 1 }, end: { rowIndex: 2, colIndex: 2 } }]);
    const models = buildModels(e, [], { gridId: 'gid' });
    const active = models[1].cells.find((c) => c.ci === 1)!;
    expect(active.attrs.id).toBe('gid-active');
    expect(active.attrs['aria-selected']).toBe('true');
    expect(active.cls).toEqual(expect.arrayContaining(['cg-cell-active', 'cg-cell-in-range', 'cg-range-top', 'cg-range-left']));
    const bottomRight = models[2].cells.find((c) => c.ci === 2)!;
    expect(bottomRight.cls).toEqual(expect.arrayContaining(['cg-cell-in-range', 'cg-range-bottom', 'cg-range-right']));
    expect(models[0].cells.find((c) => c.ci === 1)!.cls).not.toContain('cg-cell-in-range');
  });

  it('marks the editing cell and gives it editor content', () => {
    const e = engine();
    e.setEditingCell({ rowIndex: 0, colIndex: 1 });
    const cell = buildModels(e)[0].cells.find((c) => c.ci === 1)!;
    expect(cell.cls).toContain('cg-cell-editing');
    expect(cell.content).toEqual({ kind: 'editor', placement: 'cell' });
  });

  it('builds utility cells for the checkbox column', () => {
    const [r] = buildModels(engine(), [], { rowSelect: true });
    expect(r.utility.map((c) => c.utility)).toEqual(['select']);
    expect(r.utility[0].ci).toBe(-1);
    expect(r.utility[0].cls).toEqual(expect.arrayContaining(['cg-cell-util', 'cg-pinned-left']));
    expect(r.attrs['aria-selected']).toBe('false');
  });

  it('asks the slot host about each column and marks the cell a framework draws', () => {
    const slots = recordingSlots<Rec>({ cell: (c) => c.key === 'qty' });
    const env = createModelEnv({ ...modelEnv(engine()), engine: engine(), slots, hooks: [] });
    const [, qty] = buildRowModel(env, env.state.visibleRows[0], 0).cells.filter((c) => c.zone === 'center');
    expect(qty.content).toEqual({ kind: 'slot', slotKind: 'cell' });
    expect(qty.attrs['data-cg-slot']).toBe('');
  });

  it('gives a loading row skeleton cells', () => {
    const e = fakeEngine([{ id: 1, name: 'x' }], COLS.slice(0, 1));
    const env = modelEnv(e);
    const row = { ...env.state.visibleRows[0], kind: 'loading' as const };
    expect(buildRowModel(env, row, 0).cells[0].content).toEqual({ kind: 'skeleton' });
  });
});

describe('feature hooks', () => {
  it('run in feature order, and each key part reaches the key', () => {
    const order: string[] = [];
    const a = feature('a', {
      rowModel: (m) => (order.push('a'), m.cls.push('from-a'), 'ka'),
      cellModel: (m) => (order.push('ca'), m.cls.push('cell-a'), 'cka'),
    });
    const b = feature('b', { rowModel: () => (order.push('b'), 'kb'), cellModel: (m) => (order.push('cb'), m.attrs.title = 't', '') });
    const [r] = buildModels(engine(), [a, b], {}, [0, 0]);
    expect(order.filter((o) => o === 'a' || o === 'b')).toEqual(['a', 'b']);
    expect(order.slice(0, 2)).toEqual(['ca', 'cb']);
    expect(r.cls).toContain('from-a');
    expect(r.cells[0].cls).toContain('cell-a');
    expect(r.cells[0].attrs.title).toBe('t');
    expect(r.key).toContain('ka');
    expect(r.key).toContain('kb');
    expect(r.cells[0].key).toContain('cka');
  });

  it('change the cell key when they change its output, even with no key part', () => {
    const plain = buildModels(engine(), [], {}, [0, 0])[0];
    const marked = buildModels(engine(), [feature('m', { cellModel: (m) => void m.cls.push('x') })], {}, [0, 0])[0];
    expect(marked.cells[0].key).not.toBe(plain.cells[0].key);
    expect(marked.key).not.toBe(plain.key);
  });

  it('lets the first feature that claims a column pick its content, once per column', () => {
    let asked = 0;
    const rich = feature('rich', {
      cellContent: (col) => {
        asked++;
        return col.key === 'name' ? { build: (p) => ({ kind: 'nodes', nodes: [{ tag: 'b', text: String(p.value) }] }), key: (p) => `b:${String(p.value)}` } : null;
      },
    });
    const models = buildModels(engine(), [rich]);
    expect(models[0].cells.find((c) => c.colKey === 'name')!.content.kind).toBe('nodes');
    expect(models[0].cells.find((c) => c.colKey === 'name')!.key).toContain('b:n0');
    expect(models[0].cells.find((c) => c.colKey === 'qty')!.content.kind).toBe('text');
    expect(asked).toBe(4);
  });

  it('let a feature claim a row kind and keep or drop the cells', () => {
    const totals = feature('totals', {
      rowKind: (row) =>
        row.id === 2
          ? { kind: 'total', model: () => ({ body: { feature: 'totals', data: 1 }, keepCells: false, key: 'tot' }), create: () => undefined, patch: () => ({ slotParent: null }), serialize: () => [] }
          : null,
    });
    const models = buildModels(engine(), [totals], {}, [0, 2]);
    expect(models.map((m) => m.kind)).toEqual(['data', 'total', 'data']);
    expect(models[1].body?.feature).toBe('totals');
    expect(models[1].cells).toEqual([]);
    expect(models[1].key).toContain('tot');
  });

  it('let a feature add a row number width and a span', () => {
    const f = feature('x', {
      layout: () => ({ rowNumberWidth: 40 }),
      span: (ri, ci) => (ri === 0 && ci === 1 ? { colSpan: 2, rowSpan: 1, covered: false } : ri === 0 && ci === 2 ? { colSpan: 1, rowSpan: 1, covered: true } : undefined),
    });
    const [r] = buildModels(engine(), [f], {}, [0, 0]);
    expect(r.utility.map((c) => c.utility)).toEqual(['rowNumber']);
    expect(r.utility[0].content).toEqual({ kind: 'nodes', nodes: [{ tag: '#text', text: '1' }] });
    expect(r.cells.map((c) => c.colKey)).toEqual(['team', 'name', 'done']);
    expect(r.cells[1].span).toEqual({ colSpan: 2, rowSpan: 1 });
    expect(r.cells[1].style.width).toBe(210);
  });
});

describe('the box of a boolean cell', () => {
  const COLS2: ColumnDef<Rec>[] = [{ key: 'done', title: 'Done', dataType: 'boolean', width: 80 }];
  const box = (opts: Parameters<typeof buildModels>[2]) => buildModels(fakeEngine(ROWS, COLS2), [], opts)[0].cells[0];

  it('is disabled when the column cannot be edited, and enabled when the adapter says the cell can be', () => {
    const plain = box({});
    const node = (c: typeof plain) => (c.content as { nodes: Array<{ attrs: Record<string, unknown> }> }).nodes[0];
    expect(node(plain).attrs.disabled).toBe(true);
    const open = box({ cellEditable: () => true });
    expect(node(open).attrs.disabled).toBe(false);
    expect(node(open).attrs['data-cg-part']).toBe('cellCheckbox');
    // A cell whose box changed from disabled to enabled is written again
    expect(open.key).not.toBe(plain.key);
  });
});


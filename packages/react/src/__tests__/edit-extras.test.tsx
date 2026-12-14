import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { GridRow } from '@cobalt-grid/core';
import { CobaltGrid, type CobaltGridApi, type CobaltGridProps } from '../components/CobaltGrid.js';
import type { CobaltGridColumn } from '../components/grid/GridRow.js';
import { places, splitTotal } from '../components/grid/groupSpread.js';
import { inPlaceKeyValue } from '../components/grid/inPlaceEdit.js';

type Rec = Record<string, unknown>;
type Props = CobaltGridProps<Rec>;

beforeAll(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

interface Mounted {
  container: HTMLDivElement;
  api: CobaltGridApi<Rec>;
}

const live: Array<{ root: Root; container: HTMLDivElement }> = [];
afterEach(() => {
  for (const { root, container } of live.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
  document.body.innerHTML = '';
});

const COLUMNS: CobaltGridColumn<Rec>[] = [
  { key: 'name', title: 'Name', width: 120, editable: true },
  { key: 'qty', title: 'Qty', dataType: 'number', width: 100, editable: true },
  { key: 'price', title: 'Price', dataType: 'number', width: 100, editable: true },
  { key: 'total', title: 'Total', dataType: 'number', width: 100, editable: true },
];

const makeRows = (): Rec[] => [
  { id: 1, name: 'Alice', qty: 10, price: 2, total: 20, team: 'a' },
  { id: 2, name: 'Bob', qty: 20, price: 3, total: 60, team: 'a' },
  { id: 3, name: 'Carol', qty: 30, price: 4, total: 120, team: 'b' },
];

function mount(props: Partial<Props> = {}): Mounted {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  let api: CobaltGridApi<Rec> | null = null;
  act(() =>
    root.render(
      <CobaltGrid<Rec>
        rows={makeRows()}
        columns={COLUMNS}
        getRowId={(d) => d.id as number}
        onGridReady={(a) => {
          api = a;
        }}
        {...props}
      />
    )
  );
  live.push({ root, container });
  return {
    container,
    get api() {
      return api as CobaltGridApi<Rec>;
    },
  };
}

const q = <E extends Element = HTMLElement>(root: ParentNode, sel: string): E | null => root.querySelector<E>(sel);
const viewport = (m: Mounted) => q(m.container, '.cg-viewport') as HTMLElement;
const data = (m: Mounted, id: number): Rec => (m.api.engine.getRowById(id) as GridRow<Rec>).data;
const settle = () =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });

function press(el: Element, key: string): void {
  act(() => {
    el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  });
}

function setValue(el: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set as (v: string) => void;
  act(() => {
    setter.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

describe('applyEdits (7.233)', () => {
  it('writes the cells as one undo step with one change event, source api', () => {
    const onCellValueChanged = vi.fn();
    const m = mount({ onCellValueChanged });
    let result!: ReturnType<typeof m.api.applyEdits>;
    act(() => {
      result = m.api.applyEdits(
        [
          { rowId: 1, colKey: 'name', value: 'A2' },
          { rowId: 2, colKey: 'qty', value: 99 },
        ],
        { undoLabel: 'Import' }
      );
    });
    expect(result).toMatchObject({ ok: true, refused: 0, invalid: [] });
    expect(result.mutations).toHaveLength(2);
    expect(data(m, 1).name).toBe('A2');
    expect(data(m, 2).qty).toBe(99);
    expect(onCellValueChanged).toHaveBeenCalledTimes(1);
    expect(onCellValueChanged).toHaveBeenCalledWith(expect.any(Array), 'api');
    expect(m.api.history.getUndoCount()).toBe(1);
    act(() => m.api.undo());
    expect(data(m, 1).name).toBe('Alice');
    expect(data(m, 2).qty).toBe(20);
  });

  it('skips changes onBeforeCellChange refuses and reports them', () => {
    const onBeforeCellChange = vi.fn(({ row }: { row: GridRow<Rec> }) => (row.id === 2 ? false : undefined));
    const m = mount({ onBeforeCellChange: onBeforeCellChange as Props['onBeforeCellChange'] });
    let result!: ReturnType<typeof m.api.applyEdits>;
    act(() => {
      result = m.api.applyEdits([
        { rowId: 1, colKey: 'qty', value: 11 },
        { rowId: 2, colKey: 'qty', value: 22 },
      ]);
    });
    expect(onBeforeCellChange).toHaveBeenCalledWith(expect.objectContaining({ source: 'api' }));
    expect(result).toMatchObject({ ok: false, refused: 1 });
    expect(result.mutations).toHaveLength(1);
    expect(data(m, 1).qty).toBe(11);
    expect(data(m, 2).qty).toBe(20);
  });

  it('skips values a validator rejects, whatever invalidEdits says, and lists them', () => {
    const m = mount({
      columns: [COLUMNS[0], { ...COLUMNS[1], validators: [(v) => (typeof v === 'number' && v >= 0) || 'Qty must be zero or more'] }],
    });
    let result!: ReturnType<typeof m.api.applyEdits>;
    act(() => {
      result = m.api.applyEdits([
        { rowId: 1, colKey: 'qty', value: -5 },
        { rowId: 2, colKey: 'qty', value: 5 },
      ]);
    });
    expect(result.ok).toBe(false);
    expect(result.invalid).toEqual([{ rowId: 1, colKey: 'qty', message: 'Qty must be zero or more' }]);
    expect(data(m, 1).qty).toBe(10);
    expect(data(m, 2).qty).toBe(5);
  });

  it('with validate false skips the checks but is still one undo step', () => {
    const onBeforeCellChange = vi.fn(() => false as const);
    const m = mount({ onBeforeCellChange });
    act(() => {
      m.api.applyEdits(
        [
          { rowId: 1, colKey: 'qty', value: 1 },
          { rowId: 2, colKey: 'qty', value: 2 },
        ],
        { validate: false }
      );
    });
    expect(onBeforeCellChange).not.toHaveBeenCalled();
    expect(data(m, 1).qty).toBe(1);
    expect(m.api.history.getUndoCount()).toBe(1);
  });

  it('leaves out unknown rows and columns, and cells that hold the value already', () => {
    const m = mount();
    let result!: ReturnType<typeof m.api.applyEdits>;
    act(() => {
      result = m.api.applyEdits([
        { rowId: 99, colKey: 'qty', value: 1 },
        { rowId: 1, colKey: 'nope', value: 1 },
        { rowId: 1, colKey: 'qty', value: 10 },
      ]);
    });
    expect(result).toMatchObject({ ok: true, mutations: [] });
    expect(m.api.history.getUndoCount()).toBe(0);
  });

  it('refuses every change in a read-only grid when validating', () => {
    const m = mount({ readOnly: true });
    let result!: ReturnType<typeof m.api.applyEdits>;
    act(() => {
      result = m.api.applyEdits([{ rowId: 1, colKey: 'qty', value: 1 }]);
    });
    expect(result).toMatchObject({ ok: false, refused: 1, mutations: [] });
    expect(data(m, 1).qty).toBe(10);
  });
});

describe('onEditCascade (7.232)', () => {
  const cascade = (extra: Partial<CobaltGridColumn<Rec>> = {}): CobaltGridColumn<Rec>[] => [
    COLUMNS[0],
    {
      ...COLUMNS[1],
      onEditCascade: ({ row, after }) => [{ colKey: 'total', value: Number(after) * Number(row.data.price) }],
      ...extra,
    },
    COLUMNS[2],
    COLUMNS[3],
  ];

  it('writes the other cells with the edit as one undo step and one event', () => {
    const onCellValueChanged = vi.fn();
    const m = mount({ columns: cascade(), onCellValueChanged });
    let outcome!: ReturnType<typeof m.api.commitCellEdit>;
    act(() => {
      outcome = m.api.commitCellEdit(1, 'qty', 5);
    });
    expect(outcome.status).toBe('applied');
    expect(data(m, 1)).toMatchObject({ qty: 5, total: 10 });
    expect(onCellValueChanged).toHaveBeenCalledTimes(1);
    expect(onCellValueChanged.mock.calls[0][0]).toHaveLength(2);
    expect(m.api.history.getUndoCount()).toBe(1);
    act(() => m.api.undo());
    expect(data(m, 1)).toMatchObject({ qty: 10, total: 20 });
  });

  it('can change a cell in another row', () => {
    const m = mount({
      columns: [COLUMNS[0], { ...COLUMNS[1], onEditCascade: () => [{ rowId: 3, colKey: 'name', value: 'Cascaded' }] }],
    });
    act(() => {
      m.api.commitCellEdit(1, 'qty', 5);
    });
    expect(data(m, 3).name).toBe('Cascaded');
  });

  it('checks each cascaded change with onBeforeCellChange, source cascade, and refuses the whole edit if one fails', () => {
    const before = vi.fn(({ column }: { column: { key: string } }) => (column.key === 'total' ? false : undefined));
    const m = mount({ columns: cascade(), onBeforeCellChange: before as Props['onBeforeCellChange'] });
    let outcome!: ReturnType<typeof m.api.commitCellEdit>;
    act(() => {
      outcome = m.api.commitCellEdit(1, 'qty', 5);
    });
    expect(outcome.status).toBe('refused');
    expect(before).toHaveBeenCalledWith(expect.objectContaining({ source: 'cascade' }));
    expect(data(m, 1)).toMatchObject({ qty: 10, total: 20 });
    expect(m.api.history.getUndoCount()).toBe(0);
  });

  it('blocks the edit when a cascaded value fails a validator under invalidEdits block', () => {
    const columns = cascade();
    columns[3] = { ...COLUMNS[3], validators: [(v) => (typeof v === 'number' && v < 15) || 'Total too big'] };
    const m = mount({ columns, invalidEdits: 'block' });
    let outcome!: ReturnType<typeof m.api.commitCellEdit>;
    act(() => {
      outcome = m.api.commitCellEdit(1, 'qty', 50);
    });
    expect(outcome).toEqual({ status: 'blocked', message: 'Total too big' });
    expect(data(m, 1).qty).toBe(10);
  });

  it('runs from the cell editor, and for a row edit', () => {
    const m = mount({ columns: cascade() });
    act(() => {
      m.api.startEditing(0, 1);
    });
    const input = q<HTMLInputElement>(m.container, '.cg-cell-editor') as HTMLInputElement;
    setValue(input, '7');
    press(input, 'Enter');
    expect(data(m, 1)).toMatchObject({ qty: 7, total: 14 });
    const rowEdit = mount({ columns: cascade(), editMode: 'row' });
    act(() => {
      rowEdit.api.startEditing(1, 1);
    });
    const rowInput = q<HTMLInputElement>(rowEdit.container, '[data-ri="1"] [data-ci="1"] input') as HTMLInputElement;
    setValue(rowInput, '4');
    press(rowInput, 'Enter');
    expect(data(rowEdit, 2)).toMatchObject({ qty: 4, total: 12 });
    expect(rowEdit.api.history.getUndoCount()).toBe(1);
  });

  it('asks onCellEditRequest once for the edit and once for the cascade, writing nothing', () => {
    const onCellEditRequest = vi.fn();
    const m = mount({ columns: cascade(), onCellEditRequest });
    act(() => {
      m.api.commitCellEdit(1, 'qty', 5);
    });
    expect(onCellEditRequest).toHaveBeenCalledTimes(2);
    expect(onCellEditRequest.mock.calls[1][0].source).toBe('cascade');
    expect(data(m, 1)).toMatchObject({ qty: 10, total: 20 });
  });

  it('ignores a callback that throws', () => {
    const m = mount({
      columns: [
        COLUMNS[0],
        {
          ...COLUMNS[1],
          onEditCascade: () => {
            throw new Error('boom');
          },
        },
      ],
    });
    act(() => {
      expect(m.api.commitCellEdit(1, 'qty', 5).status).toBe('applied');
    });
    expect(data(m, 1).qty).toBe(5);
  });
});

describe('edit a group total and spread it (7.297)', () => {
  const columns = (mode: 'proportional' | 'even', extra: Partial<CobaltGridColumn<Rec>> = {}): CobaltGridColumn<Rec>[] => [
    { key: 'team', title: 'Team', width: 100 },
    { key: 'name', title: 'Name', width: 100, editable: true },
    { key: 'qty', title: 'Qty', dataType: 'number', width: 100, editable: true, aggFunc: 'sum', spreadGroupEdit: mode, ...extra },
  ];
  const grouped = (mode: 'proportional' | 'even', props: Partial<Props> = {}, extra: Partial<CobaltGridColumn<Rec>> = {}) =>
    mount({ columns: columns(mode, extra), grouping: { columns: ['team'], expandedGroups: {}, defaultExpanded: false }, ...props });
  const groupRow = (m: Mounted, ri: number) => m.api.engine.getState().visibleRows[ri];
  const edit = async (m: Mounted, ri: number, text: string) => {
    let opened = false;
    act(() => {
      opened = m.api.startEditing(ri, 2);
    });
    expect(opened).toBe(true);
    const input = q<HTMLInputElement>(m.container, `[data-ri="${ri}"] .cg-cell-editor`) as HTMLInputElement;
    setValue(input, text);
    press(input, 'Enter');
    await settle();
  };

  it('splits the new total in proportion to each row, as one undo step', async () => {
    const onCellValueChanged = vi.fn();
    const m = grouped('proportional', { onCellValueChanged });
    expect(groupRow(m, 0).kind).toBe('group');
    // Group a: 10 + 20 = 30. Make it 60.
    await edit(m, 0, '60');
    expect(data(m, 1).qty).toBe(20);
    expect(data(m, 2).qty).toBe(40);
    expect(data(m, 3).qty).toBe(30);
    expect(onCellValueChanged).toHaveBeenCalledTimes(1);
    expect(onCellValueChanged).toHaveBeenCalledWith(expect.any(Array), 'spread');
    expect(m.api.history.getUndoCount()).toBe(1);
    act(() => m.api.undo());
    expect(data(m, 1).qty).toBe(10);
    expect(data(m, 2).qty).toBe(20);
  });

  it('splits evenly with even, and the parts always add up to the total', async () => {
    const m = grouped('even');
    // Whole numbers stay whole, and the last row takes the rounding
    await edit(m, 0, '31');
    expect(data(m, 1).qty).toBe(16);
    expect(data(m, 2).qty).toBe(15);
    await edit(m, 0, '31.5');
    expect(data(m, 1).qty).toBe(15.8);
    expect(data(m, 2).qty).toBe(15.7);
    expect(splitTotal(10, [1, 1, 1], 2)).toEqual([3.33, 3.33, 3.34]);
    expect(splitTotal(10, [0, 0], 0)).toEqual([5, 5]);
    // A tiny total prints in scientific form, but its places still count
    expect(places(0.0000004)).toBe(7);
    expect(places(1e-7)).toBe(7);
    expect(places(31.5)).toBe(1);
    expect(places(60)).toBe(0);
    expect(places(1.5e-7)).toBe(8);
    expect(splitTotal(0.0000004, [1e-7, 1e-7], places(0.0000004))).toEqual([2e-7, 2e-7]);
  });

  it('keeps rows the user cannot edit and spreads the rest', async () => {
    const m = grouped('even', {}, { editable: (row: GridRow<Rec>) => row.id !== 1, aggFunc: 'sum' } as Partial<CobaltGridColumn<Rec>>);
    // Group a holds 10 (fixed) and 20. A total of 50 leaves 40 for row 2.
    expect(m.api.engine.getState().visibleRows[0].kind).toBe('group');
    await edit(m, 0, '50');
    expect(data(m, 1).qty).toBe(10);
    expect(data(m, 2).qty).toBe(40);
  });

  it('refuses the whole edit when onBeforeCellChange refuses one row', async () => {
    const m = grouped('proportional', { onBeforeCellChange: ({ row, source }) => (source === 'spread' && row.id === 2 ? false : undefined) });
    await edit(m, 0, '60');
    expect(data(m, 1).qty).toBe(10);
    expect(data(m, 2).qty).toBe(20);
    expect(m.api.history.getUndoCount()).toBe(0);
  });

  it('keeps the editor open with the message when a validator blocks a row', async () => {
    const m = grouped('proportional', { invalidEdits: 'block' }, { validators: [(v: unknown) => (typeof v === 'number' && v < 25) || 'Too big'] });
    await edit(m, 0, '60');
    expect(data(m, 1).qty).toBe(10);
    expect(m.api.getEditingCell()).not.toBeNull();
  });

  it('spreads an average so that the average becomes the new value, and leaves blank cells alone', async () => {
    const rows: Rec[] = [
      { id: 1, name: 'Alice', qty: 10, team: 'a' },
      { id: 2, name: 'Bob', qty: 20, team: 'a' },
      { id: 3, name: 'Dan', qty: null, team: 'a' },
    ];
    const m = grouped('proportional', { rows }, { aggFunc: 'avg' });
    // Group a averages 15 over two rows. Make it 30: the two rows add to 60.
    await edit(m, 0, '30');
    expect(data(m, 1).qty).toBe(20);
    expect(data(m, 2).qty).toBe(40);
    expect(data(m, 3).qty).toBeNull();
    expect(m.api.history.getUndoCount()).toBe(1);
  });

  it('does not edit a count total', () => {
    const m = grouped('even', {}, { aggFunc: 'count' });
    expect(m.api.startEditing(0, 2)).toBe(false);
  });

  it('spreads the total of a tree parent over its leaf descendants', async () => {
    const rows: Rec[] = [
      { id: 1, name: 'Root', qty: 0, parent: null },
      { id: 2, name: 'A', qty: 10, parent: 1 },
      { id: 3, name: 'B', qty: 30, parent: 1 },
    ];
    const m = mount({
      columns: columns('proportional', { aggFunc: 'sum' }),
      rows,
      treeData: { enabled: true, idField: 'id', parentIdField: 'parent', aggregate: true, defaultExpanded: true },
    });
    const parentIndex = m.api.engine.getState().visibleRows.findIndex((r) => r.id === 1);
    expect(m.api.engine.getGroupRows(m.api.engine.getState().visibleRows[parentIndex]).map((r) => r.id)).toEqual([2, 3]);
    await edit(m, parentIndex, '80');
    expect(data(m, 2).qty).toBe(20);
    expect(data(m, 3).qty).toBe(60);
  });

  it('does not open an editor on a column without spreadGroupEdit, or on a read-only grid', () => {
    const plain = mount({ columns: [columns('even')[0], columns('even')[1], { ...columns('even')[2], spreadGroupEdit: undefined }], grouping: { columns: ['team'], expandedGroups: {}, defaultExpanded: false } });
    expect(plain.api.startEditing(0, 2)).toBe(false);
    const ro = grouped('even', { readOnly: true });
    expect(ro.api.startEditing(0, 2)).toBe(false);
  });

  it('opens on a double click in place of toggling, but the label cell still toggles', () => {
    const m = grouped('even');
    const cellAt = (ri: number, ci: number) => q(m.container, `.cg-body [data-ri="${ri}"] [data-ci="${ci}"]`) as HTMLElement;
    act(() => {
      cellAt(0, 2).dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
      window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
      cellAt(0, 2).dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }));
    });
    expect(m.api.getEditingCell()).toMatchObject({ rowIndex: 0, colIndex: 2 });
    expect(m.api.engine.getState().visibleRows.length).toBe(2);
  });
});

describe('edit ratings and progress in place (7.186)', () => {
  const columns: CobaltGridColumn<Rec>[] = [
    { key: 'name', title: 'Name', width: 120 },
    { key: 'stars', title: 'Stars', dataType: 'rating', width: 140, editable: true, editInPlace: true },
    { key: 'done', title: 'Done', dataType: 'progress', width: 160, editable: true, editInPlace: true },
  ];
  const rows: Rec[] = [
    { id: 1, name: 'A', stars: 2, done: 30 },
    { id: 2, name: 'B', stars: 4, done: 80 },
  ];
  const go = (props: Partial<Props> = {}) => mount({ columns, rows, ...props });
  const cellAt = (m: Mounted, ri: number, ci: number) => q(m.container, `.cg-body [data-ri="${ri}"] [data-ci="${ci}"]`) as HTMLElement;
  const mouse = (el: EventTarget, type: string, x = 0) => {
    act(() => {
      el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX: x }));
    });
  };

  it('sets a rating from a click on a star, as one undo step', () => {
    const onCellValueChanged = vi.fn();
    const m = go({ onCellValueChanged });
    mouse(q(cellAt(m, 0, 1), '[data-star="5"]') as HTMLElement, 'mousedown');
    expect(data(m, 1).stars).toBe(5);
    expect(onCellValueChanged).toHaveBeenCalledWith(expect.any(Array), 'edit');
    expect(m.api.history.getUndoCount()).toBe(1);
    act(() => m.api.undo());
    expect(data(m, 1).stars).toBe(2);
    expect(q(cellAt(m, 0, 1), '[role="slider"]')?.getAttribute('aria-valuenow')).toBe('2');
  });

  it('leaves cells alone without editInPlace or when not editable', () => {
    const plain = go({ columns: [columns[0], { ...columns[1], editInPlace: false }, columns[2]] });
    expect(q(cellAt(plain, 0, 1), '[data-star]')).toBeNull();
    const locked = go({ columns: [columns[0], { ...columns[1], editable: false }, columns[2]] });
    expect(q(cellAt(locked, 0, 1), '[data-star]')).toBeNull();
    const ro = go({ readOnly: true });
    expect(q(cellAt(ro, 0, 2), '[role="slider"]')).toBeNull();
  });

  it('draws the cells again when the grid turns read-only, and back', () => {
    const m = go();
    expect(q(cellAt(m, 0, 2), '[role="slider"]')).not.toBeNull();
    act(() => m.api.engine.setReadOnly(true));
    expect(q(cellAt(m, 0, 2), '[role="slider"]')).toBeNull();
    expect(q(cellAt(m, 0, 1), '[data-star]')).toBeNull();
    act(() => m.api.engine.setReadOnly(false));
    expect(q(cellAt(m, 0, 2), '[role="slider"]')).not.toBeNull();
  });

  it('respects onBeforeCellChange and valueSetter', () => {
    const refused = go({ onBeforeCellChange: () => false });
    mouse(q(cellAt(refused, 0, 1), '[data-star="5"]') as HTMLElement, 'mousedown');
    expect(data(refused, 1).stars).toBe(2);
    const setter = vi.fn((row: GridRow<Rec>, v: unknown) => ({ ...row.data, stars: Number(v) * 2 }));
    const m = go({ columns: [columns[0], { ...columns[1], valueSetter: setter }, columns[2]] });
    mouse(q(cellAt(m, 0, 1), '[data-star="3"]') as HTMLElement, 'mousedown');
    expect(setter).toHaveBeenCalled();
    expect(data(m, 1).stars).toBe(6);
  });

  it('sets progress from where a click lands, writing once on release', () => {
    const m = go();
    const bar = q(cellAt(m, 0, 2), '.cg-progress-edit') as HTMLElement;
    const track = q(bar, '.cg-progress-track') as HTMLElement;
    track.getBoundingClientRect = () => ({ left: 100, right: 200, width: 100, top: 0, bottom: 6, height: 6, x: 100, y: 0, toJSON: () => ({}) });
    mouse(bar, 'mousedown', 150);
    mouse(window, 'mousemove', 170);
    expect(data(m, 1).done).toBe(30);
    expect((q(bar, '.cg-progress-label') as HTMLElement).textContent).toBe('70%');
    mouse(window, 'mouseup', 170);
    expect(data(m, 1).done).toBe(70);
    expect(m.api.history.getUndoCount()).toBe(1);
  });

  it('puts the bar back when the write is refused', () => {
    const m = go({ onBeforeCellChange: () => false });
    const bar = q(cellAt(m, 0, 2), '.cg-progress-edit') as HTMLElement;
    (q(bar, '.cg-progress-track') as HTMLElement).getBoundingClientRect = () => ({ left: 0, right: 100, width: 100, top: 0, bottom: 6, height: 6, x: 0, y: 0, toJSON: () => ({}) });
    mouse(bar, 'mousedown', 90);
    mouse(window, 'mouseup', 90);
    expect(data(m, 1).done).toBe(30);
    expect((q(bar, '.cg-progress-label') as HTMLElement).textContent).toBe('30%');
  });

  it('takes keys on the active cell: digits for a rating, plus and minus for both', () => {
    const m = go();
    act(() => m.api.engine.setActiveCell({ rowIndex: 0, colIndex: 1 }));
    press(viewport(m), '4');
    expect(data(m, 1).stars).toBe(4);
    press(viewport(m), '-');
    expect(data(m, 1).stars).toBe(3);
    act(() => m.api.engine.setActiveCell({ rowIndex: 0, colIndex: 2 }));
    press(viewport(m), '+');
    expect(data(m, 1).done).toBe(40);
    press(viewport(m), '5');
    // A digit in a progress cell still opens the editor
    expect(m.api.getEditingCell()).not.toBeNull();
  });

  it('works out the value a key sets', () => {
    expect(inPlaceKeyValue({ dataType: 'rating', editInPlace: true }, 2, '0')).toBe(0);
    expect(inPlaceKeyValue({ dataType: 'rating', editInPlace: true }, 5, '+')).toBe(5);
    expect(inPlaceKeyValue({ dataType: 'progress', editInPlace: true, step: 25 }, 90, '+')).toBe(100);
    expect(inPlaceKeyValue({ dataType: 'progress', editInPlace: true }, 5, '-')).toBe(0);
    expect(inPlaceKeyValue({ dataType: 'progress', editInPlace: true }, 5, '7')).toBeUndefined();
    expect(inPlaceKeyValue({ dataType: 'rating' }, 2, '4')).toBeUndefined();
  });
});

describe('editorPlacement (7.187)', () => {
  const cols = (editorPlacement?: 'cell' | 'popup' | 'dialog'): CobaltGridColumn<Rec>[] => [{ ...COLUMNS[0], editorPlacement }, COLUMNS[1]];

  it('draws the editor in the cell by default', () => {
    const m = mount({ columns: cols() });
    act(() => {
      m.api.startEditing(0, 0);
    });
    expect(q(m.container, '.cg-cell-editing input.cg-cell-editor')).not.toBeNull();
    expect(q(document.body, '.cg-editor-pop')).toBeNull();
  });

  it('floats the editor in a pop-up and saves with Enter', async () => {
    const m = mount({ columns: cols('popup') });
    act(() => {
      m.api.startEditing(0, 0);
    });
    await settle();
    const input = q<HTMLInputElement>(document.body, '.cg-editor-pop input') as HTMLInputElement;
    expect(input).not.toBeNull();
    expect(q(m.container, '.cg-cell-editing input')).toBeNull();
    setValue(input, 'Zed');
    press(input, 'Enter');
    expect(data(m, 1).name).toBe('Zed');
    expect(q(document.body, '.cg-editor-pop')).toBeNull();
    expect(m.api.history.getUndoCount()).toBe(1);
  });

  it('cancels a pop-up editor with Escape', async () => {
    const m = mount({ columns: cols('popup') });
    act(() => {
      m.api.startEditing(0, 0);
    });
    await settle();
    const input = q<HTMLInputElement>(document.body, '.cg-editor-pop input') as HTMLInputElement;
    setValue(input, 'Zed');
    press(input, 'Escape');
    expect(data(m, 1).name).toBe('Alice');
    expect(m.api.getEditingCell()).toBeNull();
  });

  it('shows a modal dialog named for the column', async () => {
    const m = mount({ columns: cols('dialog') });
    act(() => {
      m.api.startEditing(1, 0);
    });
    await settle();
    const dialog = q(document.body, '[role="dialog"].cg-editor-dialog') as HTMLElement;
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(dialog.getAttribute('aria-label')).toBe('Name');
    const input = q<HTMLInputElement>(dialog, 'input') as HTMLInputElement;
    setValue(input, 'Robert');
    press(input, 'Enter');
    expect(data(m, 2).name).toBe('Robert');
    expect(q(document.body, '[role="dialog"]')).toBeNull();
  });

  it('keeps the checks: invalidEdits block holds the editor open', async () => {
    const m = mount({
      columns: [{ ...COLUMNS[0], editorPlacement: 'popup', validators: [(v) => (v === 'bad' ? 'No' : true)] }],
      invalidEdits: 'block',
    });
    act(() => {
      m.api.startEditing(0, 0);
    });
    await settle();
    const input = q<HTMLInputElement>(document.body, '.cg-editor-pop input') as HTMLInputElement;
    setValue(input, 'bad');
    press(input, 'Enter');
    expect(data(m, 1).name).toBe('Alice');
    expect(q(document.body, '.cg-editor-pop input')).not.toBeNull();
  });

  it('keeps editors in their cells in row editing', () => {
    const m = mount({ columns: cols('popup'), editMode: 'row' });
    act(() => {
      m.api.startEditing(0, 0);
    });
    expect(q(m.container, '.cg-cell-editing input')).not.toBeNull();
    expect(q(document.body, '.cg-editor-pop')).toBeNull();
  });
});

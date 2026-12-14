import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { CobaltGrid, type CobaltGridApi, type CobaltGridProps } from '../components/CobaltGrid.js';

type Rec = Record<string, unknown>;
type Props = CobaltGridProps<Rec>;

beforeAll(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

const live: Array<{ root: Root; container: HTMLDivElement }> = [];
afterEach(() => {
  for (const { root, container } of live.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
});

const COLUMNS = [{ key: 'name', title: 'Name', width: 120 }];
const rowsOf = (prefix: string, n: number): Rec[] => Array.from({ length: n }, (_, i) => ({ id: `${prefix}${i + 1}`, name: `${prefix}${i + 1}` }));

function mount(props: Partial<Props> = {}, prefix = 'r', n = 8) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  let api: CobaltGridApi<Rec> | null = null;
  act(() =>
    root.render(
      <CobaltGrid<Rec>
        rows={rowsOf(prefix, n)}
        columns={COLUMNS}
        getRowId={(d) => d.id as string}
        rowHeight={30}
        enableRowDrag
        {...props}
        onGridReady={(a) => (api = a)}
      />
    )
  );
  live.push({ root, container });
  return { container, api: () => api as CobaltGridApi<Rec> };
}

const order = (m: { api: () => CobaltGridApi<Rec> }) => m.api().engine.getState().rawRows.map((r) => r.id).join(',');
const row = (c: HTMLElement, ri: number) => c.querySelector<HTMLElement>(`.cg-body [data-ri="${ri}"]`) as HTMLElement;

interface Dt {
  data: Record<string, string>;
  effectAllowed: string;
  dropEffect: string;
  setData(k: string, v: string): void;
}
function fire(el: Element, type: string, dt: Dt, clientY = 1) {
  const ev = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(ev, 'dataTransfer', { value: dt });
  Object.defineProperty(ev, 'clientY', { value: clientY });
  Object.defineProperty(ev, 'clientX', { value: 0 });
  act(() => {
    el.dispatchEvent(ev);
  });
  return ev;
}
const newDt = (): Dt => ({ data: {}, effectAllowed: '', dropEffect: 'move', setData(k, v) { this.data[k] = v; } });
const handle = (c: HTMLElement, ri: number) => row(c, ri).querySelector('.cg-drag-handle') as HTMLElement;

/** clientY 1 is the lower half of a row with no layout, -1 the upper half */
const AFTER = 1;
const BEFORE = -1;

afterEach(() => vi.restoreAllMocks());

describe('row drag', () => {
  it('keeps the old drop when no new prop is used', () => {
    const m = mount();
    const dt = newDt();
    fire(handle(m.container, 0), 'dragstart', dt);
    fire(row(m.container, 3), 'dragover', dt, BEFORE);
    expect(row(m.container, 3).className).toContain('cg-row-drag-over');
    fire(row(m.container, 3), 'drop', dt, BEFORE);
    expect(order(m)).toBe('r2,r3,r4,r1,r5,r6,r7,r8');
  });

  it('asks onBeforeAction for a row move by drag and by key, and a no stops it', () => {
    const onBeforeAction = vi.fn(() => false);
    const m = mount({ onBeforeAction });
    const dt = newDt();
    fire(handle(m.container, 0), 'dragstart', dt);
    fire(row(m.container, 3), 'drop', dt, BEFORE);
    expect(onBeforeAction).toHaveBeenCalledWith({ action: 'rowMove', rowId: 'r1', targetRowId: 'r4' });
    expect(order(m)).toBe('r1,r2,r3,r4,r5,r6,r7,r8');
    onBeforeAction.mockClear();
    act(() => m.api().engine.setActiveCell({ rowIndex: 1, colIndex: 0 }));
    const vp = m.container.querySelector('.cg-viewport') as HTMLElement;
    act(() => {
      vp.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true, altKey: true, shiftKey: true }));
    });
    expect(onBeforeAction).toHaveBeenCalledWith({ action: 'rowMove', rowId: 'r2', targetRowId: 'r3' });
    expect(order(m)).toBe('r1,r2,r3,r4,r5,r6,r7,r8');
  });

  it('drags every selected row together and lands them after the target', () => {
    const onRowsMoved = vi.fn();
    const m = mount({ rowDragMultiple: true, onRowsMoved });
    act(() => m.api().engine.setSelectedRowIds(['r1', 'r3']));
    const dt = newDt();
    fire(handle(m.container, 0), 'dragstart', dt);
    expect(dt.data['text/plain']).toBe('r1\nr3');
    fire(row(m.container, 5), 'dragover', dt, AFTER);
    expect(row(m.container, 5).className).toContain('cg-row-drop-after');
    fire(row(m.container, 5), 'drop', dt, AFTER);
    expect(order(m)).toBe('r2,r4,r5,r6,r1,r3,r7,r8');
    expect(onRowsMoved).toHaveBeenCalledWith({ rowIds: ['r1', 'r3'], targetRowId: 'r6', position: 'after' });
  });

  it('is one undo step', () => {
    const m = mount({ rowDragMultiple: true });
    act(() => m.api().engine.setSelectedRowIds(['r1', 'r3']));
    const dt = newDt();
    fire(handle(m.container, 0), 'dragstart', dt);
    fire(row(m.container, 5), 'drop', dt, AFTER);
    act(() => m.api().undo());
    expect(order(m)).toBe('r1,r2,r3,r4,r5,r6,r7,r8');
    act(() => m.api().redo());
    expect(order(m)).toBe('r2,r4,r5,r6,r1,r3,r7,r8');
  });

  it('refuses a drop that canRowDrop refuses', () => {
    const canRowDrop = vi.fn(() => false);
    const m = mount({ canRowDrop });
    const dt = newDt();
    fire(handle(m.container, 0), 'dragstart', dt);
    const over = fire(row(m.container, 3), 'dragover', dt, AFTER);
    expect(over.defaultPrevented).toBe(false);
    fire(row(m.container, 3), 'drop', dt, AFTER);
    expect(order(m)).toBe('r1,r2,r3,r4,r5,r6,r7,r8');
    expect(canRowDrop).toHaveBeenCalledWith(expect.objectContaining({ rowIds: ['r1'], targetRowId: 'r4', position: 'after' }));
  });

  it('does not drag a locked row or drop on one', () => {
    const m = mount({ isRowLocked: (r) => r.id === 'r1' || r.id === 'r4' });
    expect(handle(m.container, 0)).toBeNull();
    const dt = newDt();
    fire(handle(m.container, 1), 'dragstart', dt);
    const over = fire(row(m.container, 3), 'dragover', dt, AFTER);
    expect(over.defaultPrevented).toBe(false);
  });

  it('drags from any part of the row with rowDragEntireRow, but not while it is edited', () => {
    const m = mount({ rowDragEntireRow: true });
    expect(row(m.container, 2).getAttribute('draggable')).toBe('true');
    expect(handle(m.container, 2).getAttribute('draggable')).toBe('false');
    const dt = newDt();
    fire(row(m.container, 2).querySelector('[data-ci]') as HTMLElement, 'dragstart', dt);
    fire(row(m.container, 4), 'drop', dt, AFTER);
    expect(order(m)).toBe('r1,r2,r4,r5,r3,r6,r7,r8');
  });
});

describe('a row drag handle column with no width', () => {
  it('takes no room, shows no edge and still drags from the whole row', () => {
    const m = mount({ rowDragEntireRow: true, rowDragColumn: { width: 0 } });
    const util = row(m.container, 0).querySelector('.cg-cell-util') as HTMLElement;
    expect(util.style.width).toMatch(/^0(px)?$/);
    expect(util.style.borderInlineEndWidth).toMatch(/^0(px)?$/);
    const head = m.container.querySelector('.cg-header .cg-cell-util') as HTMLElement;
    expect(head.style.borderInlineEndWidth).toMatch(/^0(px)?$/);
    expect(row(m.container, 0).getAttribute('draggable')).toBe('true');
    const dt = newDt();
    fire(row(m.container, 0), 'dragstart', dt);
    fire(row(m.container, 3), 'drop', dt, AFTER);
    expect(order(m)).toBe('r2,r3,r4,r1,r5,r6,r7,r8');
  });

  it('keeps the edge of a column that has a width', () => {
    const m = mount({ rowDragEntireRow: true, rowDragColumn: { width: 8 } });
    expect((row(m.container, 0).querySelector('.cg-cell-util') as HTMLElement).style.borderInlineEndWidth).toBe('');
  });
});

describe('row drag between grids', () => {
  function two(propsB: Partial<Props> = {}, propsA: Partial<Props> = {}) {
    const a = mount({ rowDragGroup: 'g', ...propsA }, 'a', 4);
    const b = mount({ rowDragGroup: 'g', ...propsB }, 'b', 3);
    return { a, b };
  }

  it('moves a row to the other grid, and removes it from the first when the drag ends', () => {
    const { a, b } = two();
    const dt = newDt();
    fire(handle(a.container, 1), 'dragstart', dt);
    fire(row(b.container, 0), 'dragover', dt, AFTER);
    fire(row(b.container, 0), 'drop', dt, AFTER);
    expect(order(b)).toBe('b1,a2,b2,b3');
    expect(order(a)).toBe('a1,a2,a3,a4');
    fire(handle(a.container, 1), 'dragend', dt);
    expect(order(a)).toBe('a1,a3,a4');
  });

  it('puts only the ids, and a marker with no data, in the drag data', () => {
    const { a } = two();
    const dt = newDt();
    fire(handle(a.container, 1), 'dragstart', dt);
    expect(Object.keys(dt.data)).toEqual(['text/plain', 'application/x-cobalt-rows']);
  });

  it('asks the receiving grid canRowDrop, and refuses a locked target', () => {
    const canRowDrop = vi.fn(() => false);
    const { a, b } = two({ canRowDrop });
    const dt = newDt();
    fire(handle(a.container, 1), 'dragstart', dt);
    expect(fire(row(b.container, 0), 'dragover', dt, AFTER).defaultPrevented).toBe(false);
    fire(row(b.container, 0), 'drop', dt, AFTER);
    expect(canRowDrop).toHaveBeenCalled();
    expect(order(b)).toBe('b1,b2,b3');
    const c = two({ isRowLocked: (r) => r.id === 'b1' });
    const dt2 = newDt();
    fire(handle(c.a.container, 1), 'dragstart', dt2);
    fire(row(c.b.container, 0), 'drop', dt2, AFTER);
    expect(order(c.b)).toBe('b1,b2,b3');
  });

  it('copies with the copy effect and gives a free id when it clashes', () => {
    const { a, b } = two({}, { rowDragMode: 'copy' });
    const dt = newDt();
    fire(handle(a.container, 0), 'dragstart', dt);
    expect(dt.effectAllowed).toBe('copy');
    // b1 is the id of its first row; give the dragged row the same id
    act(() => b.api().engine.replaceRowId('b1', 'a1'));
    fire(row(b.container, 1), 'drop', dt, BEFORE);
    fire(handle(a.container, 0), 'dragend', dt);
    expect(order(a)).toBe('a1,a2,a3,a4');
    expect(order(b)).toBe('a1,a1-copy,b2,b3');
  });

  it('lets onRowsReceived change or refuse the rows', () => {
    const onRowsReceived = vi.fn(() => false as const);
    const { a, b } = two({ onRowsReceived });
    const dt = newDt();
    fire(handle(a.container, 0), 'dragstart', dt);
    fire(row(b.container, 0), 'drop', dt, AFTER);
    expect(onRowsReceived).toHaveBeenCalledWith(expect.objectContaining({ sourceGridId: expect.any(String), mode: 'move', targetRowId: 'b1' }));
    expect(order(b)).toBe('b1,b2,b3');
  });

  it('ignores a grid in another group', () => {
    const { a, b } = two({ rowDragGroup: 'other' });
    const dt = newDt();
    fire(handle(a.container, 0), 'dragstart', dt);
    expect(fire(row(b.container, 0), 'dragover', dt, AFTER).defaultPrevented).toBe(false);
  });

  it('tells onRowsDragEnd when nothing took the rows', () => {
    const onRowsDragEnd = vi.fn();
    const a = mount({ onRowsDragEnd }, 'a', 3);
    const dt = newDt();
    dt.dropEffect = 'none';
    fire(handle(a.container, 1), 'dragstart', dt);
    fire(handle(a.container, 1), 'dragend', dt);
    expect(onRowsDragEnd).toHaveBeenCalledWith(expect.objectContaining({ dropEffect: 'none', rows: [expect.objectContaining({ id: 'a2' })] }));
  });
});

describe('moving rows from the keyboard', () => {
  function key(m: { container: HTMLElement }, k: string) {
    const vp = m.container.querySelector('.cg-viewport') as HTMLElement;
    act(() => {
      vp.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, altKey: true, shiftKey: true }));
    });
  }

  it('moves the active row with Alt + Shift + Down and Up, and keeps the focus on it', () => {
    const m = mount();
    act(() => m.api().engine.setActiveCell({ rowIndex: 1, colIndex: 0 }));
    key(m, 'ArrowDown');
    expect(order(m)).toBe('r1,r3,r2,r4,r5,r6,r7,r8');
    expect(m.api().engine.getState().activeCell?.rowIndex).toBe(2);
    key(m, 'ArrowUp');
    key(m, 'ArrowUp');
    expect(order(m)).toBe('r2,r1,r3,r4,r5,r6,r7,r8');
  });

  it('skips a locked row, refuses a locked one, and does nothing without enableRowDrag', () => {
    const m = mount({ isRowLocked: (r) => r.id === 'r3' || r.id === 'r6' });
    act(() => m.api().engine.setActiveCell({ rowIndex: 1, colIndex: 0 }));
    key(m, 'ArrowDown');
    expect(order(m)).toBe('r1,r3,r4,r2,r5,r6,r7,r8');
    act(() => m.api().engine.setActiveCell({ rowIndex: 5, colIndex: 0 }));
    key(m, 'ArrowUp');
    expect(order(m)).toBe('r1,r3,r4,r2,r5,r6,r7,r8');
    const off = mount({ enableRowDrag: false });
    act(() => off.api().engine.setActiveCell({ rowIndex: 1, colIndex: 0 }));
    key(off, 'ArrowDown');
    expect(order(off)).toBe('r1,r2,r3,r4,r5,r6,r7,r8');
  });

  it('moves every selected row with rowDragMultiple', () => {
    const m = mount({ rowDragMultiple: true });
    act(() => {
      m.api().engine.setSelectedRowIds(['r2', 'r3']);
      m.api().engine.setActiveCell({ rowIndex: 1, colIndex: 0 });
    });
    key(m, 'ArrowDown');
    expect(order(m)).toBe('r1,r4,r2,r3,r5,r6,r7,r8');
  });
});

describe('dropping into groups and tree parents', () => {
  const TEAM_ROWS = [
    { id: 'p1', name: 'p1', team: 'a' },
    { id: 'p2', name: 'p2', team: 'a' },
    { id: 'p3', name: 'p3', team: 'b' },
  ];
  const cols = [
    { key: 'name', title: 'Name', width: 120 },
    { key: 'team', title: 'Team', width: 100, editable: true },
  ];
  const teamOf = (m: { api: () => CobaltGridApi<Rec> }, id: string) => (m.api().engine.getRowById(id)?.data as Rec).team;

  function mountGrouped(props: Partial<Props> = {}) {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    let api: CobaltGridApi<Rec> | null = null;
    act(() =>
      root.render(
        <CobaltGrid<Rec>
          rows={TEAM_ROWS}
          columns={cols}
          getRowId={(d) => d.id as string}
          rowHeight={30}
          enableRowDrag
          rowDragInto
          grouping={{ columns: ['team'] }}
          {...props}
          onGridReady={(a) => (api = a)}
        />
      )
    );
    live.push({ root, container });
    return { container, api: () => api as CobaltGridApi<Rec> };
  }
  const groupRow = (c: HTMLElement, label: string) =>
    [...c.querySelectorAll<HTMLElement>('.cg-body .cg-row-group')].find((r) => r.textContent?.includes(label)) as HTMLElement;
  const dataHandle = (c: HTMLElement, name: string) =>
    [...c.querySelectorAll<HTMLElement>('.cg-body .cg-row:not(.cg-row-group)')].find((r) => r.textContent?.includes(name))?.querySelector('.cg-drag-handle') as HTMLElement;

  it('sets the grouped column when rows are dropped on another group, as one undo step', () => {
    const onBeforeCellChange = vi.fn(() => true as const);
    const onCellValueChanged = vi.fn();
    const m = mountGrouped({ rowDragMultiple: true, onBeforeCellChange, onCellValueChanged });
    act(() => m.api().engine.setSelectedRowIds(['p1', 'p2']));
    const dt = newDt();
    fire(dataHandle(m.container, 'p1'), 'dragstart', dt);
    fire(groupRow(m.container, 'b'), 'dragover', dt);
    expect(groupRow(m.container, 'b').className).toContain('cg-row-drop-inside');
    fire(groupRow(m.container, 'b'), 'drop', dt);
    expect(teamOf(m, 'p1')).toBe('b');
    expect(teamOf(m, 'p2')).toBe('b');
    expect(onBeforeCellChange).toHaveBeenCalledTimes(2);
    expect(onBeforeCellChange).toHaveBeenCalledWith(expect.objectContaining({ source: 'drag' }));
    expect(onCellValueChanged).toHaveBeenCalledWith(expect.any(Array), 'drag');
    act(() => m.api().undo());
    expect(teamOf(m, 'p1')).toBe('a');
    expect(teamOf(m, 'p2')).toBe('a');
  });

  it('refuses a drop into a group made by a function, and writes null for a blank group', () => {
    const m = mountGrouped({ columns: [cols[0], { ...cols[1], groupBy: (v: unknown) => v }] });
    const dt = newDt();
    fire(dataHandle(m.container, 'p1'), 'dragstart', dt);
    fire(groupRow(m.container, 'b'), 'drop', dt);
    expect(teamOf(m, 'p1')).toBe('a');
    const blank = mountGrouped({ rows: [...TEAM_ROWS, { id: 'p4', name: 'p4', team: null }] });
    const dt2 = newDt();
    fire(dataHandle(blank.container, 'p1'), 'dragstart', dt2);
    fire(groupRow(blank.container, '(Blank)'), 'drop', dt2);
    expect(teamOf(blank, 'p1')).toBeNull();
  });

  it('counts a drop into a group as done in request mode, without writing', () => {
    const onRowsMoved = vi.fn();
    const onRowsDragEnd = vi.fn();
    const onCellEditRequest = vi.fn();
    const m = mountGrouped({ onCellEditRequest, onRowsMoved, onRowsDragEnd });
    const dt = newDt();
    fire(dataHandle(m.container, 'p1'), 'dragstart', dt);
    fire(groupRow(m.container, 'b'), 'drop', dt);
    expect(onCellEditRequest).toHaveBeenCalledTimes(1);
    expect(onRowsMoved).toHaveBeenCalledTimes(1);
    expect(teamOf(m, 'p1')).toBe('a');
    fire(dataHandle(m.container, 'p1'), 'dragend', dt);
    expect(onRowsDragEnd).not.toHaveBeenCalled();
  });

  it('refuses the whole drop when the column cannot be edited or a callback refuses', () => {
    const m = mountGrouped({ columns: [cols[0], { ...cols[1], editable: false }] });
    const dt = newDt();
    fire(dataHandle(m.container, 'p1'), 'dragstart', dt);
    fire(groupRow(m.container, 'b'), 'drop', dt);
    expect(teamOf(m, 'p1')).toBe('a');
    const m2 = mountGrouped({ onBeforeCellChange: () => false });
    const dt2 = newDt();
    fire(dataHandle(m2.container, 'p1'), 'dragstart', dt2);
    fire(groupRow(m2.container, 'b'), 'drop', dt2);
    expect(teamOf(m2, 'p1')).toBe('a');
  });

  it('puts a row under a tree parent, and not under its own child', () => {
    const rows = [
      { id: 't1', name: 't1', parent: null },
      { id: 't2', name: 't2', parent: 't1' },
      { id: 't3', name: 't3', parent: null },
    ];
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    let api: CobaltGridApi<Rec> | null = null;
    act(() =>
      root.render(
        <CobaltGrid<Rec>
          rows={rows}
          columns={[
            { key: 'name', title: 'Name', width: 120 },
            { key: 'parent', title: 'Parent', width: 100, editable: true },
          ]}
          getRowId={(d) => d.id as string}
          rowHeight={30}
          enableRowDrag
          rowDragInto
          treeData={{ enabled: true, parentIdField: 'parent' }}
          onGridReady={(a) => (api = a)}
        />
      )
    );
    live.push({ root, container });
    const find = (name: string) => [...container.querySelectorAll<HTMLElement>('.cg-body .cg-row')].find((r) => r.textContent?.includes(name)) as HTMLElement;
    const parentOf = (id: string) => ((api as unknown as CobaltGridApi<Rec>).engine.getRowById(id)?.data as Rec).parent;
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const h = this.classList.contains('cg-row') ? 100 : 0;
      return { height: h, width: 0, top: 0, left: 0, right: 0, bottom: h, x: 0, y: 0, toJSON: () => ({}) } as DOMRect;
    });
    const dt = newDt();
    fire(find('t3').querySelector('.cg-drag-handle') as HTMLElement, 'dragstart', dt);
    fire(find('t1'), 'dragover', dt, 50);
    expect(find('t1').className).toContain('cg-row-drop-inside');
    fire(find('t1'), 'drop', dt, 50);
    expect(parentOf('t3')).toBe('t1');
    // t1 may not go under its own child
    const dt2 = newDt();
    fire(find('t1').querySelector('.cg-drag-handle') as HTMLElement, 'dragstart', dt2);
    fire(find('t2'), 'drop', dt2, 50);
    expect(parentOf('t1')).toBeNull();
  });
});

describe('dropping rows from another grid into a group or tree parent', () => {
  const cols = [{ key: 'name', title: 'Name', width: 120 }, { key: 'team', title: 'Team', width: 100, editable: true }];
  const teamRows = [
    { id: 'p1', name: 'p1', team: 'a' },
    { id: 'p2', name: 'p2', team: 'b' },
  ];
  function pair(target: Partial<Props>) {
    const src = mount({ rowDragGroup: 'g' }, 'a', 3);
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    let api: CobaltGridApi<Rec> | null = null;
    act(() =>
      root.render(
        <CobaltGrid<Rec>
          rows={teamRows}
          columns={cols}
          getRowId={(d) => d.id as string}
          rowHeight={30}
          enableRowDrag
          rowDragGroup="g"
          rowDragInto
          grouping={{ columns: ['team'] }}
          {...target}
          onGridReady={(a) => (api = a)}
        />
      )
    );
    live.push({ root, container });
    return { src, dst: { container, api: () => api as CobaltGridApi<Rec> } };
  }
  const groupRow = (c: HTMLElement, label: string) =>
    [...c.querySelectorAll<HTMLElement>('.cg-body .cg-row-group')].find((r) => r.textContent?.includes(label)) as HTMLElement;

  it('hands the group row and position inside to onRowsReceived', () => {
    const onRowsReceived = vi.fn(() => [] as never[]);
    const { src, dst } = pair({ onRowsReceived });
    const dt = newDt();
    fire(handle(src.container, 1), 'dragstart', dt);
    const target = groupRow(dst.container, 'b');
    expect(fire(target, 'dragover', dt, 1).defaultPrevented).toBe(true);
    fire(target, 'drop', dt, 1);
    expect(onRowsReceived).toHaveBeenCalledTimes(1);
    const params = (onRowsReceived.mock.calls[0] as unknown as [{ position: string; rows: Array<{ id: string }> }])[0];
    expect(params.position).toBe('inside');
    expect(params.rows.map((r) => r.id)).toEqual(['a2']);
    // An empty array means the app handled the drop and moves the data itself, so the source keeps its rows
    fire(handle(src.container, 1), 'dragend', dt);
    expect(order(src)).toBe('a1,a2,a3');
  });

  it('refuses an inside drop when onRowsReceived returns nothing, and adds and removes nothing', () => {
    const { src, dst } = pair({ onRowsReceived: () => undefined });
    const before = dst.api().engine.getState().rawRows.length;
    const dt = newDt();
    fire(handle(src.container, 1), 'dragstart', dt);
    fire(groupRow(dst.container, 'b'), 'drop', dt, 1);
    fire(handle(src.container, 1), 'dragend', dt);
    expect(dst.api().engine.getState().rawRows.length).toBe(before);
    expect(order(src)).toBe('a1,a2,a3');
  });

  it('adds the rows an inside drop returns, and the source removes its copies', () => {
    const { src, dst } = pair({ onRowsReceived: ({ rows }) => rows.map((r) => ({ ...r, data: { ...r.data, team: 'b' } })) });
    const before = dst.api().engine.getState().rawRows.length;
    const dt = newDt();
    fire(handle(src.container, 1), 'dragstart', dt);
    fire(groupRow(dst.container, 'b'), 'drop', dt, 1);
    fire(handle(src.container, 1), 'dragend', dt);
    expect(dst.api().engine.getState().rawRows.length).toBe(before + 1);
    expect(order(src)).toBe('a1,a3');
  });

  it('refuses an inside drop without onRowsReceived, and without rowDragInto', () => {
    const none = pair({});
    const dt = newDt();
    fire(handle(none.src.container, 1), 'dragstart', dt);
    expect(fire(groupRow(none.dst.container, 'b'), 'dragover', dt, 1).defaultPrevented).toBe(false);
    const off = pair({ onRowsReceived: () => [], rowDragInto: false });
    const dt2 = newDt();
    fire(handle(off.src.container, 1), 'dragstart', dt2);
    expect(fire(groupRow(off.dst.container, 'b'), 'dragover', dt2, 1).defaultPrevented).toBe(false);
  });

  it('asks canRowDrop with inside, and a no refuses the drop', () => {
    const canRowDrop = vi.fn(() => false);
    const onRowsReceived = vi.fn();
    const { src, dst } = pair({ canRowDrop, onRowsReceived });
    const dt = newDt();
    fire(handle(src.container, 0), 'dragstart', dt);
    fire(groupRow(dst.container, 'a'), 'drop', dt, 1);
    expect(canRowDrop).toHaveBeenCalledWith(expect.objectContaining({ position: 'inside' }));
    expect(onRowsReceived).not.toHaveBeenCalled();
  });
});

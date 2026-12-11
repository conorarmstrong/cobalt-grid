import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { CobaltGrid, type CobaltGridApi, type CobaltGridProps } from '../components/CobaltGrid.js';
import { createShortcutMatcher } from '../components/grid/shortcuts.js';

type Rec = Record<string, unknown>;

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

const COLUMNS = [
  { key: 'name', title: 'Name', width: 120, editable: true },
  { key: 'qty', title: 'Qty', dataType: 'number' as const, width: 100, editable: true },
  { key: 'team', title: 'Team', width: 100, editable: true },
];
const ROWS: Rec[] = Array.from({ length: 10 }, (_, i) => ({ id: i + 1, name: `n${i + 1}`, qty: i, team: 't' }));

function mount(props: Partial<CobaltGridProps<Rec>> = {}) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  let api: CobaltGridApi<Rec> | null = null;
  act(() =>
    root.render(
      <CobaltGrid<Rec> rows={ROWS} columns={COLUMNS} getRowId={(d) => d.id as number} rowHeight={30} enableFind {...props} onGridReady={(a) => (api = a)} />
    )
  );
  live.push({ root, container });
  const vp = container.querySelector('.cg-viewport') as HTMLElement;
  const press = (key: string, init: KeyboardEventInit = {}) => {
    const ev = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
    act(() => void vp.dispatchEvent(ev));
    return ev;
  };
  const active = () => api!.state.activeCell;
  act(() => api!.engine.setActiveCell({ rowIndex: 2, colIndex: 1 }));
  return { api: () => api as CobaltGridApi<Rec>, press, active, container };
}

describe('createShortcutMatcher', () => {
  it('reads combos with modifiers and aliases', () => {
    const m = createShortcutMatcher({ undo: 'Ctrl+Shift+U', redo: ['Esc', 'Space'], find: false });
    const e = (key: string, o: Partial<KeyboardEvent> = {}) => ({ key, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...o });
    expect(m.matches('undo', e('U', { metaKey: true, shiftKey: true }))).toBe(true);
    expect(m.matches('undo', e('u', { ctrlKey: true }))).toBe(false);
    expect(m.matches('redo', e('Escape'))).toBe(true);
    expect(m.matches('redo', e(' '))).toBe(true);
    expect(m.has('find')).toBe(true);
    expect(m.matches('find', e('f', { ctrlKey: true }))).toBe(false);
    expect(m.has('selectAll')).toBe(false);
  });
});

describe('keyboardShortcuts', () => {
  it('keeps the usual keys when it is not set', () => {
    const m = mount();
    m.press('a', { ctrlKey: true });
    expect(m.api().state.selectionRanges[0].end).toMatchObject({ rowIndex: 9, colIndex: 2 });
  });

  it('switches an action off', () => {
    const m = mount({ keyboardShortcuts: { selectAll: false } });
    const ev = m.press('a', { ctrlKey: true });
    expect(ev.defaultPrevented).toBe(false);
    expect(m.api().state.selectionRanges.length).toBeLessThanOrEqual(1);
    const r = m.api().state.selectionRanges[0];
    expect(r === undefined || r.end.rowIndex !== 9).toBe(true);
  });

  it('moves an action to another key', () => {
    const m = mount({ keyboardShortcuts: { selectAll: 'Alt+Shift+A' } });
    m.press('a', { ctrlKey: true });
    expect(m.api().state.selectionRanges[0]?.end.rowIndex).not.toBe(9);
    m.press('A', { altKey: true, shiftKey: true });
    expect(m.api().state.selectionRanges[0].end).toMatchObject({ rowIndex: 9, colIndex: 2 });
  });

  it('remaps undo', () => {
    const m = mount({ keyboardShortcuts: { undo: 'Ctrl+U' } });
    act(() => void m.api().commitCellEdit(1, 'name', 'X'));
    m.press('z', { ctrlKey: true });
    expect(m.api().state.visibleRows[0].data.name).toBe('X');
    m.press('u', { ctrlKey: true });
    expect(m.api().state.visibleRows[0].data.name).toBe('n1');
  });

  it('switches off clearing cells', () => {
    const m = mount({ keyboardShortcuts: { clearCells: false } });
    m.press('Delete');
    expect(m.api().state.visibleRows[2].data.qty).toBe(2);
  });

  it('opens find on another key', () => {
    const m = mount({ keyboardShortcuts: { find: 'Ctrl+K' } });
    m.press('f', { ctrlKey: true });
    expect(m.container.querySelector('.cg-find-bar')).toBeNull();
    m.press('k', { ctrlKey: true });
    expect(m.container.querySelector('.cg-find-bar')).not.toBeNull();
  });
});

describe('navigateToNextCell', () => {
  it('gets the key, the cell and where the grid would go', () => {
    const fn = vi.fn();
    const m = mount({ navigateToNextCell: fn });
    m.press('ArrowDown');
    const p = fn.mock.calls[0][0];
    expect(p.key).toBe('ArrowDown');
    expect(p.previousCell).toMatchObject({ rowIndex: 2, colIndex: 1 });
    expect(p.nextCell).toMatchObject({ rowIndex: 3, colIndex: 1 });
    expect(m.active()).toMatchObject({ rowIndex: 3, colIndex: 1 });
  });

  it('goes where the callback says', () => {
    const m = mount({ navigateToNextCell: ({ key }) => (key === 'ArrowDown' ? { rowIndex: 7, colIndex: 0 } : undefined) });
    m.press('ArrowDown');
    expect(m.active()).toMatchObject({ rowIndex: 7, colIndex: 0 });
    m.press('ArrowRight');
    expect(m.active()).toMatchObject({ rowIndex: 7, colIndex: 1 });
  });

  it('stays when it returns false', () => {
    const m = mount({ navigateToNextCell: () => false });
    m.press('ArrowUp');
    expect(m.active()).toMatchObject({ rowIndex: 2, colIndex: 1 });
  });

  it('rules Tab, and nextCell is null where focus would leave', () => {
    const calls: unknown[] = [];
    const m = mount({
      navigateToNextCell: ({ key, nextCell }) => {
        calls.push(nextCell);
        return key === 'Tab' ? { rowIndex: 0, colIndex: 0 } : undefined;
      },
    });
    m.press('Tab');
    expect(m.active()).toMatchObject({ rowIndex: 0, colIndex: 0 });
    act(() => m.api().engine.setActiveCell({ rowIndex: 9, colIndex: 2 }));
    const ev = m.press('Tab');
    expect(calls[calls.length - 1]).toBeNull();
    expect(m.active()).toMatchObject({ rowIndex: 0, colIndex: 0 });
    expect(ev.defaultPrevented).toBe(true);
  });

  it('Tab at the last cell leaves the grid with no callback answer', () => {
    const fn = vi.fn();
    const m = mount({ navigateToNextCell: fn });
    act(() => m.api().engine.setActiveCell({ rowIndex: 9, colIndex: 2 }));
    const ev = m.press('Tab');
    expect(fn.mock.calls[0][0].nextCell).toBeNull();
    expect(ev.defaultPrevented).toBe(false);
  });
});

describe('onBeforeAction', () => {
  const click = (el: Element) => act(() => void el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })));
  const head = (m: ReturnType<typeof mount>, key: string) => m.container.querySelector(`.cg-header-cell[data-col-key="${key}"]`) as HTMLElement;

  it('asks before a header click sorts, and can stop it', () => {
    const calls: unknown[] = [];
    let allow = false;
    const m = mount({
      columns: COLUMNS.map((c) => ({ ...c, sortable: true })),
      onBeforeAction: (p) => {
        calls.push(p);
        return allow;
      },
    });
    click(head(m, 'qty'));
    expect(calls[0]).toEqual({ action: 'sort', colKey: 'qty', multi: false });
    expect(m.api().state.sortModel).toEqual([]);
    allow = true;
    click(head(m, 'qty'));
    expect(m.api().state.sortModel).toHaveLength(1);
  });

  it('does not stop the API', () => {
    const fn = vi.fn(() => false);
    const m = mount({ onBeforeAction: fn });
    act(() => m.api().engine.toggleSort('qty'));
    act(() => m.api().engine.setColumnPinned('qty', 'left'));
    expect(m.api().state.sortModel).toHaveLength(1);
    expect(fn).not.toHaveBeenCalled();
  });

  it('asks before header keys move or resize a column, and can stop them', () => {
    const calls: Array<{ action: string }> = [];
    let allow = false;
    const m = mount({
      onBeforeAction: (p) => {
        calls.push(p);
        return allow;
      },
    });
    act(() => m.api().engine.setActiveCell({ rowIndex: 0, colIndex: 0 }));
    m.press('ArrowUp');
    const before = m.api().state.visibleColumns.map((c) => c.key);
    m.press('ArrowRight', { ctrlKey: true, shiftKey: true });
    m.press('ArrowRight', { altKey: true, shiftKey: true });
    expect(calls.map((c) => c.action)).toEqual(['columnMove', 'columnResize']);
    expect(m.api().state.visibleColumns.map((c) => c.key)).toEqual(before);
    allow = true;
    m.press('ArrowRight', { ctrlKey: true, shiftKey: true });
    expect(m.api().state.visibleColumns[1].key).toBe('name');
  });
});

describe('focusCellControls', () => {
  const renderCell = (p: { column: { key: string }; rowIndex: number; formattedValue: string }) =>
    p.column.key === 'team' ? <button type="button" data-testid={`b${p.rowIndex}`}>Open</button> : p.formattedValue;
  const cols = COLUMNS.map((c) => (c.key === 'team' ? { ...c, editable: false } : c));

  it('does nothing extra when it is not set', () => {
    const m = mount({ columns: cols, renderCell: renderCell as never });
    act(() => m.api().engine.setActiveCell({ rowIndex: 2, colIndex: 2 }));
    m.press('Enter');
    expect(document.activeElement?.tagName).not.toBe('BUTTON');
    expect(m.active()).toMatchObject({ rowIndex: 3, colIndex: 2 });
  });

  it('Enter focuses the button and Escape gives focus back', () => {
    const m = mount({ columns: cols, renderCell: renderCell as never, focusCellControls: true });
    act(() => m.api().engine.setActiveCell({ rowIndex: 2, colIndex: 2 }));
    m.press('Enter');
    const btn = document.activeElement as HTMLElement;
    expect(btn.dataset.testid).toBe('b2');
    expect(m.active()).toMatchObject({ rowIndex: 2, colIndex: 2 });
    const ev = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    act(() => void btn.dispatchEvent(ev));
    expect(document.activeElement).toBe(m.container.querySelector('.cg-viewport'));
  });

  it('an editable cell still opens its editor', () => {
    const m = mount({ columns: COLUMNS.map((c) => ({ ...c, editable: true })), renderCell: renderCell as never, focusCellControls: true });
    act(() => m.api().engine.setActiveCell({ rowIndex: 2, colIndex: 2 }));
    m.press('Enter');
    expect(document.activeElement?.tagName).not.toBe('BUTTON');
    expect(m.container.querySelector('.cg-cell-editor, .cg-editor, input.cg-input')).not.toBeNull();
  });
});

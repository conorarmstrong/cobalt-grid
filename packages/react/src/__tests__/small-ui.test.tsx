import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { CobaltGrid, type CobaltGridApi, type CobaltGridProps } from '../components/CobaltGrid.js';
import type { CobaltGridColumn } from '../components/grid/GridRow.js';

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
  vi.restoreAllMocks();
});

const COLUMNS: CobaltGridColumn<Rec>[] = [
  { key: 'name', title: 'Name', width: 120 },
  { key: 'done', title: 'Done', dataType: 'boolean', width: 80, editable: (row) => row.data.id !== 3, headerCheckAll: true },
  { key: 'qty', title: 'Qty', dataType: 'number', width: 100, copyButton: true },
];

const rows = (): Rec[] =>
  ['Alice', 'Bob', 'Carol', 'Dan'].map((name, i) => ({ id: i + 1, name, done: i === 0, qty: (i + 1) * 1000 }));

function mount(props: Partial<Props> = {}) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  let api: CobaltGridApi<Rec> | null = null;
  act(() =>
    root.render(
      <CobaltGrid<Rec>
        rows={rows()}
        columns={COLUMNS}
        getRowId={(d) => d.id as number}
        {...props}
        onGridReady={(a) => {
          api = a;
        }}
      />
    )
  );
  live.push({ root, container });
  return { container, api: () => api as CobaltGridApi<Rec> };
}

const typeInto = (input: HTMLInputElement, value: string) =>
  act(() => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    set.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
const click = (el: Element) => act(() => void el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })));
const done = (m: ReturnType<typeof mount>) => m.api().engine.getState().processedRows.map((r) => (r.data as Rec).done);

describe('clear buttons', () => {
  it('empties the quick search', () => {
    const m = mount();
    const input = m.container.querySelector('.cg-search-input') as HTMLInputElement;
    expect(m.container.querySelector('.cg-search .cg-clear-btn')).toBeNull();
    typeInto(input, 'bo');
    expect(m.api().engine.getState().quickSearch).toBe('bo');
    const btn = m.container.querySelector('.cg-search .cg-clear-btn') as HTMLButtonElement;
    expect(btn.getAttribute('aria-label')).toBe('Clear text');
    click(btn);
    expect(m.api().engine.getState().quickSearch).toBe('');
    expect(input.value).toBe('');
    expect(m.container.querySelector('.cg-search .cg-clear-btn')).toBeNull();
  });

  it('empties a floating filter and removes the filter', () => {
    const m = mount({ showFloatingFilters: true });
    const input = m.container.querySelector('.cg-floating-filter-input') as HTMLInputElement;
    typeInto(input, 'ali');
    expect(m.api().engine.getState().filters).toHaveLength(1);
    click(m.container.querySelector('.cg-floating-filter-cell .cg-clear-btn')!);
    expect(m.api().engine.getState().filters).toHaveLength(0);
    expect(input.value).toBe('');
  });

  it('uses localeText for the name', () => {
    const m = mount({ localeText: { clearInput: 'Vider' } });
    typeInto(m.container.querySelector('.cg-search-input') as HTMLInputElement, 'x');
    expect(m.container.querySelector('.cg-search .cg-clear-btn')!.getAttribute('aria-label')).toBe('Vider');
  });
});

describe('check-all box', () => {
  const box = (m: ReturnType<typeof mount>) => m.container.querySelector('.cg-header-check') as HTMLInputElement;

  it('shows mixed, then checks every editable filtered row in one undo step', () => {
    const onBefore = vi.fn();
    const m = mount({ onBeforeCellChange: onBefore });
    expect(box(m).getAttribute('aria-checked')).toBe('mixed');
    click(box(m));
    // Carol (id 3) is read-only and stays unchecked
    expect(done(m)).toEqual([true, true, false, true]);
    expect(onBefore).toHaveBeenCalledTimes(2);
    expect(onBefore.mock.calls[0][0].source).toBe('toggle');
    expect(box(m).getAttribute('aria-checked')).toBe('true');
    click(box(m));
    expect(done(m)).toEqual([false, false, false, false]);
    act(() => m.api().undo?.());
    expect(done(m)).toEqual([true, true, false, true]);
  });

  it('leaves out rows a filter hides and rows onBeforeCellChange refuses', () => {
    const m = mount({ onBeforeCellChange: ({ row }) => (row.id === 2 ? false : undefined) });
    act(() => m.api().engine.setQuickSearch('an'));
    click(box(m));
    expect(m.api().engine.getRowById(4)!.data.done).toBe(true);
    expect(m.api().engine.getRowById(2)!.data.done).toBe(false);
    expect(m.api().engine.getRowById(3)!.data.done).toBe(false);
  });

  it('asks onBeforeAction first and stops when it says no', () => {
    const onBeforeAction = vi.fn(() => false);
    const m = mount({ onBeforeAction });
    click(box(m));
    expect(onBeforeAction).toHaveBeenCalledWith({ action: 'checkAll', colKey: 'done', checked: true });
    expect(done(m)).toEqual([true, false, false, false]);
  });

  it('holds its edits with holdEdits', () => {
    const m = mount({ holdEdits: true });
    click(box(m));
    expect(m.api().getHeldEdits()).toHaveLength(2);
  });

  it('sends one request with onCellEditRequest and leaves the data alone', () => {
    const onCellEditRequest = vi.fn();
    const m = mount({ onCellEditRequest });
    click(box(m));
    expect(onCellEditRequest).toHaveBeenCalledTimes(1);
    expect(onCellEditRequest.mock.calls[0][0].changes).toHaveLength(2);
    expect(done(m)).toEqual([true, false, false, false]);
  });

  it('is absent without the option', () => {
    const m = mount({ columns: COLUMNS.map((c) => ({ ...c, headerCheckAll: false })) });
    expect(box(m)).toBeNull();
  });
});

describe('column highlight', () => {
  it('marks one column in the DOM and clears it on leave', () => {
    const m = mount({ highlightHoveredColumn: true });
    const cell = m.container.querySelector('.cg-body [data-ri="1"] [data-ci="2"]')!;
    act(() => void cell.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })));
    const marked = Array.from(m.container.querySelectorAll('.cg-col-hover'));
    expect(marked.length).toBeGreaterThan(4);
    expect(marked.every((el) => el.getAttribute('aria-colindex') === '3')).toBe(true);
    expect(marked.some((el) => el.classList.contains('cg-header-cell'))).toBe(true);
    act(() => void m.container.firstElementChild!.dispatchEvent(new MouseEvent('mouseleave')));
    expect(m.container.querySelectorAll('.cg-col-hover')).toHaveLength(0);
  });

  it('does nothing by default', () => {
    const m = mount();
    act(() => void m.container.querySelector('.cg-body [data-ci="2"]')!.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })));
    expect(m.container.querySelectorAll('.cg-col-hover')).toHaveLength(0);
  });
});

describe('copy button', () => {
  it('writes the cell through the copy path', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    const m = mount({ processCopyValue: ({ value }) => (typeof value === 'number' ? value + 1 : value) });
    const btn = m.container.querySelector('.cg-body [data-ri="1"] .cg-copy-btn') as HTMLButtonElement;
    expect(btn.getAttribute('aria-label')).toBe('Copy cell: Qty');
    await act(async () => void btn.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    expect(writeText).toHaveBeenCalledWith('2001');
  });

  it('is not drawn on a button column', () => {
    const m = mount({
      columns: [...COLUMNS, { key: 'go', title: 'Go', dataType: 'button', copyButton: true } as CobaltGridColumn<Rec>],
    });
    expect(m.container.querySelector('.cg-body [data-ci="3"] .cg-copy-btn')).toBeNull();
  });

  it('respects onBeforeCopy and is absent on other columns', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    const m = mount({ onBeforeCopy: () => false });
    await act(async () => void (m.container.querySelector('.cg-copy-btn') as HTMLElement).click());
    expect(writeText).not.toHaveBeenCalled();
    expect(m.container.querySelector('.cg-body [data-ci="0"] .cg-copy-btn')).toBeNull();
  });
});

describe('panels, keys, tooltips and drag select', () => {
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
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  const COLUMNS = [
    { key: 'a', title: 'Alpha', width: 120 },
    { key: 'b', title: 'Beta', width: 100, lockVisible: true },
    { key: 'c', title: 'Gamma', width: 100, groupable: false, lockPosition: true },
    { key: 'd', title: 'Delta', width: 100 },
  ];
  const ROWS: Rec[] = Array.from({ length: 6 }, (_, i) => ({ id: i + 1, a: `a${i}`, b: `b${i}`, c: `c${i}`, d: `d${i}` }));

  function mount(props: Partial<CobaltGridProps<Rec>> = {}) {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    let api: CobaltGridApi<Rec> | null = null;
    act(() =>
      root.render(
        <CobaltGrid<Rec> rows={ROWS} columns={COLUMNS} getRowId={(d) => d.id as number} rowHeight={30} {...props} onGridReady={(a) => (api = a)} />
      )
    );
    live.push({ root, container });
    const vp = container.querySelector('.cg-viewport') as HTMLElement;
    const press = (key: string, init: KeyboardEventInit = {}) => {
      const ev = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
      act(() => void vp.dispatchEvent(ev));
      return ev;
    };
    return { api: () => api as CobaltGridApi<Rec>, press, container };
  }
  const click = (el: Element | null) => act(() => void (el as HTMLElement).click());

  describe('columns panel honours the column locks', () => {
    const open = (props: Partial<CobaltGridProps<Rec>> = {}) => mount({ sideBar: { open: 'columns' }, ...props });

    it('disables hide, group and move where the column is locked', () => {
      const m = open();
      const panel = m.container.querySelector('.cg-sidebar-panel') as HTMLElement;
      expect((panel.querySelector('input[aria-label="Beta"]') as HTMLInputElement).disabled).toBe(true);
      expect((panel.querySelector('input[aria-label="Alpha"]') as HTMLInputElement).disabled).toBe(false);
      expect((panel.querySelector('button[aria-label^="Group by: Gamma"]') as HTMLButtonElement).disabled).toBe(true);
      const moves = Array.from(panel.querySelectorAll<HTMLButtonElement>('button[aria-label$=": Gamma"]')).filter((b) => /move/i.test(b.title));
      expect(moves).toHaveLength(2);
      expect(moves.every((b) => b.disabled)).toBe(true);
    });

    it('hide all leaves a locked column visible', () => {
      const m = open();
      const hideAll = Array.from(m.container.querySelectorAll('.cg-columns-actions button')).find((b) => /hide all/i.test(b.textContent ?? ''));
      click(hideAll ?? null);
      const hidden = m.api().state.hiddenColumns;
      expect(hidden.has('b')).toBe(false);
      expect(hidden.has('d')).toBe(true);
    });

    it('goes through onBeforeAction', () => {
      const calls: unknown[] = [];
      const m = open({ onBeforeAction: (p) => void calls.push(p) });
      click(m.container.querySelector('.cg-sidebar-panel input[aria-label="Delta"]'));
      expect(calls).toContainEqual({ action: 'columnVisibility', colKey: 'd', visible: false });
      const stopped = open({ onBeforeAction: () => false });
      click(stopped.container.querySelector('.cg-sidebar-panel input[aria-label="Delta"]'));
      expect(stopped.api().state.hiddenColumns.has('d')).toBe(false);
    });

    it('asks per column for Hide all and leaves out the ones refused', () => {
      const calls: Array<{ colKey?: string }> = [];
      const m = open({ onBeforeAction: (p) => { calls.push(p as { colKey?: string }); return (p as { colKey?: string }).colKey === 'a' ? false : undefined; } });
      const hideAll = Array.from(m.container.querySelectorAll('.cg-columns-actions button')).find((b) => /hide all/i.test(b.textContent ?? ''));
      click(hideAll ?? null);
      expect(calls.map((c) => c.colKey)).toContain('d');
      const hidden = m.api().state.hiddenColumns;
      expect(hidden.has('a')).toBe(false);
      expect(hidden.has('d')).toBe(true);
    });
  });

  describe('Clear filters', () => {
    it('asks onBeforeAction from the toolbar chip', () => {
      const m = mount({ onBeforeAction: () => false });
      act(() => m.api().engine.setColumnFilter({ colKey: 'a', type: 'text', op: 'contains', value: 'a' } as never));
      expect(m.api().state.filters).toHaveLength(1);
      click(m.container.querySelector('.cg-btn-chip'));
      expect(m.api().state.filters).toHaveLength(1);
    });
  });

  describe('autosize asks onBeforeAction', () => {
    it('asks per column from the resize handle double click', () => {
      const calls: unknown[] = [];
      const m = mount({ onBeforeAction: (p) => void calls.push(p) });
      const handle = m.container.querySelector('.cg-header-cell[data-col-key="a"] .cg-resize-handle') as HTMLElement;
      act(() => void handle.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })));
      expect(calls).toEqual([{ action: 'columnResize', colKey: 'a' }]);
    });
  });

  describe('keys', () => {
    it('Alt+Shift+Down does not open the column menu', () => {
      const m = mount({ enableRowDrag: true });
      act(() => m.api().engine.setActiveCell({ rowIndex: 5, colIndex: 1 }));
      m.press('ArrowDown', { altKey: true, shiftKey: true });
      expect(document.querySelector('.cg-menu')).toBeNull();
      const plain = mount();
      act(() => plain.api().engine.setActiveCell({ rowIndex: 1, colIndex: 1 }));
      plain.press('ArrowDown', { altKey: true, shiftKey: true });
      expect(document.querySelector('.cg-menu')).toBeNull();
    });

    it('a switched off columnMenu key is off in the header too', () => {
      const m = mount({ keyboardShortcuts: { columnMenu: false } });
      act(() => m.api().engine.setActiveCell({ rowIndex: 0, colIndex: 0 }));
      m.press('ArrowUp');
      m.press('ArrowDown', { altKey: true });
      expect(document.querySelector('.cg-menu')).toBeNull();
      const on = mount();
      act(() => on.api().engine.setActiveCell({ rowIndex: 0, colIndex: 0 }));
      on.press('ArrowUp');
      on.press('ArrowDown', { altKey: true });
      expect(document.querySelector('.cg-menu, [role="dialog"]')).not.toBeNull();
    });

    it('says nothing when a blocked resize changed nothing', () => {
      const m = mount({ onBeforeAction: () => false });
      act(() => m.api().engine.setActiveCell({ rowIndex: 0, colIndex: 0 }));
      m.press('ArrowUp');
      m.press('ArrowRight', { altKey: true, shiftKey: true });
      expect(m.container.querySelector('[aria-live="polite"]')?.textContent ?? '').not.toMatch(/resiz/i);
    });
  });

  describe('full screen', () => {
    it('does nothing when it is not enabled', () => {
      const request = vi.fn(() => Promise.resolve());
      (HTMLElement.prototype as unknown as { requestFullscreen: unknown }).requestFullscreen = request;
      const m = mount();
      act(() => m.api().setFullScreen(true));
      expect(request).not.toHaveBeenCalled();
      expect(m.container.querySelector('.cg-fullscreen')).toBeNull();
      delete (HTMLElement.prototype as unknown as { requestFullscreen?: unknown }).requestFullscreen;
    });
  });

  describe('tooltips keep aria-describedby', () => {
    it('puts the cell its own value back', () => {
      vi.useFakeTimers();
      const m = mount({ tooltips: { showDelay: 0 } });
      const head = m.container.querySelector('.cg-header-cell') as HTMLElement;
      head.setAttribute('aria-describedby', 'mine');
      act(() => void head.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })));
      act(() => void vi.advanceTimersByTime(10));
      expect(head.getAttribute('aria-describedby')).toContain('mine');
      act(() => void head.dispatchEvent(new MouseEvent('mouseout', { bubbles: true })));
      expect(head.getAttribute('aria-describedby')).toBe('mine');
    });
  });

  describe('header component', () => {
    it('a click on its own button does not also sort', () => {
      const m = mount({
        columns: [{ key: 'a', title: 'A', width: 160, headerComponent: () => <button type="button" className="inner">go</button> }, COLUMNS[1]],
      });
      click(m.container.querySelector('.cg-header-cell .inner'));
      expect(m.api().state.sortModel).toHaveLength(0);
      click(m.container.querySelector('.cg-header-cell[data-col-key="b"]'));
      expect(m.api().state.sortModel).toHaveLength(1);
    });
  });

  describe('drag select', () => {
    it('still ends on mouseup after the rows change in the middle of the drag', () => {
      const m = mount();
      const cell = (ri: number, ci: number) => m.container.querySelector(`.cg-body [data-ri="${ri}"] [data-ci="${ci}"]`) as Element;
      act(() => void cell(0, 0).dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 })));
      // A live feed or a sort replaces the rows while the button is down
      act(() => m.api().engine.setSortModel([{ colKey: 'a', direction: 'desc' }]));
      act(() => void window.dispatchEvent(new MouseEvent('mouseup')));
      act(() => void cell(3, 2).dispatchEvent(new MouseEvent('mouseover', { bubbles: true })));
      const range = m.api().state.selectionRanges[0];
      expect(range.end).toEqual(range.start);
    });
  });

  describe('aria-activedescendant', () => {
    it('only points at a cell that is drawn', () => {
      const rows = Array.from({ length: 500 }, (_, i) => ({ id: i + 1, a: `a${i}`, b: `b${i}`, c: `c${i}`, d: `d${i}` }));
      const m = mount({ rows });
      const vp = m.container.querySelector('.cg-viewport') as HTMLElement;
      act(() => m.api().engine.setActiveCell({ rowIndex: 0, colIndex: 0 }));
      const id = vp.getAttribute('aria-activedescendant');
      expect(id).toBeTruthy();
      expect(document.getElementById(id as string)).not.toBeNull();
      vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => (cb(0), 0));
      act(() => {
        vp.scrollTop = 12000;
        vp.dispatchEvent(new Event('scroll', { bubbles: true }));
      });
      vi.unstubAllGlobals();
      const after = vp.getAttribute('aria-activedescendant');
      if (process.env.CG_RENDERER_BODY === 'dom') {
        // The shared body keeps the active row drawn, off screen, so the id stays and points at a cell that is there
        expect(m.container.querySelector('.cg-body [data-ri="0"]')).not.toBeNull();
        expect(after).toBe(id);
        expect(document.getElementById(after as string)).not.toBeNull();
      } else {
        expect(m.container.querySelector('.cg-body [data-ri="0"]')).toBeNull();
        expect(after).toBeNull();
      }
    });
  });
});

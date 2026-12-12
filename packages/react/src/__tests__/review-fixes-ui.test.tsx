import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { CobaltGrid, type CobaltGridApi, type CobaltGridProps } from '../components/CobaltGrid.js';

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
  const open = (props: Partial<CobaltGridProps<Rec>> = {}) => mount({ sideBar: { defaultOpen: 'columns' }, ...props });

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
    expect(m.container.querySelector('.cg-body [data-ri="0"]')).toBeNull();
    expect(vp.hasAttribute('aria-activedescendant')).toBe(false);
  });
});

import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { CobaltGrid, type CobaltGridApi, type CobaltGridProps } from '../components/CobaltGrid.js';
import { columnsPart } from '../components/lazyParts.js';
import { GridEngine } from '@cobalt-grid/core';
import { pinnedOverflow } from '../components/grid/pinnedAreas.js';
import { computeColumnLayout, spanAwareStart } from '../components/grid/layout.js';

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

function mount(props: Partial<Props> = {}) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  let api: CobaltGridApi<Rec> | null = null;
  let current = props;
  const render = () =>
    root.render(
      <CobaltGrid<Rec>
        rows={[{ id: 1 }, { id: 2 }]}
        columns={[{ key: 'a', title: 'A', width: 100 }]}
        getRowId={(d) => d.id as number}
        rowHeight={40}
        {...current}
        onGridReady={(a) => (api = a)}
      />
    );
  act(render);
  live.push({ root, container });
  return {
    container,
    api: () => api as CobaltGridApi<Rec>,
    rerender: (next: Partial<Props>) => {
      current = { ...current, ...next };
      act(render);
    },
  };
}

describe('spanAwareStart', () => {
  const spans: Record<string, { colSpan: number; covered: boolean }> = {
    '0:2': { colSpan: 4, covered: false },
    '0:3': { colSpan: 1, covered: true },
    '0:4': { colSpan: 1, covered: true },
    '0:5': { colSpan: 1, covered: true },
  };
  const get = (r: number, c: number) => spans[`${r}:${c}`];
  it('reaches back to an anchor whose span enters the range', () => {
    expect(spanAwareStart(4, 0, 0, 4, get)).toBe(2);
    expect(spanAwareStart(5, 0, 0, 4, get)).toBe(2);
  });
  it('keeps the start when the span ends before it', () => {
    expect(spanAwareStart(6, 0, 0, 4, get)).toBe(6);
    expect(spanAwareStart(4, 0, 1, 4, get)).toBe(4);
  });
  it('does not look back past the floor', () => {
    expect(spanAwareStart(4, 3, 0, 4, get)).toBe(4);
  });
});

describe('column virtualisation with cell spans', () => {
  const wide = Array.from({ length: 60 }, (_, i) => ({
    key: `c${i}`,
    title: `C${i}`,
    width: 100,
    colSpan: i === 10 ? () => 6 : undefined,
  }));
  const rows = [{ id: 1 }, { id: 2 }];
  const cells = (c: HTMLElement) => Array.from(c.querySelectorAll('.cg-body [data-ri="0"] [data-ci]')).map((e) => Number((e as HTMLElement).dataset.ci));

  it('stays on: far fewer than all columns are drawn', () => {
    const m = mount({ columns: wide, rows, columnOverscan: 0 });
    expect(cells(m.container).length).toBeLessThan(40);
  });

  it('draws a spanning cell whose anchor is scrolled off to the left', async () => {
    const m = mount({ columns: wide, rows, columnOverscan: 0 });
    const vp = m.container.querySelector('.cg-viewport') as HTMLElement;
    await act(async () => {
      vp.scrollLeft = 1250;
      vp.dispatchEvent(new Event('scroll'));
      await new Promise((r) => setTimeout(r, 50));
    });
    const drawn = cells(m.container);
    expect(drawn).toContain(10);
    expect(drawn).not.toContain(11);
    const anchor = m.container.querySelector('.cg-body [data-ri="0"] [data-ci="10"]') as HTMLElement;
    expect(anchor.style.width).toBe('600px');
  });
});

// ---------- 7.205 user columns ----------

const colKeys = (c: HTMLElement) => Array.from(c.querySelectorAll('.cg-header-cell[data-col-key]')).map((e) => (e as HTMLElement).dataset.colKey);
const tick = () => act(async () => { await new Promise((r) => setTimeout(r, 50)); });

describe('user columns', () => {
  const cols = [
    { key: 'a', title: 'A', width: 100 },
    { key: 'b', title: 'B', width: 100 },
  ];
  const data = [{ id: 1, a: 'x', b: 'y' }];

  it('api methods add, duplicate and remove, tell the app and undo', async () => {
    const onColumnsEdited = vi.fn();
    const m = mount({ columns: cols, rows: data, onColumnsEdited });
    let key = '';
    await act(async () => {
      key = await m.api().addColumn({ title: 'New', dataType: 'number', after: 'a' });
    });
    expect(colKeys(m.container)).toEqual(['a', key, 'b']);
    let copy: string | null = null;
    await act(async () => {
      copy = await m.api().duplicateColumn('b');
    });
    expect(colKeys(m.container)).toEqual(['a', key, 'b', copy]);
    await act(async () => {
      await m.api().removeColumn('a');
    });
    expect(colKeys(m.container)).toEqual([key, 'b', copy]);
    expect(onColumnsEdited.mock.calls.map((c) => c[0])).toEqual([
      { kind: 'added', colKey: key },
      { kind: 'duplicated', colKey: copy, copyOf: 'b' },
      { kind: 'removed', colKey: 'a' },
    ]);
    act(() => m.api().undo());
    expect(colKeys(m.container)).toEqual(['a', key, 'b', copy]);
    expect(m.api().engine.serializeState().columnEdits?.added.map((s) => s.key)).toEqual([key, copy]);
  });

  it('still reports an edit made through the engine before the columns part has loaded', async () => {
    const onColumnsEdited = vi.fn();
    const m = mount({ columns: cols, rows: data, onColumnsEdited });
    const get = vi.spyOn(columnsPart, 'get').mockReturnValue(undefined);
    act(() => m.api().engine.setColumnEdits({ added: [], removed: ["a"] } as never));
    get.mockRestore();
    await act(async () => {
      await columnsPart.load();
    });
    expect(onColumnsEdited).toHaveBeenCalledWith({ kind: 'removed', colKey: 'a' });
  });

  it('the column menu has the entries only with userColumns', async () => {
    const open = async (m: ReturnType<typeof mount>) => {
      const h = m.container.querySelector('.cg-header-cell[data-col-key="a"]') as HTMLElement;
      act(() => {
        h.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 10, clientY: 10 }));
      });
      await tick();
    };
    const items = () => Array.from(document.querySelectorAll('[role="menuitem"]')).map((n) => n.textContent);
    const off = mount({ columns: cols, rows: data });
    await open(off);
    expect(items()).not.toContain('Duplicate column');
    act(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    const on = mount({ columns: cols, rows: data, userColumns: true });
    await open(on);
    expect(items()).toEqual(expect.arrayContaining(['Add column', 'Duplicate column', 'Remove column']));
    const dup = Array.from(document.querySelectorAll<HTMLElement>('[role="menuitem"]')).find((n) => n.textContent === 'Duplicate column')!;
    act(() => dup.click());
    await tick();
    expect(colKeys(on.container)).toEqual(['a', 'a_copy1', 'b']);
  });
});

// ---------- 7.211 responsive columns ----------

describe('responsive columns', () => {
  const cols = [
    { key: 'a', title: 'A', width: 100 },
    { key: 'b', title: 'B', width: 100, responsive: { minWidth: 100000 } },
    { key: 'c', title: 'C', width: 100, responsive: { minWidth: 100000, hide: true } },
  ];
  const data = [{ id: 1, a: 'x', b: 'bee', c: 'sea' }];
  const load = () => act(async () => { await columnsPart.load(); });

  it('leaves out columns below their minWidth and collapses them into the row detail', async () => {
    const m = mount({ columns: cols, rows: data });
    await load();
    await tick();
    expect(colKeys(m.container)).toEqual(['a']);
    expect(m.api().engine.getState().hiddenColumns.size).toBe(0);
    // the hidden column is not shown anywhere, the collapsed one is behind a toggle
    const toggle = m.container.querySelector('.cg-body [data-ri="0"] .cg-expand-btn') as HTMLElement;
    expect(toggle).not.toBeNull();
    act(() => toggle.click());
    await tick();
    const items = Array.from(m.container.querySelectorAll('.cg-responsive-item')).map((e) => e.textContent);
    expect(items).toEqual(['Bbee']);
  });

  it('shows the columns again when they fit, and turns the detail rows off again', async () => {
    const m = mount({ columns: cols, rows: data });
    await load();
    await tick();
    m.rerender({ columns: cols.map((c) => ({ ...c, responsive: undefined })) });
    await tick();
    expect(colKeys(m.container)).toEqual(['a', 'b', 'c']);
    expect(m.api().engine.getState().masterDetail.enabled).toBe(false);
  });

  it('drops by priority until the rest fit the grid', async () => {
    const wide = Array.from({ length: 12 }, (_, i) => ({ key: `k${i}`, title: `K${i}`, width: 200, responsive: i > 0 ? { priority: i, hide: true } : undefined }));
    const m = mount({ columns: wide, rows: [{ id: 1 }] });
    await load();
    await tick();
    const shown = colKeys(m.container);
    expect(shown[0]).toBe('k0');
    expect(shown.length).toBeLessThan(12);
    // the lowest priorities are the ones kept
    expect(shown).toEqual(shown.slice().sort((x, y) => Number(x!.slice(1)) - Number(y!.slice(1))));
  });
});

// ---------- 7.252 pinned areas ----------

describe('pinned areas', () => {
  const pinnedCols = [
    { key: 'p1', title: 'P1', width: 100, pinned: 'left' as const },
    { key: 'p2', title: 'P2', width: 100, pinned: 'left' as const },
    { key: 'p3', title: 'P3', width: 100, pinned: 'left' as const },
    { key: 'c1', title: 'C1', width: 100 },
    { key: 'r1', title: 'R1', width: 80, pinned: 'right' as const },
    { key: 'r2', title: 'R2', width: 80, pinned: 'right' as const },
  ];
  const data = [{ id: 1, p1: 1, p2: 2, p3: 3, c1: 4, r1: 5, r2: 6 }];
  const load = () => act(async () => { await columnsPart.load(); });
  const css = () => Array.from(document.querySelectorAll('style')).map((s) => s.textContent).join('');

  it('holds an area to its cap in the layout, and keeps the rest scrollable', () => {
    const e = new GridEngine<Rec>({ rows: data, columns: pinnedCols, getRowId: (r) => r.id as number });
    const plain = computeColumnLayout(e.getState(), 150, false, false);
    expect(plain.leftWidth).toBe(300);
    expect(pinnedOverflow(plain)).toEqual({ left: 0, right: 0 });
    const capped = computeColumnLayout(e.getState(), 150, false, false, 0, false, 30, 38, { left: 150, right: 500 });
    expect(capped.leftWidth).toBe(150);
    expect(pinnedOverflow(capped)).toEqual({ left: 150, right: 0 });
    expect(capped.rightWidth).toBe(160);
    expect(capped.totalWidth).toBe(150 + 100 + 160);
    expect(capped.stickyLeft[2]).toBe(200);
  });

  it('pinnedMaxWidth makes the area scroll: rules are added and the wheel moves it', async () => {
    const m = mount({ columns: pinnedCols, rows: data, pinnedMaxWidth: { left: 150 } });
    await load();
    await tick();
    expect(css()).toContain('.cg-center{margin-inline-start:-150px');
    expect(css()).toContain('[data-ci="2"]');
    const root = m.container.querySelector('.cg-root') as HTMLElement;
    const cell = m.container.querySelector('.cg-body [data-ri="0"] [data-ci="0"]') as HTMLElement;
    act(() => {
      cell.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaX: 60 }));
    });
    expect(root.style.getPropertyValue('--cg-pin-l')).toBe('60');
    act(() => {
      cell.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaX: 500 }));
    });
    expect(root.style.getPropertyValue('--cg-pin-l')).toBe('150');
  });

  it('draws no rules without a cap, and leaves a wheel alone', async () => {
    const m = mount({ columns: pinnedCols, rows: data, pinnedMaxWidth: 1000 });
    await load();
    await tick();
    expect(css()).not.toContain('--cg-pin-l');
    expect(m.container.querySelector('.cg-pin-splitter')).toBeNull();
  });

  it('a handle resizes and collapses an area, and the app is told', async () => {
    const onPinnedAreaChange = vi.fn();
    const m = mount({ columns: pinnedCols, rows: data, resizablePinnedAreas: true, onPinnedAreaChange });
    await load();
    await tick();
    const handles = m.container.querySelectorAll<HTMLElement>('.cg-pin-splitter');
    expect(handles).toHaveLength(2);
    const left = handles[0];
    expect(left.getAttribute('role')).toBe('separator');
    act(() => {
      left.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    });
    await tick();
    expect(onPinnedAreaChange).toHaveBeenLastCalledWith({ side: 'left', width: 284, collapsed: false });
    expect(css()).toContain('.cg-center{margin-inline-start:-16px');
    act(() => {
      m.container.querySelector<HTMLElement>('.cg-pin-splitter')!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    });
    await tick();
    expect(onPinnedAreaChange).toHaveBeenLastCalledWith({ side: 'left', width: 284, collapsed: true });
    expect(css()).toContain('.cg-center{margin-inline-start:-300px');
  });

  it('api.setPinnedArea sets a width and collapses', async () => {
    const onPinnedAreaChange = vi.fn();
    const m = mount({ columns: pinnedCols, rows: data, pinnedMaxWidth: 5000, onPinnedAreaChange });
    await load();
    await tick();
    act(() => m.api().setPinnedArea('right', { width: 100 }));
    await tick();
    expect(onPinnedAreaChange).toHaveBeenCalledWith({ side: 'right', width: 100, collapsed: false });
    expect(css()).toContain('margin-inline-end:-60px');
    act(() => m.api().setPinnedArea('right', { width: null }));
    await tick();
    expect(css()).not.toContain('margin-inline-end:-60px');
  });
});

describe('api.setPinnedArea without the handles', () => {
  it('loads the part and sets the engine state when no pinned option is on', async () => {
    const m = mount({ columns: [{ key: 'a', title: 'A', width: 100, pinned: 'left' as const }, { key: 'b', title: 'B', width: 100 }] });
    act(() => m.api().setPinnedArea('left', { width: 120 }));
    await act(async () => {
      await columnsPart.load();
    });
    expect(m.api().engine.getPinnedAreas().left).toEqual({ width: 120, collapsed: false });
    act(() => m.api().setPinnedArea('left', { collapsed: true }));
    expect(m.api().engine.getPinnedAreas().left).toEqual({ width: 120, collapsed: true });
  });
});

describe('pinned areas: saved state, right to left and group bands', () => {
  const cols = [
    { key: 'p1', title: 'P1', width: 100, pinned: 'left' as const, groupHeader: 'G' },
    { key: 'p2', title: 'P2', width: 100, pinned: 'left' as const, groupHeader: 'G' },
    { key: 'c1', title: 'C1', width: 100 },
    { key: 'r1', title: 'R1', width: 100, pinned: 'right' as const },
  ];
  const data = [{ id: 1, p1: 1, p2: 2, c1: 3, r1: 4 }];
  const load = () => act(async () => { await columnsPart.load(); });
  const css = () => Array.from(document.querySelectorAll('style')).map((s) => s.textContent).join('');

  it('serializeState saves a width the user set and restoreState brings it back', async () => {
    const m = mount({ columns: cols, rows: data, resizablePinnedAreas: true });
    await load();
    await tick();
    act(() => m.api().setPinnedArea('left', { width: 120 }));
    const saved = m.api().engine.serializeState();
    expect(saved.pinnedAreas).toEqual({ left: { width: 120, collapsed: false } });
    expect(css()).toContain('margin-inline-start:-80px');
    act(() => m.api().setPinnedArea('left', { width: null }));
    await tick();
    expect(m.api().engine.serializeState().pinnedAreas).toBeUndefined();
    expect(css()).not.toContain('margin-inline-start:-80px');
    act(() => {
      m.api().engine.restoreState(saved);
    });
    await tick();
    expect(m.api().engine.getPinnedAreas()).toEqual({ left: { width: 120, collapsed: false } });
    expect(css()).toContain('margin-inline-start:-80px');
  });

  it('restoreState drops a bad area and clears one a whole snapshot leaves out', () => {
    const e = new GridEngine<Rec>({ rows: data, columns: cols, getRowId: (r) => r.id as number });
    const none = e.serializeState();
    const report = e.restoreState({ ...none, pinnedAreas: { left: { width: -5, collapsed: false }, right: { width: 40, collapsed: true } } });
    expect(report.dropped.map((d) => d.path)).toEqual(['pinnedAreas.left']);
    expect(e.getPinnedAreas()).toEqual({ right: { width: 40, collapsed: true } });
    e.restoreState(none);
    expect(e.getPinnedAreas()).toEqual({});
  });

  it('works in a right-to-left grid: handles, caps and mirrored rules', async () => {
    const m = mount({ columns: cols, rows: data, resizablePinnedAreas: true, pinnedMaxWidth: { left: 150 }, dir: 'rtl' });
    await load();
    await tick();
    expect(m.container.querySelectorAll('.cg-pin-splitter')).toHaveLength(2);
    expect(css()).toContain('.cg-center{margin-inline-start:-50px');
    // A start area shifts toward the end edge, which is left on screen when the page is right to left
    expect(css()).toContain('translateX(calc(var(--cg-pin-l,0)*1px))');
    const onChange = vi.fn();
    m.rerender({ onPinnedAreaChange: onChange });
    const left = m.container.querySelector<HTMLElement>('.cg-pin-splitter')!;
    // On screen the start area is on the right, so the right arrow narrows it
    act(() => {
      left.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    });
    await tick();
    expect(onChange).toHaveBeenLastCalledWith({ side: 'left', width: 134, collapsed: false });
    const cell = m.container.querySelector('.cg-body [data-ri="0"] [data-ci="0"]') as HTMLElement;
    const root = m.container.querySelector('.cg-root') as HTMLElement;
    act(() => {
      cell.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaX: -20 }));
    });
    expect(root.style.getPropertyValue('--cg-pin-l')).toBe('20');
  });

  it('cuts a group header band over a pinned area to the area and moves it with the columns', async () => {
    const m = mount({ columns: cols, rows: data, pinnedMaxWidth: { left: 150 } });
    await load();
    await tick();
    const band = m.container.querySelector('.cg-header-band[data-band="0:0"]');
    expect(band).not.toBeNull();
    expect(css()).toMatch(/\.cg-header-band\[data-band="0:0"\]\{transform:translateX\(calc\(var\(--cg-pin-l,0\)\*-1px\)\);clip-path:inset\(0 max\(0px,calc\(50px - /);
  });
});

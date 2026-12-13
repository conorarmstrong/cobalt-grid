import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { CobaltGrid, type CobaltGridApi, type CobaltGridProps } from '../components/CobaltGrid.js';
import { columnsPart } from '../components/lazyParts.js';
import { spanAwareStart } from '../components/grid/layout.js';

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

import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { GridEngine } from '@cobalt-grid/core';
import { CobaltGrid, type CobaltGridApi, type CobaltGridProps } from '../components/CobaltGrid.js';
import type { CobaltGridColumn } from '../components/grid/GridRow.js';
import { valueEqual } from '../hooks/useControlledGridState.js';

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

const COLUMNS: CobaltGridColumn<Rec>[] = [
  { key: 'name', title: 'Name', width: 120 },
  { key: 'team', title: 'Team', width: 100 },
  { key: 'qty', title: 'Qty', dataType: 'number', width: 100 },
];
const ROWS: Rec[] = Array.from({ length: 30 }, (_, i) => ({
  id: i + 1,
  name: `n${i}`,
  team: i % 2 ? 'red' : 'blue',
  qty: i * 3,
}));

function mount(props: Partial<Props> = {}) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  let api: CobaltGridApi<Rec> | null = null;
  let current = props;
  const render = () =>
    root.render(
      <CobaltGrid<Rec>
        rows={ROWS}
        columns={COLUMNS}
        getRowId={(d) => d.id as number}
        {...current}
        onGridReady={(a) => {
          api = a;
        }}
      />
    );
  act(render);
  live.push({ root, container });
  return {
    container,
    get engine(): GridEngine<Rec> {
      return (api as CobaltGridApi<Rec>).engine;
    },
    rerender: (next: Partial<Props>) => {
      current = { ...current, ...next };
      act(render);
    },
  };
}

interface Case {
  name: string;
  /** Value prop that matches the starting state */
  controlled: Partial<Props>;
  /** Value prop that differs from the starting state */
  other: Partial<Props>;
  cb: keyof Props;
  act: (e: GridEngine<Rec>) => void;
  read: (e: GridEngine<Rec>) => unknown;
  /** What the callback receives */
  asked: unknown;
  /** Turns the callback value into the value prop to feed back */
  feedBack: (asked: unknown) => Partial<Props>;
  /** `read` after the change applies */
  applied: unknown;
  /** `read` for `controlled` */
  initial: unknown;
  /** `read` for `other` */
  otherRead: unknown;
}

const cases: Case[] = [
  {
    name: 'sortModel',
    controlled: { sortModel: [] },
    other: { sortModel: [{ colKey: 'qty', direction: 'desc' }] },
    cb: 'onSortModelChange',
    act: (e) => e.setSortModel([{ colKey: 'name', direction: 'asc' }]),
    read: (e) => e.getState().sortModel,
    asked: [{ colKey: 'name', direction: 'asc' }],
    feedBack: (a) => ({ sortModel: a as Props['sortModel'] }),
    applied: [{ colKey: 'name', direction: 'asc' }],
    initial: [],
    otherRead: [{ colKey: 'qty', direction: 'desc' }],
  },
  {
    name: 'filters',
    controlled: { filters: [] },
    other: { filters: [{ colKey: 'team', operator: 'equals', value: 'red' }] },
    cb: 'onFiltersChange',
    act: (e) => e.setFilters([{ colKey: 'team', operator: 'equals', value: 'blue' }]),
    read: (e) => e.getState().filters,
    asked: [{ colKey: 'team', operator: 'equals', value: 'blue' }],
    feedBack: (a) => ({ filters: a as Props['filters'] }),
    applied: [{ colKey: 'team', operator: 'equals', value: 'blue' }],
    initial: [],
    otherRead: [{ colKey: 'team', operator: 'equals', value: 'red' }],
  },
  {
    name: 'quickSearch',
    controlled: { quickSearch: '' },
    other: { quickSearch: 'n1' },
    cb: 'onQuickSearchChange',
    act: (e) => e.setQuickSearch('n2'),
    read: (e) => e.getState().quickSearch,
    asked: 'n2',
    feedBack: (a) => ({ quickSearch: a as string }),
    applied: 'n2',
    initial: '',
    otherRead: 'n1',
  },
  {
    name: 'grouping',
    controlled: { grouping: { columns: [] } },
    other: { grouping: { columns: ['team'] } },
    cb: 'onGroupingChange',
    act: (e) => e.setGrouping({ columns: ['name'] }),
    read: (e) => e.getState().grouping.columns,
    asked: { columns: ['name'], defaultExpanded: true },
    feedBack: (a) => ({ grouping: a as Props['grouping'] }),
    applied: ['name'],
    initial: [],
    otherRead: ['team'],
  },
  {
    name: 'pivot',
    controlled: { pivot: { enabled: false, rowGroupColumns: [] } },
    other: { pivot: { enabled: true, rowGroupColumns: ['team'], valueColumns: [{ colKey: 'qty', aggFunc: 'sum' }] } },
    cb: 'onPivotChange',
    act: (e) => e.setPivot({ enabled: true, rowGroupColumns: ['name'] }),
    read: (e) => e.getState().pivot.rowGroupColumns,
    asked: expect.objectContaining({ enabled: true, rowGroupColumns: ['name'] }),
    feedBack: (a) => ({ pivot: a as Props['pivot'] }),
    applied: ['name'],
    initial: [],
    otherRead: ['team'],
  },
  {
    name: 'pagination',
    controlled: { pagination: { enabled: true, pageSize: 10, pageIndex: 0 } },
    other: { pagination: { enabled: true, pageSize: 10, pageIndex: 2 } },
    cb: 'onPaginationChange',
    act: (e) => e.setPagination({ enabled: true, pageSize: 10, pageIndex: 1 }),
    read: (e) => e.getState().pagination.pageIndex,
    asked: { enabled: true, pageSize: 10, pageIndex: 1 },
    feedBack: (a) => ({ pagination: a as Props['pagination'] }),
    applied: 1,
    initial: 0,
    otherRead: 2,
  },
  {
    name: 'columnState',
    controlled: {
      columnState: {
        columnOrder: ['name', 'team', 'qty'],
        columnWidths: { name: 120, team: 100, qty: 100 },
        hiddenColumns: [],
        pinnedColumns: {},
      },
    },
    other: { columnState: { columnOrder: ['qty', 'name', 'team'], hiddenColumns: ['team'] } },
    cb: 'onColumnStateChange',
    act: (e) =>
      e.batch(() => {
        e.moveColumn('qty', 'name');
        e.setColumnHidden('team', true);
        e.setColumnWidth('name', 200);
        e.setColumnPinned('name', 'left');
      }),
    read: (e) => {
      const s = e.getState();
      return [s.columnOrder, Array.from(s.hiddenColumns), s.columnWidths.name, s.pinnedColumns.name ?? null];
    },
    asked: expect.objectContaining({
      columnOrder: ['qty', 'name', 'team'],
      hiddenColumns: ['team'],
      pinnedColumns: expect.objectContaining({ name: 'left' }),
    }),
    feedBack: (a) => ({ columnState: a as Props['columnState'] }),
    applied: [['qty', 'name', 'team'], ['team'], 200, 'left'],
    initial: [['name', 'team', 'qty'], [], 120, null],
    otherRead: [['qty', 'name', 'team'], ['team'], 120, null],
  },
  {
    name: 'selectedRowIds',
    controlled: { selectedRowIds: [] },
    other: { selectedRowIds: [3, 4] },
    cb: 'onSelectedRowIdsChange',
    act: (e) => e.setSelectedRowIds([1, 2]),
    read: (e) => Array.from(e.getState().selectedRowIds),
    asked: [1, 2],
    feedBack: (a) => ({ selectedRowIds: a as Props['selectedRowIds'] }),
    applied: [1, 2],
    initial: [],
    otherRead: [3, 4],
  },
  {
    name: 'expandedGroups',
    controlled: { grouping: { columns: ['team'] }, expandedGroups: {} },
    other: { grouping: { columns: ['team'] }, expandedGroups: { 'team:red': false } },
    cb: 'onExpandedGroupsChange',
    act: (e) => e.setGrouping({ expandedGroups: { a: true } }),
    read: (e) => e.getState().grouping.expandedGroups,
    asked: { a: true },
    feedBack: (a) => ({ expandedGroups: a as Props['expandedGroups'] }),
    applied: { a: true },
    initial: {},
    otherRead: { 'team:red': false },
  },
];

describe('controlled grid props', () => {
  for (const c of cases) {
    describe(c.name, () => {
      it('uncontrolled: grid owns the state and still fires the callback', () => {
        const cb = vi.fn();
        const m = mount({ [c.cb]: cb });
        act(() => c.act(m.engine));
        expect(c.read(m.engine)).toEqual(c.applied);
        expect(cb).toHaveBeenCalledTimes(1);
        expect(cb).toHaveBeenCalledWith(c.asked);
      });

      it('controlled: reports the request and leaves the grid unchanged', () => {
        const cb = vi.fn();
        const m = mount({ ...c.controlled, [c.cb]: cb });
        expect(c.read(m.engine)).toEqual(c.initial);
        act(() => c.act(m.engine));
        expect(cb).toHaveBeenCalledTimes(1);
        expect(cb).toHaveBeenCalledWith(c.asked);
        expect(c.read(m.engine)).toEqual(c.initial);
      });

      it('controlled: follows a changed prop', () => {
        const m = mount({ ...c.controlled, [c.cb]: vi.fn() });
        m.rerender({ ...c.other });
        expect(c.read(m.engine)).toEqual(c.otherRead);
      });

      it('controlled: applies the request once the parent accepts it', () => {
        let latest: unknown;
        const m = mount({ ...c.controlled, [c.cb]: vi.fn((v: unknown) => (latest = v)) });
        act(() => c.act(m.engine));
        m.rerender(c.feedBack(latest));
        expect(c.read(m.engine)).toEqual(c.applied);
      });

      it('controlled: a new but equal prop does not touch the engine', () => {
        const m = mount({ ...c.controlled, [c.cb]: vi.fn() });
        const before = m.engine.getState().version;
        m.rerender(structuredClone(c.controlled));
        expect(m.engine.getState().version).toBe(before);
      });

      it('a value without a callback is applied on mount', () => {
        const m = mount({ ...c.other });
        expect(c.read(m.engine)).toEqual(c.otherRead);
      });

      it('a value without a callback is applied again when it changes by value', () => {
        const m = mount({ ...c.other });
        m.rerender({ ...c.controlled });
        expect(c.read(m.engine)).toEqual(c.initial);
      });

      it('a value without a callback: a new equal literal leaves the user change alone', () => {
        const m = mount({ ...c.other });
        act(() => c.act(m.engine));
        const changed = c.read(m.engine);
        expect(changed).not.toEqual(c.otherRead);
        m.rerender(structuredClone(c.other));
        expect(c.read(m.engine)).toEqual(changed);
      });
    });
  }

  it('does not loop when the parent echoes the callback into state', () => {
    const renders = vi.fn();
    function Parent() {
      const [sort, setSort] = React.useState<Props['sortModel']>([]);
      renders();
      return (
        <CobaltGrid<Rec>
          rows={ROWS}
          columns={COLUMNS}
          getRowId={(d) => d.id as number}
          sortModel={sort}
          onSortModelChange={setSort}
        />
      );
    }
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    act(() => root.render(<Parent />));
    live.push({ root, container });
    const th = container.querySelector<HTMLElement>('.cg-header-cell[data-col-key="qty"]') as HTMLElement;
    const before = renders.mock.calls.length;
    act(() => th.click());
    expect(renders.mock.calls.length - before).toBeLessThanOrEqual(2);
  });

  it('a clamped controlled page is not rewritten on equal re-renders', () => {
    const m = mount({ pagination: { enabled: true, pageSize: 10, pageIndex: 99 }, onPaginationChange: vi.fn() });
    const v = m.engine.getState().version;
    m.rerender({ pagination: { enabled: true, pageSize: 10, pageIndex: 99 } });
    expect(m.engine.getState().version).toBe(v);
  });

  it('valueEqual compares by value', () => {
    expect(valueEqual([{ a: 1 }], [{ a: 1 }])).toBe(true);
    expect(valueEqual([{ a: 1 }], [{ a: 2 }])).toBe(false);
    expect(valueEqual({ a: undefined }, {})).toBe(true);
    expect(valueEqual(new Date(5), new Date(5))).toBe(true);
    expect(valueEqual([1], { 0: 1 })).toBe(false);
  });
});

describe('controlled quickSearch and the toolbar box', () => {
  it('shows the controlled value when the parent ignores a typed change', () => {
    const cb = vi.fn();
    const g = mount({ quickSearch: '', onQuickSearchChange: cb });
    const input = g.container.querySelector('.cg-search-input') as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    act(() => {
      setter.call(input, 'abc');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(cb).toHaveBeenCalledWith('abc');
    expect(g.engine.getState().quickSearch).toBe('');
    expect(input.value).toBe('');
  });

  it('never writes the old text back into the box while the parent accepts a typed change', () => {
    function Parent() {
      const [q, setQ] = React.useState('');
      return <CobaltGrid<Rec> rows={ROWS} columns={COLUMNS} getRowId={(d) => d.id as number} quickSearch={q} onQuickSearchChange={setQ} />;
    }
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    live.push({ root, container });
    act(() => root.render(<Parent />));
    const input = container.querySelector('.cg-search-input') as HTMLInputElement;
    const proto = HTMLInputElement.prototype;
    const real = Object.getOwnPropertyDescriptor(proto, 'value')!;
    const writes: string[] = [];
    Object.defineProperty(input, 'value', { configurable: true, get: () => real.get!.call(input), set: (v: string) => (writes.push(v), real.set!.call(input, v)) });
    act(() => {
      real.set!.call(input, 'abc');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(writes).not.toContain('');
    expect(input.value).toBe('abc');
  });
});

describe('context prop', () => {
  it('reaches the column callbacks, and a new value is applied live', () => {
    const cols: CobaltGridColumn<Rec>[] = [
      { key: 'name', title: 'Name', width: 120 },
      { key: 'qty', title: 'Qty', width: 100, valueFormatter: (v, _row, _col, ctx) => `${String(v)}x${String((ctx as { f: number } | undefined)?.f)}` },
    ];
    const m = mount({ columns: cols, context: { f: 2 } });
    const cell = () => m.container.querySelectorAll('[role="gridcell"]')[1]?.textContent;
    expect(cell()).toBe('0x2');
    m.rerender({ context: { f: 3 } });
    expect(cell()).toBe('0x3');
    expect(m.engine.getContext()).toEqual({ f: 3 });
  });
});

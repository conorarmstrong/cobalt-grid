import React, { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { GridEngine, type ColumnDef } from '@cobalt-grid/core';
import { CobaltGrid, type CobaltGridApi } from '../components/CobaltGrid.js';
import { guardEngine } from '../components/grid/beforeAction.js';
import { FilterPanel } from '../components/grid/Menus.js';
import { createTranslator } from '../components/grid/locale.js';
import { useCobaltGrid, type UseCobaltGridResult } from '../hooks/useCobaltGrid.js';
import { useGridSelector } from '../hooks/useGridSelector.js';

type Rec = Record<string, unknown>;

beforeAll(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

const cleanups: Array<() => void> = [];
afterEach(() => {
  cleanups.splice(0).forEach((fn) => fn());
  document.body.innerHTML = '';
});

function mount(el: React.ReactElement) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => root.render(el));
  cleanups.push(() => act(() => root.unmount()));
  return { container, rerender: (next: React.ReactElement) => act(() => root.render(next)) };
}

const store = () => {
  const data = new Map<string, string>();
  return { data, getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k) };
};

describe('bigint filters', () => {
  const big = 9007199254740993n;
  const filter = { colKey: 'id', operator: 'gt', value: big } as never;

  it('guarded setFilters does not throw on a bigint value', () => {
    const engine = new GridEngine({ rows: [{ id: 1 }], columns: [{ key: 'id', title: 'Id' }], getRowId: (r: { id: number }) => r.id } as never);
    const ask = vi.fn(() => true);
    expect(() => guardEngine(engine, () => ask).setFilters([filter])).not.toThrow();
    expect(engine.getState().filters).toHaveLength(1);
    // Two bigints that differ are different filters
    const other = { colKey: 'id', operator: 'gt', value: big + 1n } as never;
    ask.mockClear();
    guardEngine(engine, () => ask).setFilters([other]);
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it('persisted state keeps saving and round-trips a bigint filter', () => {
    vi.useFakeTimers();
    try {
      const storage = store();
      let api: CobaltGridApi | null = null;
      const columns = [{ key: 'id', title: 'Id', dataType: 'bigint' }, { key: 'b', title: 'B' }] as never;
      const props = { rows: [{ id: 1, b: 'x' }], columns, persistState: { key: 'k', storage, delay: 10 } };
      const first = mount(<CobaltGrid {...props} onGridReady={(a) => (api = a)} />);
      act(() => api!.engine.setFilters([filter]));
      act(() => api!.engine.setColumnHidden('b', true));
      act(() => void vi.advanceTimersByTime(20));
      const saved = storage.data.get('k')!;
      expect(saved).toBeDefined();
      expect(JSON.parse(saved).hiddenColumns).toEqual(['b']);
      first.rerender(<div />);
      mount(<CobaltGrid {...props} onGridReady={(a) => (api = a)} />);
      expect(api!.engine.getState().filters[0].value).toBe(big);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('7.167 columns: []', () => {
  it('keeps auto columns when given a fresh empty array each render', () => {
    let result: UseCobaltGridResult<Rec> | null = null;
    const rows = [{ a: 1, b: 2 }];
    function Probe({ n }: { n: number }) {
      void n;
      result = useCobaltGrid<Rec>({ rows, columns: [] });
      return null;
    }
    const m = mount(<Probe n={1} />);
    expect(result!.state.columns.map((c) => c.key)).toEqual(['a', 'b']);
    m.rerender(<Probe n={2} />);
    m.rerender(<Probe n={3} />);
    expect(result!.state.columns.map((c) => c.key)).toEqual(['a', 'b']);
  });
});

describe('7.176 maxSelectedRows', () => {
  it('refreshes the select-all checkbox when the limit changes', () => {
    const rows = Array.from({ length: 5 }, (_, i) => ({ id: i + 1, n: i }));
    const columns = [{ key: 'n', title: 'N' }];
    let api: CobaltGridApi | null = null;
    const el = (max: number | undefined) => (
      <CobaltGrid rows={rows} columns={columns} getRowId={(r: Rec) => r.id as number} enableRowSelection maxSelectedRows={max} onGridReady={(a) => (api = a)} />
    );
    const m = mount(el(2));
    act(() => { api!.engine.toggleRowSelection(1, true); api!.engine.toggleRowSelection(2, true); });
    const box = () => m.container.querySelector<HTMLInputElement>('.cg-header-row input[aria-label="Select all rows"]')!;
    expect(box().checked).toBe(true);
    m.rerender(el(5));
    expect(box().checked).toBe(false);
  });
});

describe('7.239 getRangeValues', () => {
  it('reads bounds and values from one source after a synchronous engine change', () => {
    let result: UseCobaltGridResult<Rec> | null = null;
    const rows = [{ id: 1, a: 'x' }, { id: 2, a: 'y' }];
    const columns = [{ key: 'a', title: 'A' }];
    function Probe() {
      result = useCobaltGrid<Rec>({ rows, columns, getRowId: (r) => r.id as number });
      return null;
    }
    mount(<Probe />);
    const range = { start: { rowIndex: 0, colIndex: 0 }, end: { rowIndex: 5, colIndex: 0 } };
    const api = result!;
    let during: unknown[][] = [];
    // Inside the batch the engine has the new row and the rendered state does not
    act(() => {
      api.engine.addRow({ id: 3, a: 'z' });
      api.engine.addRow({ id: 4, a: 'w' });
      during = api.getRangeValues(range, { includeHeaders: true });
    });
    // No row of the engine's newer state shows up as a blank row
    expect(during.every((r) => r.every((v) => v !== undefined))).toBe(true);
    expect(result!.getRangeValues(range)).toEqual([['x'], ['y'], ['z'], ['w']]);
  });
});

describe('7.182 header listeners', () => {
  it('onHeaderClick works after hideHeader is toggled off', () => {
    const onHeaderClick = vi.fn();
    const rows = [{ id: 1, a: 'x' }];
    const columns = [{ key: 'a', title: 'A' }];
    const el = (hide: boolean) => <CobaltGrid rows={rows} columns={columns} height={300} hideHeader={hide} onHeaderClick={onHeaderClick} />;
    const m = mount(el(true));
    m.rerender(el(false));
    const cell = m.container.querySelector<HTMLElement>('.cg-header [data-col-key="a"]')!;
    act(() => void cell.dispatchEvent(new MouseEvent('click', { bubbles: true })));
    expect(onHeaderClick).toHaveBeenCalledTimes(1);
  });
});

describe('7.227 filter panel blanks', () => {
  const t = createTranslator();
  const columns: ColumnDef<Rec>[] = [{ key: 'x', title: 'X' }];
  const rows = [{ id: 1, x: 'N/A' }, { id: 2, x: 'a' }, { id: 3, x: 'b' }];
  const make = () => new GridEngine<Rec>({ rows, columns, getRowId: (r) => r.id as number });
  const labels = (host: HTMLElement) => Array.from(host.querySelectorAll('.cg-check-list .cg-check-row')).map((r) => r.textContent);

  it('refreshes the values when isBlank changes', () => {
    const engine = make();
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    cleanups.push(() => act(() => root.unmount()));
    const render = () => act(() => root.render(<FilterPanel<Rec> column={columns[0] as never} engine={engine} state={engine.getState()} t={t} />));
    engine.setColumnFilter({ colKey: 'x', operator: 'in', value: ['a'] });
    render();
    expect(labels(host)).toContain('N/A');
    act(() => engine.setFilterOptions({ isBlank: (v) => v === 'N/A' }));
    render();
    expect(labels(host)).not.toContain('N/A');
    expect(labels(host)).toContain(t('blanks'));
  });

  it('shows Blanks checked when the filter lists a custom blank', () => {
    const engine = make();
    engine.setFilterOptions({ isBlank: (v) => v === 'N/A' });
    engine.setColumnFilter({ colKey: 'x', operator: 'in', value: ['N/A'] });
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    cleanups.push(() => act(() => root.unmount()));
    act(() => root.render(<FilterPanel<Rec> column={columns[0] as never} engine={engine} state={engine.getState()} t={t} />));
    const rowsEls = Array.from(host.querySelectorAll<HTMLElement>('.cg-check-list .cg-check-row'));
    const blank = rowsEls.find((r) => r.textContent === t('blanks'))!;
    expect(blank.querySelector('input')!.checked).toBe(true);
    const a = rowsEls.find((r) => r.textContent === 'a')!;
    expect(a.querySelector('input')!.checked).toBe(false);
  });
});

describe('7.167 inferred column compare', () => {
  it('applies a column type returned by infer when the rows change', () => {
    const columnTypes = { money: { dataType: 'currency' } } as never;
    const inferColumnTypes = { infer: (_v: unknown, c: { key: string }) => (c.key === 'price' ? { type: 'money' } : undefined) } as never;
    const el = (rows: Rec[]) => <CobaltGrid rows={rows} height={300} columnTypes={columnTypes} inferColumnTypes={inferColumnTypes} />;
    const m = mount(el([{ id: 1, price: null }]));
    m.rerender(el([{ id: 1, price: 42 }]));
    const cell = m.container.querySelector('[data-col-key="price"]')!;
    expect(m.container.textContent).toMatch(/\$\s?42|42\.00/);
    expect(cell).toBeTruthy();
  });
});

describe('7.251 initialViewportSize', () => {
  it('clamps a positive sub-pixel size to at least 1', () => {
    const html = renderToString(<CobaltGrid rows={[{ id: 1, a: 'x' }]} columns={[{ key: 'a', title: 'A' }]} initialViewportSize={{ width: 0.4, height: 0.4 }} />);
    expect(html).toContain('--cg-viewport-width:1px');
    expect(html).not.toContain('--cg-viewport-width:0px');
  });
});

describe('7.194 useGridSelector', () => {
  it('follows a selector that changes with props and keeps no render-time ref writes', () => {
    const engine = new GridEngine<Rec>({ rows: [{ id: 1, a: 1, b: 2 }], columns: [{ key: 'a', title: 'A' }, { key: 'b', title: 'B' }], getRowId: (r) => r.id as number });
    let setKey: (k: string) => void = () => undefined;
    const seen: unknown[] = [];
    function C() {
      const [k, set] = useState('a');
      setKey = set;
      const v = useGridSelector(engine, (s) => s.rawRows[0].data[k], Object.is);
      seen.push(v);
      return <span>{String(v)}</span>;
    }
    const m = mount(<C />);
    expect(m.container.textContent).toBe('1');
    act(() => setKey('b'));
    expect(m.container.textContent).toBe('2');
    act(() => void engine.updateCell(1, 'b', 9));
    expect(m.container.textContent).toBe('9');
  });
});

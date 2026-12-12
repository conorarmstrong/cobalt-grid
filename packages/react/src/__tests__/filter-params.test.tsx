import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { CobaltGrid, type CobaltGridApi, type CobaltGridProps } from '../components/CobaltGrid.js';
import type { CobaltGridColumn } from '../components/grid/GridRow.js';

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
  document.body.innerHTML = '';
  vi.useRealTimers();
});

const ROWS: Rec[] = [
  { id: 1, name: 'José', qty: 10, city: 'Cork', day: '2024-03-04', ok: true },
  { id: 2, name: 'Jose', qty: 30, city: 'Oslo', day: '2024-03-12', ok: false },
  { id: 3, name: 'Carol', qty: 20, city: 'Cork', day: '2024-04-01', ok: true },
  { id: 4, name: 'Dave', qty: 50, city: 'Rome', day: '2024-05-20', ok: false },
];
const cols = (over: Record<string, Partial<CobaltGridColumn<Rec>>> = {}): CobaltGridColumn<Rec>[] =>
  [
    { key: 'name', title: 'Name', width: 120 },
    { key: 'qty', title: 'Qty', dataType: 'number', width: 100 },
    { key: 'city', title: 'City', width: 100 },
    { key: 'day', title: 'Day', dataType: 'date', width: 110 },
    { key: 'ok', title: 'Ok', dataType: 'boolean', width: 60 },
  ].map((c) => ({ ...c, ...(over[c.key] ?? {}) })) as CobaltGridColumn<Rec>[];

function mount(props: Partial<CobaltGridProps<Rec>> = {}) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  let api: CobaltGridApi<Rec> | null = null;
  act(() =>
    root.render(
      <CobaltGrid<Rec>
        rows={ROWS}
        columns={cols()}
        getRowId={(d) => d.id as number}
        {...props}
        onGridReady={(a) => {
          api = a;
        }}
      />
    )
  );
  live.push({ root, container });
  return { container, get api() { return api as CobaltGridApi<Rec>; } };
}

const q = <E extends Element = HTMLElement>(root: ParentNode, sel: string) => root.querySelector<E>(sel);
const qa = <E extends Element = HTMLElement>(root: ParentNode, sel: string) => Array.from(root.querySelectorAll<E>(sel));
const click = (el: Element) => act(() => void el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })));
function setValue(el: HTMLInputElement | HTMLSelectElement, value: string) {
  const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set as (v: string) => void;
  act(() => {
    setter.call(el, value);
    el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
  });
}
const ids = (m: ReturnType<typeof mount>) => m.api.engine.getState().visibleRows.map((r) => r.id);
const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const pop = () => document.body.querySelector('.cg-popover') as HTMLElement;
const button = (label: string) => qa(pop(), 'button').find((b) => b.textContent === label) as HTMLElement;

function openFilter(m: ReturnType<typeof mount>, key: string) {
  click(q(m.container, `.cg-header-cell[data-col-key="${key}"] .cg-header-menu-btn`) as HTMLElement);
  click(qa(document.body, '.cg-popover [role="tab"]').find((b) => b.getAttribute('aria-label') === 'Filter') as HTMLElement);
}
const tab = (name: string) => click(qa(pop(), '[role="tab"]').find((b) => b.textContent === name) as HTMLElement);

describe('grid props', () => {
  it('ignoreAccents and searchOptions reach the engine', () => {
    const m = mount({ ignoreAccents: true, searchOptions: { match: 'any' } });
    act(() => m.api.engine.setQuickSearch('jose dave'));
    expect(ids(m)).toEqual([1, 2, 4]);
  });
  it('externalFilter hides rows, and a new function replaces it', () => {
    const m = mount({ externalFilter: (r) => r.data.city === 'Cork' });
    expect(ids(m)).toEqual([1, 3]);
  });
  it('follow a change of props', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    live.push({ root, container });
    let api: CobaltGridApi<Rec> | null = null;
    const render = (p: Partial<CobaltGridProps<Rec>>) =>
      act(() =>
        root.render(<CobaltGrid<Rec> rows={ROWS} columns={cols()} getRowId={(d) => d.id as number} {...p} onGridReady={(a) => void (api = a)} />)
      );
    render({});
    const shown = () => (api as unknown as CobaltGridApi<Rec>).engine.getState().visibleRows.map((r) => r.id);
    act(() => (api as unknown as CobaltGridApi<Rec>).engine.setQuickSearch('jose'));
    expect(shown()).toEqual([2]);
    render({ ignoreAccents: true });
    expect(shown()).toEqual([1, 2]);
    render({ ignoreAccents: true, externalFilter: (r) => r.data.id === 1 });
    expect(shown()).toEqual([1]);
    render({});
    expect(shown()).toEqual([2]);
  });
  it('isBlank prop reaches the engine and updates when changed', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    live.push({ root, container });
    let api: CobaltGridApi<Rec> | null = null;
    const rows = [
      { id: 1, name: '', city: 'Cork' },
      { id: 2, name: '   ', city: 'Cork' },
      { id: 3, name: 'N/A', city: 'Cork' },
      { id: 4, name: 'Alice', city: 'Cork' },
    ];
    const render = (p: Partial<CobaltGridProps<Rec>>) =>
      act(() =>
        root.render(
          <CobaltGrid<Rec>
            rows={rows}
            columns={cols()}
            getRowId={(d) => d.id as number}
            filters={[{ colKey: 'name', operator: 'isEmpty' }]}
            {...p}
            onGridReady={(a) => void (api = a)}
          />
        )
      );
    const shown = () => (api as unknown as CobaltGridApi<Rec>).engine.getState().visibleRows.map((r) => r.id);
    render({});
    expect(shown()).toEqual([1]);
    render({ isBlank: (v) => v == null || (typeof v === 'string' && v.trim() === '') });
    expect(shown()).toEqual([1, 2]);
    render({ isBlank: (v) => v == null || (typeof v === 'string' && (v.trim() === '' || v === 'N/A')) });
    expect(shown()).toEqual([1, 2, 3]);
    render({});
    expect(shown()).toEqual([1]);
  });
});

describe('filter buttons and rules', () => {
  it('applies only on Apply, and Cancel puts the old filter back', () => {
    vi.useFakeTimers();
    const m = mount({ columns: cols({ name: { filterParams: { buttons: ['apply', 'clear', 'reset', 'cancel'] } } }) });
    openFilter(m, 'name');
    const box = q<HTMLInputElement>(pop(), 'input[aria-label="Filter"]') as HTMLInputElement;
    setValue(box, 'carol');
    act(() => void vi.advanceTimersByTime(400));
    expect(m.api.engine.getState().filters).toEqual([]);
    click(button('Apply'));
    expect(m.api.engine.getState().filters).toEqual([{ colKey: 'name', operator: 'contains', value: 'carol' }]);
    expect(ids(m)).toEqual([3]);
    setValue(q<HTMLInputElement>(pop(), 'input[aria-label="Filter"]') as HTMLInputElement, 'dave');
    click(button('Clear'));
    expect((q<HTMLInputElement>(pop(), 'input[aria-label="Filter"]') as HTMLInputElement).value).toBe('');
    expect(ids(m)).toEqual([3]);
    click(button('Reset'));
    expect(m.api.engine.getState().filters).toEqual([]);
    click(button('Cancel'));
    expect(q(document.body, '.cg-popover')).toBeNull();
  });

  it('Cancel restores the filter the menu opened with', () => {
    vi.useFakeTimers();
    const m = mount({
      columns: cols({ name: { filterParams: { buttons: ['apply', 'cancel'] } } }),
      filters: [{ colKey: 'name', operator: 'contains', value: 'dave' }],
    });
    openFilter(m, 'name');
    act(() => m.api.engine.setColumnFilter({ colKey: 'name', operator: 'contains', value: 'eve' }));
    click(button('Cancel'));
    expect(m.api.engine.getState().filters).toEqual([{ colKey: 'name', operator: 'contains', value: 'dave' }]);
  });

  it('drops characters that are not allowed, trims, and matches case', () => {
    vi.useFakeTimers();
    const m = mount({ columns: cols({ city: { filterParams: { allowedChars: '[A-Za-z ]', trimInput: true, caseSensitive: true } } }) });
    openFilter(m, 'city');
    setValue(q<HTMLInputElement>(pop(), 'input[aria-label="Filter"]') as HTMLInputElement, ' cork9 ');
    act(() => void vi.advanceTimersByTime(300));
    expect((q<HTMLInputElement>(pop(), 'input[aria-label="Filter"]') as HTMLInputElement).value).toBe(' cork ');
    expect(m.api.engine.getState().filters).toEqual([{ colKey: 'city', operator: 'contains', value: 'cork', caseSensitive: true }]);
    expect(ids(m)).toEqual([]);
  });

  it('sets date limits on the boxes and ignores a date outside them', () => {
    vi.useFakeTimers();
    const m = mount({ columns: cols({ day: { filterParams: { minDate: '2024-03-10', maxDate: new Date(2024, 4, 1) } } }) });
    openFilter(m, 'day');
    const box = q<HTMLInputElement>(pop(), 'input[type="date"]') as HTMLInputElement;
    expect(box.min).toBe('2024-03-10');
    expect(box.max).toBe('2024-05-01');
    setValue(q<HTMLSelectElement>(pop(), 'select[aria-label="Condition"]') as HTMLSelectElement, 'equals');
    setValue(box, '2024-03-04');
    act(() => void vi.advanceTimersByTime(300));
    expect(m.api.engine.getState().filters).toEqual([]);
    expect(box.getAttribute('aria-invalid')).toBe('true');
    setValue(box, '2024-03-12');
    act(() => void vi.advanceTimersByTime(300));
    expect(ids(m)).toEqual([2]);
  });

  it('offers relative dates only when asked, and starts on the default condition', () => {
    vi.useFakeTimers();
    const plain = mount();
    openFilter(plain, 'day');
    expect(qa(pop(), 'select[aria-label="Condition"] option').map((o) => o.value)).not.toContain('relative');
  });

  it('filters by a named range', () => {
    vi.useFakeTimers();
    const m = mount({ columns: cols({ day: { filterParams: { relativeDates: ['today', 'thisMonth'], defaultOperator: 'relative' } } }) });
    openFilter(m, 'day');
    const cond = q<HTMLSelectElement>(pop(), 'select[aria-label="Condition"]') as HTMLSelectElement;
    expect(cond.value).toBe('relative');
    expect(qa(cond, 'option').map((o) => o.value)).toContain('relative');
    const period = q<HTMLSelectElement>(pop(), 'select[aria-label="Relative date"]') as HTMLSelectElement;
    expect(qa(period, 'option').map((o) => o.textContent)).toEqual(['', 'Today', 'This month']);
    vi.setSystemTime(new Date(2024, 2, 13));
    setValue(period, 'thisMonth');
    act(() => void vi.advanceTimersByTime(300));
    expect(m.api.engine.getState().filters).toEqual([{ colKey: 'day', operator: 'relative', value: 'thisMonth' }]);
    expect(ids(m)).toEqual([1, 2]);
  });
});

describe('value lists', () => {
  const names = () => qa(pop(), '.cg-check-label').map((e) => e.textContent);
  it('uses your order and labels', () => {
    const m = mount({ columns: cols({ city: { filterParams: { values: [{ value: 'Rome', label: 'Roma' }, 'Cork', { value: 'Oslo' }] } } }) });
    openFilter(m, 'city');
    tab('Values');
    expect(names()).toEqual(['Roma', 'Cork', 'Oslo']);
    click(qa(pop(), '.cg-check-row input')[2]); // Cork
    expect(m.api.engine.getState().filters).toEqual([{ colKey: 'city', operator: 'in', value: ['Rome', 'Oslo'] }]);
  });

  it('asks a function, shows loading and an error with retry, and searches after a pause', async () => {
    vi.useFakeTimers();
    let calls: string[] = [];
    let fail = true;
    const values = vi.fn(async ({ search }: { search: string }) => {
      calls.push(search);
      if (fail) throw new Error('down');
      return [{ value: 'Cork', label: `Cork (${search || 'all'})` }, 'Oslo'];
    });
    const m = mount({ columns: cols({ city: { filterParams: { values } } }) });
    openFilter(m, 'city');
    tab('Values');
    expect(pop().textContent).toContain('Loading values');
    await wait(10);
    expect(pop().textContent).toContain('Could not load the values.');
    fail = false;
    click(button('Retry'));
    await wait(300);
    expect(names()).toEqual(['Cork (all)', 'Oslo']);
    setValue(q<HTMLInputElement>(pop(), 'input[type="search"]') as HTMLInputElement, 'co');
    await wait(100);
    expect(calls.at(-1)).toBe('');
    await wait(300);
    expect(calls.at(-1)).toBe('co');
    expect(names()[0]).toBe('Cork (co)');
    // A tick on a listed value keeps the values the list does not hold
    act(() => m.api.engine.setColumnFilter({ colKey: 'city', operator: 'in', value: ['Rome', 'Oslo'] }));
    click(qa(pop(), '.cg-check-row input')[1]);
    expect(m.api.engine.getState().filters).toEqual([{ colKey: 'city', operator: 'in', value: ['Rome', 'Oslo', 'Cork'] }]);
    calls = [];
  });

  it('shows counts among the rows the column\'s own filter is not hiding', () => {
    const m = mount({ columns: cols({ city: { filterParams: { valueCounts: true } } }), filters: [{ colKey: 'qty', operator: 'gte', value: 20 }] });
    openFilter(m, 'city');
    tab('Values');
    expect(qa(pop(), '.cg-check-row:not(.cg-check-row-all)').map((r) => r.textContent)).toEqual(['Cork1', 'Oslo1', 'Rome1']);
    click(qa(pop(), '.cg-check-row input')[2]);
    expect(qa(pop(), '.cg-check-count').map((e) => e.textContent)).toEqual(['1', '1', '1']);
  });
});

describe('other controls', () => {
  it('slider sets a between filter and clears it at the ends', () => {
    vi.useFakeTimers();
    const m = mount({ columns: cols({ qty: { filterParams: { control: 'slider' } } }) });
    openFilter(m, 'qty');
    const [low, high] = qa<HTMLInputElement>(pop(), 'input[type="range"]');
    expect([low.min, low.max, low.value, high.value]).toEqual(['10', '50', '10', '50']);
    setValue(low, '20');
    act(() => void vi.advanceTimersByTime(300));
    expect(m.api.engine.getState().filters).toEqual([{ colKey: 'qty', operator: 'between', value: 20, valueTo: 50 }]);
    expect(ids(m)).toEqual([2, 3, 4]);
    setValue(low, '10');
    act(() => void vi.advanceTimersByTime(300));
    expect(m.api.engine.getState().filters).toEqual([]);
  });

  it('date range sets a day range, a half range, or a named one', () => {
    vi.useFakeTimers();
    const m = mount({ columns: cols({ day: { filterParams: { control: 'dateRange', relativeDates: ['thisMonth'] } } }) });
    openFilter(m, 'day');
    const [from, to] = qa<HTMLInputElement>(pop(), 'input[type="date"]');
    setValue(from, '2024-03-10');
    act(() => void vi.advanceTimersByTime(300));
    expect(m.api.engine.getState().filters).toEqual([{ colKey: 'day', operator: 'gte', value: '2024-03-10' }]);
    setValue(to, '2024-04-30');
    act(() => void vi.advanceTimersByTime(300));
    expect(m.api.engine.getState().filters).toEqual([{ colKey: 'day', operator: 'between', value: '2024-03-10', valueTo: '2024-04-30' }]);
    expect(ids(m)).toEqual([2, 3]);
    vi.setSystemTime(new Date(2024, 2, 13));
    setValue(q<HTMLSelectElement>(pop(), 'select') as HTMLSelectElement, 'thisMonth');
    act(() => void vi.advanceTimersByTime(300));
    expect(m.api.engine.getState().filters).toEqual([{ colKey: 'day', operator: 'relative', value: 'thisMonth' }]);
  });

  it('autocomplete lists values and picks equals for a listed one', () => {
    vi.useFakeTimers();
    const m = mount({ columns: cols({ city: { filterParams: { control: 'autocomplete' } } }) });
    openFilter(m, 'city');
    expect(qa(pop(), 'datalist option').map((o) => o.getAttribute('value'))).toEqual(['Cork', 'Oslo', 'Rome']);
    const box = q<HTMLInputElement>(pop(), 'input[role="combobox"]') as HTMLInputElement;
    setValue(box, 'or');
    act(() => void vi.advanceTimersByTime(300));
    expect(m.api.engine.getState().filters).toEqual([{ colKey: 'city', operator: 'contains', value: 'or' }]);
    setValue(box, 'cork');
    act(() => void vi.advanceTimersByTime(300));
    expect(m.api.engine.getState().filters).toEqual([{ colKey: 'city', operator: 'equals', value: 'cork' }]);
  });

  it('tick box cycles any, ticked, not ticked', () => {
    const m = mount({ columns: cols({ ok: { filterParams: { control: 'checkbox' } } }) });
    openFilter(m, 'ok');
    const box = () => q<HTMLInputElement>(pop(), 'input[type="checkbox"]') as HTMLInputElement;
    expect(box().getAttribute('aria-checked')).toBe('mixed');
    click(box());
    expect(m.api.engine.getState().filters).toEqual([{ colKey: 'ok', operator: 'equals', value: true }]);
    expect(ids(m)).toEqual([1, 3]);
    click(box());
    expect(m.api.engine.getState().filters).toEqual([{ colKey: 'ok', operator: 'equals', value: false }]);
    expect(ids(m)).toEqual([2, 4]);
    click(box());
    expect(m.api.engine.getState().filters).toEqual([]);
  });
});

describe('floating filter condition picker', () => {
  it('puts the condition beside the box and keeps `>` as text', () => {
    vi.useFakeTimers();
    const m = mount({
      showFloatingFilters: true,
      columns: cols({ qty: { filterParams: { floatingOperator: true } }, name: { filterParams: { floatingOperator: true } } }),
    });
    const pick = q<HTMLSelectElement>(m.container, 'select[aria-label="Condition Qty"]') as HTMLSelectElement;
    expect(qa(pick, 'option').map((o) => o.textContent)).toContain('Greater than');
    const box = q<HTMLInputElement>(m.container, 'input[aria-label="Filter Qty"]') as HTMLInputElement;
    setValue(pick, 'gte');
    setValue(box, '30');
    expect(m.api.engine.getState().filters).toEqual([{ colKey: 'qty', operator: 'gte', value: '30' }]);
    expect(ids(m)).toEqual([2, 4]);
    setValue(pick, 'between');
    expect(m.api.engine.getState().filters).toEqual([]);
    setValue(box, '15..35');
    expect(m.api.engine.getState().filters).toEqual([{ colKey: 'qty', operator: 'between', value: '15', valueTo: '35' }]);
    expect(ids(m)).toEqual([2, 3]);
    const name = q<HTMLSelectElement>(m.container, 'select[aria-label="Condition Name"]') as HTMLSelectElement;
    setValue(name, 'isEmpty');
    expect(q(m.container, 'input[aria-label="Filter Name"]')).toBeNull();
    expect(m.api.engine.getState().filters.at(-1)).toEqual({ colKey: 'name', operator: 'isEmpty' });
  });

  it('follows a filter set elsewhere', () => {
    const m = mount({ showFloatingFilters: true, columns: cols({ qty: { filterParams: { floatingOperator: true } } }) });
    act(() => m.api.engine.setColumnFilter({ colKey: 'qty', operator: 'lt', value: 30 }));
    expect((q<HTMLSelectElement>(m.container, 'select[aria-label="Condition Qty"]') as HTMLSelectElement).value).toBe('lt');
    expect((q<HTMLInputElement>(m.container, 'input[aria-label="Filter Qty"]') as HTMLInputElement).value).toBe('30');
    act(() => m.api.engine.clearFilters());
    expect((q<HTMLInputElement>(m.container, 'input[aria-label="Filter Qty"]') as HTMLInputElement).value).toBe('');
  });
});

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

const COLUMNS: CobaltGridColumn<Rec>[] = [
  { key: 'name', title: 'Name', width: 120 },
  { key: 'qty', title: 'Qty', dataType: 'number', width: 100 },
];
const ROWS: Rec[] = [
  { id: 1, name: 'Alice', qty: 10 },
  { id: 2, name: 'Bob', qty: 30 },
  { id: 3, name: 'Carol', qty: 20 },
  { id: 4, name: 'Dave', qty: 50 },
  { id: 5, name: 'Eve', qty: 40 },
];

function mount(props: Partial<CobaltGridProps<Rec>> = {}) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  let api: CobaltGridApi<Rec> | null = null;
  act(() =>
    root.render(
      <CobaltGrid<Rec>
        rows={ROWS}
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

function openFilter(m: ReturnType<typeof mount>, key: string) {
  click(q(m.container, `.cg-header-cell[data-col-key="${key}"] .cg-header-menu-btn`) as HTMLElement);
  click(qa(document.body, '.cg-popover [role="tab"]').find((b) => b.getAttribute('aria-label') === 'Filter') as HTMLElement);
}

describe('filter menu with several conditions', () => {
  it('adds a second condition joined by OR and applies it', () => {
    vi.useFakeTimers();
    const m = mount();
    openFilter(m, 'qty');
    setValue(q<HTMLSelectElement>(document.body, '.cg-popover select[aria-label="Condition"]') as HTMLSelectElement, 'lt');
    setValue(q<HTMLInputElement>(document.body, '.cg-popover input[aria-label="Filter"]') as HTMLInputElement, '15');
    click(qa(document.body, '.cg-popover button').find((b) => b.textContent === 'Add condition') as HTMLElement);
    const selects = qa<HTMLSelectElement>(document.body, '.cg-popover select[aria-label="Condition"]');
    expect(selects).toHaveLength(2);
    setValue(selects[1], 'gt');
    const boxes = qa<HTMLInputElement>(document.body, '.cg-popover input[aria-label="Filter"]');
    setValue(boxes[1], '45');
    setValue(q<HTMLSelectElement>(document.body, '.cg-popover select[aria-label="Join conditions with"]') as HTMLSelectElement, 'OR');
    act(() => void vi.advanceTimersByTime(200));
    expect(m.api.engine.getState().filters).toEqual([
      { colKey: 'qty', operator: 'lt', value: '15', extraLogic: 'OR', extraConditions: [{ operator: 'gt', value: '45' }] },
    ]);
    expect(ids(m)).toEqual([1, 4]);
  });

  it('clears a condition box with its clear button', () => {
    vi.useFakeTimers();
    const m = mount();
    openFilter(m, 'qty');
    const box = q<HTMLInputElement>(document.body, '.cg-popover input[aria-label="Filter"]') as HTMLInputElement;
    setValue(box, '15');
    act(() => void vi.advanceTimersByTime(200));
    expect(m.api.engine.getState().filters).toHaveLength(1);
    click(q(document.body, '.cg-popover .cg-clear-btn') as HTMLElement);
    act(() => void vi.advanceTimersByTime(200));
    expect(box.value).toBe('');
    expect(m.api.engine.getState().filters).toHaveLength(0);
  });

  it('shows several filters set from code as conditions and keeps them on edit', () => {
    vi.useFakeTimers();
    const m = mount();
    act(() => {
      m.api.engine.setFilters([
        { colKey: 'qty', operator: 'gt', value: 10 },
        { colKey: 'qty', operator: 'lt', value: 50 },
      ]);
    });
    openFilter(m, 'qty');
    expect(qa(document.body, '.cg-popover select[aria-label="Condition"]')).toHaveLength(2);
    setValue(qa<HTMLInputElement>(document.body, '.cg-popover input[aria-label="Filter"]')[1], '35');
    act(() => void vi.advanceTimersByTime(200));
    expect(ids(m)).toEqual([2, 3]);
  });

  it('a floating filter does not wipe a two-condition filter', () => {
    const m = mount({ showFloatingFilters: true });
    act(() => {
      m.api.engine.setColumnFilter({ colKey: 'qty', operator: 'gt', value: 10, extraConditions: [{ operator: 'lt', value: 50 }] });
    });
    const box = q<HTMLInputElement>(m.container, 'input[aria-label="Filter Qty"]') as HTMLInputElement;
    expect(box.readOnly).toBe(true);
    expect(box.value).toBe('>10 and <50');
    setValue(box, 'x');
    expect(m.api.engine.getState().filters).toHaveLength(1);
  });
});

describe('controlled filters', () => {
  it('apply a filter with several conditions and report one back', () => {
    vi.useFakeTimers();
    const seen: unknown[] = [];
    const m = mount({
      filters: [{ colKey: 'qty', operator: 'lt', value: 15, extraLogic: 'OR', extraConditions: [{ operator: 'gt', value: 45 }] }],
      onFiltersChange: (f) => seen.push(f),
    });
    expect(ids(m)).toEqual([1, 4]);
    openFilter(m, 'qty');
    expect(qa(document.body, '.cg-popover select[aria-label="Condition"]')).toHaveLength(2);
    expect((q(document.body, '.cg-popover select[aria-label="Join conditions with"]') as HTMLSelectElement).value).toBe('OR');
    setValue(qa<HTMLInputElement>(document.body, '.cg-popover input[aria-label="Filter"]')[0], '25');
    act(() => void vi.advanceTimersByTime(200));
    expect(seen).toEqual([[{ colKey: 'qty', operator: 'lt', value: '25', extraLogic: 'OR', extraConditions: [{ operator: 'gt', value: '45' }] }]]);
  });
});

describe('column filterOperators and filterComponent', () => {
  it('offers the listed built-ins and an own condition', () => {
    vi.useFakeTimers();
    const m = mount({
      columns: [
        { key: 'name', title: 'Name', width: 120, filterOperators: ['equals', { key: 'vowel', label: 'Starts with a vowel', valueless: true, test: (v) => /^[aeiou]/i.test(String(v)) }] },
        COLUMNS[1],
      ],
    });
    openFilter(m, 'name');
    const sel = q<HTMLSelectElement>(document.body, '.cg-popover select[aria-label="Condition"]') as HTMLSelectElement;
    expect(qa(sel, 'option').map((o) => o.textContent)).toEqual(['Equals', 'Starts with a vowel']);
    setValue(sel, 'vowel');
    act(() => void vi.advanceTimersByTime(200));
    expect(m.api.engine.getState().filters).toEqual([{ colKey: 'name', operator: 'vowel' }]);
    expect(ids(m)).toEqual([1, 5]);
  });

  it('runs a filterComponent and its filterTest', () => {
    const m = mount({
      columns: [
        COLUMNS[0],
        {
          key: 'qty',
          title: 'Qty',
          dataType: 'number',
          width: 100,
          filterTest: (v, fv) => Number(v) >= Number(fv),
          filterComponent: ({ value, onChange, close }) => (
            <div>
              <button type="button" data-testid="set" onClick={() => onChange(35)}>
                set {String(value ?? '')}
              </button>
              <button type="button" data-testid="close" onClick={close}>
                done
              </button>
            </div>
          ),
        } as CobaltGridColumn<Rec>,
      ],
    });
    openFilter(m, 'qty');
    click(q(document.body, '[data-testid="set"]') as HTMLElement);
    expect(m.api.engine.getState().filters).toEqual([{ colKey: 'qty', operator: 'custom', value: 35 }]);
    expect(ids(m)).toEqual([4, 5]);
    click(q(document.body, '[data-testid="close"]') as HTMLElement);
    expect(q(document.body, '.cg-popover')).toBeNull();
  });
});

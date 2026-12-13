import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { GridEngine, type ColumnDef } from '@cobalt-grid/core';
import { FiltersPanel } from '../components/grid/FiltersPanel.js';
import { multiFilterParts, withMultiPart } from '../components/grid/filterOps.js';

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
});

const columns: ColumnDef<Rec>[] = [
  { key: 'name', title: 'Name', filterParams: { multi: true } },
  { key: 'qty', title: 'Qty', dataType: 'number' },
];
const rows: Rec[] = [
  { id: 1, name: 'Alice' },
  { id: 2, name: 'Alan' },
  { id: 3, name: 'Bob' },
  { id: 4, name: 'Alina' },
];
const ids = (e: GridEngine<Rec>) => e.getState().visibleRows.map((r) => r.id);
const q = <E extends Element = HTMLElement>(root: ParentNode, sel: string) => root.querySelector<E>(sel);
const qa = <E extends Element = HTMLElement>(root: ParentNode, sel: string) => Array.from(root.querySelectorAll<E>(sel));
function setValue(el: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set as (v: string) => void;
  act(() => {
    setter.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

describe('multi filter', () => {
  it('splits and joins the two halves', () => {
    const set = { colKey: 'a', operator: 'in', value: [1] };
    const cond = { colKey: 'a', operator: 'gt', value: 2 };
    const other = { colKey: 'b', operator: 'gt', value: 2 };
    expect(multiFilterParts([cond, other, set], 'a')).toEqual({ set, condition: cond });
    expect(withMultiPart([cond, other, set], 'a', 'set', null)).toEqual([cond, other]);
    expect(withMultiPart([cond, set], 'a', 'condition', { colKey: 'a', operator: 'lt', value: 1 })).toEqual([set, { colKey: 'a', operator: 'lt', value: 1 }]);
  });

  it('applies a value list and a condition together, each leaving the other alone', () => {
    vi.useFakeTimers();
    const e = new GridEngine<Rec>({ columns, rows, getRowId: (r: Rec) => r.id as number });
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    act(() => root.render(<FiltersPanel engine={e} />));
    live.push({ root, container });
    act(() => qa(container, '.cg-filters-toggle')[0].click());
    // No tabs: the list and the condition show together
    expect(q(container, '.cg-segmented')).toBeNull();
    expect(q(container, '.cg-filter-values')).not.toBeNull();
    const boxes = qa<HTMLInputElement>(container, '.cg-check-list input[type="checkbox"]');
    expect(boxes).toHaveLength(4);
    act(() => boxes[3].click());
    expect(e.getState().filters).toEqual([{ colKey: 'name', operator: 'in', value: expect.arrayContaining(['Alice', 'Alan', 'Alina']) }]);
    expect(ids(e)).toEqual([1, 2, 4]);
    setValue(q<HTMLInputElement>(container, 'input[aria-label="Filter"]') as HTMLInputElement, 'Ali');
    act(() => void vi.advanceTimersByTime(300));
    expect(e.getState().filters).toHaveLength(2);
    expect(ids(e)).toEqual([1, 4]);
    // Changing the list keeps the condition
    act(() => qa<HTMLInputElement>(container, '.cg-check-list input[type="checkbox"]')[1].click());
    expect(e.getState().filters.map((f) => f.operator).sort()).toEqual(['contains', 'in']);
    expect(ids(e)).toEqual([4]);
  });
});

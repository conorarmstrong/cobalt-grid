import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { GridEngine, type ColumnDef, type CompoundFilter } from '@cobalt-grid/core';
import { FilterBuilder } from '../components/grid/FilterBuilder.js';
import { FiltersPanel } from '../components/grid/FiltersPanel.js';
import { compoundFromTree, treeFromCompound } from '../components/grid/filterTree.js';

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
  { key: 'name', title: 'Name' },
  { key: 'qty', title: 'Qty', dataType: 'number' },
  { key: 'city', title: 'City' },
];
const rows: Rec[] = [
  { id: 1, name: 'Alice', qty: 10, city: 'Cork' },
  { id: 2, name: 'Bob', qty: 30, city: 'Oslo' },
  { id: 3, name: 'Carol', qty: 20, city: 'Cork' },
  { id: 4, name: 'Dave', qty: 50, city: 'Rome' },
];
const engineWith = (extra: Record<string, unknown> = {}) => new GridEngine<Rec>({ columns, rows, getRowId: (r: Rec) => r.id as number, ...extra });
const ids = (e: GridEngine<Rec>) => e.getState().visibleRows.map((r) => r.id);

function show(node: React.ReactElement) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => root.render(node));
  live.push({ root, container });
  return container;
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
const settle = () => act(() => void vi.advanceTimersByTime(300));
const btn = (root: ParentNode, label: string) => qa(root, 'button').find((b) => b.textContent === label || b.getAttribute('aria-label') === label) as HTMLElement;

describe('filter tree', () => {
  const text = (_k: string, v: unknown) => String(v);
  it('round trips nested groups and keeps filters it cannot edit', () => {
    const compound: CompoundFilter = {
      logic: 'OR',
      conditions: [
        { colKey: 'qty', operator: 'gt', value: 5 },
        { logic: 'AND', conditions: [{ colKey: 'city', operator: 'in', value: ['Cork'] }, { colKey: 'name', operator: 'contains', value: 'a' }] },
        { colKey: 'qty', operator: 'lt', value: 3, extraLogic: 'OR', extraConditions: [{ operator: 'gt', value: 40 }] },
      ],
    };
    const tree = treeFromCompound(compound, text);
    expect(tree.logic).toBe('OR');
    expect(tree.children.map((c) => c.kind)).toEqual(['cond', 'group', 'group']);
    const back = compoundFromTree(tree, (c) => ({ colKey: c.colKey, operator: c.op, value: Number.isNaN(Number(c.v1)) ? c.v1 : Number(c.v1) }));
    expect(back).toEqual({
      logic: 'OR',
      conditions: [
        { colKey: 'qty', operator: 'gt', value: 5 },
        { logic: 'AND', conditions: [{ colKey: 'city', operator: 'in', value: ['Cork'] }, { colKey: 'name', operator: 'contains', value: 'a' }] },
        { logic: 'OR', conditions: [{ colKey: 'qty', operator: 'lt', value: 3 }, { colKey: 'qty', operator: 'gt', value: 40 }] },
      ],
    });
  });
  it('drops conditions not filled in, and empty groups', () => {
    const tree = treeFromCompound({ logic: 'AND', conditions: [{ colKey: 'name', operator: 'contains', value: 'x' }] }, text);
    expect(compoundFromTree(tree, () => null)).toBeNull();
    expect(compoundFromTree(treeFromCompound(null, text), () => null)).toBeNull();
  });
});

describe('FilterBuilder', () => {
  it('builds a compound filter with a nested group', () => {
    vi.useFakeTimers();
    const e = engineWith();
    const c = show(<FilterBuilder engine={e} />);
    click(btn(c, 'Add condition'));
    // An empty condition is not part of the filter
    settle();
    expect(e.getState().compoundFilter).toBeNull();
    setValue(q<HTMLInputElement>(c, 'input[aria-label="Filter Name"]') as HTMLInputElement, 'a');
    settle();
    expect(e.getState().compoundFilter).toEqual({ logic: 'AND', conditions: [{ colKey: 'name', operator: 'contains', value: 'a' }] });
    expect(ids(e)).toEqual([1, 3, 4]);

    click(btn(c, 'Add group'));
    const groups = qa(c, '[role="group"].cg-builder-group');
    expect(groups).toHaveLength(2);
    const inner = groups[1];
    expect((q<HTMLSelectElement>(inner, 'select[aria-label="Join conditions with"]') as HTMLSelectElement).value).toBe('OR');
    click(btn(inner, 'Add condition'));
    setValue(q<HTMLSelectElement>(inner, 'select[aria-label="Column"]') as HTMLSelectElement, 'qty');
    setValue(q<HTMLSelectElement>(inner, 'select[aria-label="Condition"]') as HTMLSelectElement, 'gt');
    setValue(q<HTMLInputElement>(inner, 'input[aria-label="Filter Qty"]') as HTMLInputElement, '40');
    click(btn(inner, 'Add condition'));
    setValue(qa<HTMLSelectElement>(inner, 'select[aria-label="Column"]')[1], 'city');
    setValue(q<HTMLInputElement>(inner, 'input[aria-label="Filter City"]') as HTMLInputElement, 'cork');
    settle();
    expect(e.getState().compoundFilter).toEqual({
      logic: 'AND',
      conditions: [
        { colKey: 'name', operator: 'contains', value: 'a' },
        {
          logic: 'OR',
          conditions: [
            { colKey: 'qty', operator: 'gt', value: '40' },
            { colKey: 'city', operator: 'contains', value: 'cork' },
          ],
        },
      ],
    });
    expect(ids(e)).toEqual([1, 3, 4]);

    // Switch the outer group to OR
    setValue(qa<HTMLSelectElement>(c, 'select[aria-label="Join conditions with"]')[0], 'OR');
    settle();
    expect(e.getState().compoundFilter?.logic).toBe('OR');
    expect(ids(e)).toEqual([1, 3, 4]);

    click(btn(c, 'Remove group'));
    settle();
    expect(e.getState().compoundFilter).toEqual({ logic: 'OR', conditions: [{ colKey: 'name', operator: 'contains', value: 'a' }] });
  });

  it('shows a filter set from code, shows it again when cleared elsewhere', () => {
    vi.useFakeTimers();
    const e = engineWith({
      compoundFilter: { logic: 'OR', conditions: [{ colKey: 'qty', operator: 'gt', value: 40 }, { colKey: 'city', operator: 'in', value: ['Oslo'] }] },
    });
    const c = show(<FilterBuilder engine={e} />);
    expect((q<HTMLInputElement>(c, 'input[aria-label="Filter Qty"]') as HTMLInputElement).value).toBe('40');
    expect(c.textContent).toContain('City');
    expect(c.textContent).toContain('Oslo');
    expect(ids(e)).toEqual([2, 4]);
    act(() => e.clearFilters());
    expect(qa(c, '.cg-builder-row')).toHaveLength(0);
    expect(c.textContent).toContain('Add a condition to start.');
  });

  it('uses the words it is given', () => {
    const c = show(<FilterBuilder engine={engineWith()} localeText={{ builderAddGroup: 'Neue Gruppe' }} />);
    expect(btn(c, 'Neue Gruppe')).toBeTruthy();
  });
});

describe('FiltersPanel', () => {
  it('lists columns, edits a filter in place and removes it', () => {
    vi.useFakeTimers();
    const e = engineWith();
    const c = show(<FiltersPanel engine={e} />);
    expect(qa(c, '.cg-filters-title').map((x) => x.textContent)).toEqual(['Name', 'Qty', 'City']);
    expect(c.textContent).toContain('No filters are set.');
    const toggle = qa(c, '.cg-filters-toggle')[1];
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    setValue(q<HTMLInputElement>(c, 'input[type="number"]') as HTMLInputElement, '25');
    settle();
    expect(e.getState().filters).toEqual([{ colKey: 'qty', operator: 'equals', value: '25' }]);
    expect(q(c, '.cg-filters-summary')?.textContent).toBe('=25');
    click(btn(c, 'Remove filter on Qty'));
    expect(e.getState().filters).toEqual([]);
  });

  it('searches columns, has quick search and clears everything', () => {
    const e = engineWith();
    const c = show(<FiltersPanel engine={e} />);
    setValue(q<HTMLInputElement>(c, 'input[aria-label="Search columns"]') as HTMLInputElement, 'ci');
    expect(qa(c, '.cg-filters-title').map((x) => x.textContent)).toEqual(['City']);
    setValue(q<HTMLInputElement>(c, 'input[aria-label="Search all columns"]') as HTMLInputElement, 'cork');
    expect(ids(e)).toEqual([1, 3]);
    act(() => e.setCompoundFilter({ logic: 'AND', conditions: [{ colKey: 'qty', operator: 'gt', value: 10 }] }));
    expect(ids(e)).toEqual([3]);
    click(btn(c, 'Clear filters'));
    expect(ids(e)).toEqual([1, 2, 3, 4]);
    expect(e.getState().compoundFilter).toBeNull();
  });
});

import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { GridEngine, type ColumnDef } from '@cobalt-grid/core';
import { FilterExpressionBox, FilterPills, SavedFilters, type SavedFilter } from '../components/grid/filterTools.js';
import { FiltersPanel } from '../components/grid/FiltersPanel.js';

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
const make = (extra: Record<string, unknown> = {}) => new GridEngine<Rec>({ columns, rows, getRowId: (r: Rec) => r.id as number, ...extra });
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
function setValue(el: HTMLInputElement | HTMLSelectElement, value: string, caret?: number) {
  const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set as (v: string) => void;
  act(() => {
    setter.call(el, value);
    if (el instanceof HTMLInputElement && el.type === 'text') el.setSelectionRange(caret ?? value.length, caret ?? value.length);
    el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }));
  });
}
const key = (el: Element, k: string, init: KeyboardEventInit = {}) =>
  act(() => void el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init })));
const btn = (root: ParentNode, label: string) => qa(root, 'button').find((b) => b.textContent === label || b.getAttribute('aria-label') === label) as HTMLElement;
const settle = () => act(() => void vi.advanceTimersByTime(400));

describe('SavedFilters', () => {
  it('saves the current filters under a name, applies, renames and deletes', () => {
    const e = make();
    const c = show(<SavedFilters engine={e} />);
    expect(c.textContent).toContain('No saved filters yet.');
    const name = q<HTMLInputElement>(c, 'input[aria-label="Name for the current filters"]') as HTMLInputElement;
    // Nothing to save while no filter is set
    setValue(name, 'Cork only');
    expect((btn(c, 'Save') as HTMLButtonElement).disabled).toBe(true);
    act(() => e.setFilters([{ colKey: 'city', operator: 'equals', value: 'Cork' }]));
    act(() => e.setQuickSearch('a'));
    expect((btn(c, 'Save') as HTMLButtonElement).disabled).toBe(false);
    click(btn(c, 'Save'));
    expect(qa(c, '.cg-saved-name').map((x) => x.textContent)).toEqual(['Cork only']);
    expect(name.value).toBe('');
    expect(qa(c, '.cg-saved-name')[0].getAttribute('aria-pressed')).toBe('true');

    act(() => e.clearFilters());
    expect(ids(e)).toEqual([1, 2, 3, 4]);
    expect(qa(c, '.cg-saved-name')[0].getAttribute('aria-pressed')).toBe('false');
    click(btn(c, 'Apply Cork only'));
    expect(e.getState().filters).toEqual([{ colKey: 'city', operator: 'equals', value: 'Cork' }]);
    expect(e.getState().quickSearch).toBe('a');
    expect(ids(e)).toEqual([1, 3]);

    click(btn(c, 'Rename Cork only'));
    const edit = q<HTMLInputElement>(c, 'input[aria-label="Rename Cork only"]') as HTMLInputElement;
    setValue(edit, 'Cork people');
    key(edit, 'Enter');
    expect(qa(c, '.cg-saved-name').map((x) => x.textContent)).toEqual(['Cork people']);

    click(btn(c, 'Delete Cork people'));
    expect(c.textContent).toContain('No saved filters yet.');
  });

  it('replaces a filter saved under the same name and keeps names apart on rename', () => {
    const e = make();
    const c = show(<SavedFilters engine={e} />);
    const name = () => q<HTMLInputElement>(c, 'input[aria-label="Name for the current filters"]') as HTMLInputElement;
    act(() => e.setFilters([{ colKey: 'qty', operator: 'gt', value: 15 }]));
    setValue(name(), 'A');
    click(btn(c, 'Save'));
    act(() => e.setFilters([{ colKey: 'qty', operator: 'gt', value: 25 }]));
    setValue(name(), ' a ');
    click(btn(c, 'Save'));
    setValue(name(), 'B');
    click(btn(c, 'Save'));
    expect(qa(c, '.cg-saved-name').map((x) => x.textContent)).toEqual(['a', 'B']);
    click(btn(c, 'Rename B'));
    const edit = q<HTMLInputElement>(c, 'input[aria-label="Rename B"]') as HTMLInputElement;
    setValue(edit, 'A');
    key(edit, 'Enter');
    expect(qa(c, '.cg-saved-name').map((x) => x.textContent)).toEqual(['a', 'B']);
  });

  it('keeps the list in storage', () => {
    const e = make();
    const data = new Map<string, string>();
    const storage = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k) };
    const c = show(<SavedFilters engine={e} storageKey="saved-test" storage={storage} />);
    act(() => e.setFilters([{ colKey: 'qty', operator: 'gt', value: 15 }]));
    setValue(q<HTMLInputElement>(c, 'input[aria-label="Name for the current filters"]') as HTMLInputElement, 'Big');
    click(btn(c, 'Save'));
    const stored = JSON.parse(data.get('saved-test') as string);
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({ name: 'Big', filters: [{ colKey: 'qty', operator: 'gt', value: 15 }] });
    // A second one drawn later reads it back
    const again = show(<SavedFilters engine={make()} storageKey="saved-test" storage={storage} />);
    expect(qa(again, '.cg-saved-name').map((x) => x.textContent)).toEqual(['Big']);
  });

  it('is controlled by value and onChange', () => {
    const e = make();
    const onChange = vi.fn();
    const list: SavedFilter[] = [{ name: 'Mine', filters: [{ colKey: 'qty', operator: 'lt', value: 25 }], compoundFilter: null, quickSearch: '' }];
    const c = show(<SavedFilters engine={e} value={list} onChange={onChange} />);
    click(btn(c, 'Apply Mine'));
    expect(ids(e)).toEqual([1, 3]);
    click(btn(c, 'Delete Mine'));
    expect(onChange).toHaveBeenCalledWith([]);
    // The parent did not change the list, so it still shows
    expect(qa(c, '.cg-saved-name')).toHaveLength(1);
  });

  it('with value alone, applies it on mount and on change and lets the user edit between', () => {
    const e = make();
    const mk = (name: string): SavedFilter[] => [{ name, filters: [{ colKey: 'qty', operator: 'lt', value: 25 }], compoundFilter: null, quickSearch: '' }];
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    live.push({ root, container });
    act(() => root.render(<SavedFilters engine={e} value={mk('One')} />));
    expect(qa(container, '.cg-saved-name').map((x) => x.textContent)).toEqual(['One']);
    click(btn(container, 'Delete One'));
    expect(qa(container, '.cg-saved-name')).toHaveLength(0);
    act(() => root.render(<SavedFilters engine={e} value={mk('Two')} />));
    expect(qa(container, '.cg-saved-name').map((x) => x.textContent)).toEqual(['Two']);
  });

  it('shows in the filters panel on request', () => {
    const c = show(<FiltersPanel engine={make()} savedFilters />);
    expect(c.textContent).toContain('Saved filters');
    expect(q(show(<FiltersPanel engine={make()} />), '.cg-saved-filters')).toBeNull();
  });
});

describe('FilterExpressionBox', () => {
  it('applies a line that reads, after a pause, and reads it back', () => {
    vi.useFakeTimers();
    const e = make();
    const c = show(<FilterExpressionBox engine={e} />);
    const input = q<HTMLInputElement>(c, 'input') as HTMLInputElement;
    setValue(input, '[Qty] > 15 AND [City] = "Cork"');
    expect(e.getState().compoundFilter).toBeNull();
    settle();
    expect(e.getState().compoundFilter).toEqual({
      logic: 'AND',
      conditions: [
        { colKey: 'qty', operator: 'gt', value: 15 },
        { colKey: 'city', operator: 'equals', value: 'Cork' },
      ],
    });
    expect(ids(e)).toEqual([3]);
    // Colours
    expect(qa(c, '.cg-expr-mirror .cg-expr-column').map((x) => x.textContent)).toEqual(['[Qty]', '[City]']);
    expect(q(c, '.cg-expr-mirror .cg-expr-keyword')?.textContent).toBe('AND');
    // Emptying the box clears the filter
    setValue(input, '');
    settle();
    expect(e.getState().compoundFilter).toBeNull();
    expect(ids(e)).toEqual([1, 2, 3, 4]);
  });

  it('shows the error, underlines it and leaves the filter alone', () => {
    vi.useFakeTimers();
    const e = make({ compoundFilter: { logic: 'AND', conditions: [{ colKey: 'qty', operator: 'gt', value: 15 }] } });
    const c = show(<FilterExpressionBox engine={e} />);
    const input = q<HTMLInputElement>(c, 'input') as HTMLInputElement;
    expect(input.value).toBe('[Qty] > 15');
    setValue(input, '[Qty] > 15 AND [Nope] = 1');
    settle();
    expect(q(c, '.cg-expr-note')?.textContent).toBe('Unknown column [Nope]');
    expect(q(c, '.cg-expr-mirror .cg-expr-error')?.textContent).toBe('[Nope]');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(e.getState().compoundFilter?.conditions).toHaveLength(1);
    expect(ids(e)).toEqual([2, 3, 4]);
  });

  it('follows a filter set elsewhere, and says when it cannot print it', () => {
    vi.useFakeTimers();
    const e = make();
    const c = show(<FilterExpressionBox engine={e} />);
    const input = q<HTMLInputElement>(c, 'input') as HTMLInputElement;
    act(() => e.setCompoundFilter({ logic: 'OR', conditions: [{ colKey: 'name', operator: 'startsWith', value: 'A' }, { colKey: 'qty', operator: 'between', value: 25, valueTo: 60 }] }));
    expect(input.value).toBe('[Name] starts with "A" OR [Qty] between 25 and 60');
    act(() => e.setCompoundFilter({ logic: 'AND', conditions: [{ colKey: 'name', operator: 'weird', value: 'A' }] }));
    expect(input.value).toBe('');
    expect(q(c, '.cg-expr-note')?.textContent).toContain('cannot be shown as text');
  });

  it('suggests columns, conditions and values, and takes one with the keyboard or a click', () => {
    vi.useFakeTimers();
    const e = make();
    const c = show(<FilterExpressionBox engine={e} />);
    const input = q<HTMLInputElement>(c, 'input') as HTMLInputElement;
    act(() => input.focus());
    setValue(input, 'Ci');
    expect(input.getAttribute('aria-expanded')).toBe('true');
    expect(qa(c, '[role="option"]').map((x) => x.textContent)).toEqual(['City']);
    expect(input.getAttribute('aria-activedescendant')).toBe(qa(c, '[role="option"]')[0].id);
    key(input, 'Enter');
    expect(input.value).toBe('[City] ');
    setValue(input, '[City] sta');
    expect(qa(c, '[role="option"]').map((x) => x.textContent)).toEqual(['starts with']);
    key(input, 'Tab');
    expect(input.value).toBe('[City] starts with ');
    setValue(input, '[City] = ');
    expect(qa(c, '[role="option"]').map((x) => x.textContent)).toEqual(['Cork', 'Oslo', 'Rome']);
    key(input, 'ArrowDown');
    key(input, 'Enter');
    expect(input.value).toBe('[City] = "Oslo" ');
    setValue(input, '[City] = "Oslo" ');
    expect(qa(c, '[role="option"]').map((x) => x.textContent)).toEqual(['AND', 'OR']);
    act(() => void qa(c, '[role="option"]')[1].dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true })));
    expect(input.value).toBe('[City] = "Oslo" OR ');
    key(input, 'Escape');
    expect(q(c, '[role="listbox"]')).toBeNull();
  });
});

describe('FilterPills', () => {
  it('shows a pill for each filter, group and column, and removes them', () => {
    const e = make({ grouping: { columns: ['city'], expandedGroups: {} } });
    act(() => e.setFilters([{ colKey: 'qty', operator: 'gt', value: 15 }]));
    act(() => e.setQuickSearch('o'));
    act(() => e.setCompoundFilter({ logic: 'AND', conditions: [{ colKey: 'name', operator: 'contains', value: 'a' }] }));
    const c = show(<FilterPills engine={e} />);
    const labels = (name: string) => qa(q(c, `[aria-label="${name}"]`) as HTMLElement, '.cg-pill-label').map((x) => x.textContent);
    expect(labels('Filters')).toEqual(['Search: o', 'Qty: >15', 'Expression: [Name] contains "a"']);
    expect(labels('Groups')).toEqual(['City']);
    expect(labels('Columns')).toEqual(['Name', 'Qty', 'City']);
    click(btn(c, 'Remove Qty: >15'));
    expect(e.getState().filters).toEqual([]);
    click(btn(c, 'Remove Search: o'));
    expect(e.getState().quickSearch).toBe('');
    click(btn(c, 'Remove Expression'));
    expect(e.getState().compoundFilter).toBeNull();
    expect(c.textContent).toContain('No filters are set.');
    click(btn(c, 'Remove grouping: City'));
    expect(e.getState().grouping.columns).toEqual([]);
    click(btn(c, 'Hide Qty'));
    expect(e.getState().hiddenColumns.has('qty')).toBe(true);
    expect(qa(c, '.cg-pill-label').map((x) => x.textContent)).toEqual(['Name', 'City']);
    // The hidden column comes back from the list
    setValue(q<HTMLSelectElement>(c, 'select[aria-label="Add column"]') as HTMLSelectElement, 'qty');
    expect(e.getState().hiddenColumns.has('qty')).toBe(false);
  });

  it('opens an editor on a click, and closes it', () => {
    vi.useFakeTimers();
    const e = make();
    act(() => e.setFilters([{ colKey: 'qty', operator: 'gt', value: 15 }]));
    const c = show(<FilterPills engine={e} sections={['filters']} />);
    expect(qa(c, '.cg-pill-row')).toHaveLength(1);
    click(btn(c, 'Edit Qty: >15'));
    const box = q<HTMLInputElement>(c, '.cg-pill-editor input[type="number"]') as HTMLInputElement;
    expect(box.value).toBe('15');
    setValue(box, '25');
    settle();
    expect(e.getState().filters).toEqual([{ colKey: 'qty', operator: 'gt', value: '25' }]);
    expect(qa(c, '.cg-pill-label')[0].textContent).toBe('Qty: >25');
    key(box, 'Escape');
    expect(q(c, '.cg-pill-editor')).toBeNull();
    click(btn(c, 'Edit Qty: >25'));
    click(btn(c, 'Close'));
    expect(q(c, '.cg-pill-editor')).toBeNull();
  });

  it('edits a group pill to another column', () => {
    const e = make({ grouping: { columns: ['city'], expandedGroups: {} } });
    const c = show(<FilterPills engine={e} sections={['groups']} />);
    click(btn(c, 'Edit City'));
    setValue(q<HTMLSelectElement>(c, 'select[aria-label="Column"]') as HTMLSelectElement, 'name');
    expect(e.getState().grouping.columns).toEqual(['name']);
  });

  it('reorders group pills by the keyboard and by dragging', () => {
    const e = make({ grouping: { columns: ['city', 'name', 'qty'], expandedGroups: {} } });
    const c = show(<FilterPills engine={e} sections={['groups']} />);
    const labels = () => qa(c, '.cg-pill-label').map((x) => x.textContent);
    expect(labels()).toEqual(['City', 'Name', 'Qty']);
    key(qa(c, '.cg-pill-label')[0], 'ArrowRight', { altKey: true });
    expect(e.getState().grouping.columns).toEqual(['name', 'city', 'qty']);
    expect(q(c, '[role="status"]')?.textContent).toBe('City moved to place 2');
    // Without Alt nothing moves
    key(qa(c, '.cg-pill-label')[0], 'ArrowRight');
    expect(e.getState().grouping.columns).toEqual(['name', 'city', 'qty']);
    // Past the end nothing moves
    key(qa(c, '.cg-pill-label')[2], 'ArrowRight', { altKey: true });
    expect(e.getState().grouping.columns).toEqual(['name', 'city', 'qty']);
    const pills = qa(c, '[data-group-pill]');
    const dt = { effectAllowed: '', setData: () => undefined, getData: () => '' };
    const fire = (el: Element, type: string) => act(() => void el.dispatchEvent(Object.assign(new Event(type, { bubbles: true, cancelable: true }), { dataTransfer: dt })));
    fire(pills[2], 'dragstart');
    fire(pills[0], 'dragover');
    fire(pills[0], 'drop');
    expect(e.getState().grouping.columns).toEqual(['qty', 'name', 'city']);
  });

  it('reorders column pills by the keyboard and by dragging, and moves the column', () => {
    const e = make();
    const c = show(<FilterPills engine={e} sections={['columns']} />);
    const labels = () => qa(c, '[data-column-pill] .cg-pill-label').map((x) => x.textContent);
    const order = () => e.getState().visibleColumns.map((x) => x.key);
    expect(labels()).toEqual(['Name', 'Qty', 'City']);
    key(qa(c, '.cg-pill-label')[0], 'ArrowRight', { altKey: true });
    expect(order()).toEqual(['qty', 'name', 'city']);
    expect(labels()).toEqual(['Qty', 'Name', 'City']);
    expect(q(c, '[role="status"]')?.textContent).toBe('Name moved to place 2');
    // Without Alt, or past the end, nothing moves
    key(qa(c, '.cg-pill-label')[0], 'ArrowRight');
    key(qa(c, '.cg-pill-label')[2], 'ArrowRight', { altKey: true });
    expect(order()).toEqual(['qty', 'name', 'city']);
    const pills = qa(c, '[data-column-pill]');
    const dt = { effectAllowed: '', setData: () => undefined, getData: () => '' };
    const fire = (el: Element, type: string) => act(() => void el.dispatchEvent(Object.assign(new Event(type, { bubbles: true, cancelable: true }), { dataTransfer: dt })));
    fire(pills[2], 'dragstart');
    fire(pills[0], 'dragover');
    fire(pills[0], 'drop');
    expect(order()).toEqual(['city', 'qty', 'name']);
  });

  it('has a label for the region and takes its words from localeText', () => {
    const c = show(<FilterPills engine={make()} localeText={{ pillsColumns: 'Spalten' }} sections={['columns']} />);
    expect(q(c, '[role="region"]')?.getAttribute('aria-label')).toBe('Filters, groups and columns');
    expect(c.textContent).toContain('Spalten');
  });
});

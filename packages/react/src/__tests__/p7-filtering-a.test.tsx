import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { CobaltGrid, type CobaltGridApi, type CobaltGridProps } from '../components/CobaltGrid.js';
import type { CobaltGridColumn } from '../components/grid/GridRow.js';
import { menusPart } from '../components/lazyParts.js';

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
const pop = () => document.body.querySelector('.cg-popover') as HTMLElement;

function openFilter(m: ReturnType<typeof mount>, key: string) {
  click(q(m.container, `.cg-header-cell[data-col-key="${key}"] .cg-header-menu-btn`) as HTMLElement);
  click(qa(document.body, '.cg-popover [role="tab"]').find((b) => b.getAttribute('aria-label') === 'Filter') as HTMLElement);
}
const tab = (name: string) => click(qa(pop(), '[role="tab"]').find((b) => b.textContent === name) as HTMLElement);


const floatBox = (m: ReturnType<typeof mount>, title: string) => q<HTMLInputElement>(m.container, `input[aria-label="Filter ${title}"]`) as HTMLInputElement;

describe('floatingFilterComponent', () => {
  it('replaces the box, shows the filter, and sets and clears it', () => {
    const seen: Array<unknown> = [];
    const Mine = ({ filter, setFilter, column }: { filter?: { value?: unknown }; setFilter: (f: { operator: string; value?: unknown } | null) => void; column: { key: string } }) => {
      seen.push(filter?.value);
      return (
        <div data-testid={`mine-${column.key}`}>
          <button type="button" data-act="set" onClick={() => setFilter({ operator: 'gte', value: 30 })}>set</button>
          <button type="button" data-act="clear" onClick={() => setFilter(null)}>clear</button>
        </div>
      );
    };
    const m = mount({ showFloatingFilters: true, columns: cols({ qty: { floatingFilterComponent: Mine as never } }) });
    expect(floatBox(m, 'Qty')).toBeNull();
    expect(floatBox(m, 'Name')).not.toBeNull();
    click(q(m.container, '[data-act="set"]') as HTMLElement);
    expect(m.api.engine.getState().filters).toEqual([{ colKey: 'qty', operator: 'gte', value: 30 }]);
    expect(ids(m)).toEqual([2, 4]);
    expect(seen.at(-1)).toBe(30);
    click(q(m.container, '[data-act="clear"]') as HTMLElement);
    expect(m.api.engine.getState().filters).toEqual([]);
  });

  it('may use hooks', () => {
    const Hooked = ({ setFilter }: { setFilter: (f: { operator: string; value?: unknown } | null) => void }) => {
      const [n, setN] = React.useState(0);
      return (
        <button type="button" data-act="count" onClick={() => { setN(n + 1); setFilter({ operator: 'gt', value: (n + 1) * 10 }); }}>
          {n}
        </button>
      );
    };
    const m = mount({ showFloatingFilters: true, columns: cols({ qty: { floatingFilterComponent: Hooked as never } }) });
    click(q(m.container, '[data-act="count"]') as HTMLElement);
    click(q(m.container, '[data-act="count"]') as HTMLElement);
    expect(m.api.engine.getState().filters).toEqual([{ colKey: 'qty', operator: 'gt', value: 20 }]);
  });
});

describe('AND and OR in the floating filter', () => {
  beforeAll(async () => {
    await menusPart.load();
  });

  it('filters as you type and keeps the box editable', () => {
    const m = mount({ showFloatingFilters: true });
    setValue(floatBox(m, 'Qty'), '>10 AND <50');
    expect(m.api.engine.getState().filters).toEqual([
      { colKey: 'qty', operator: 'gt', value: '10', extraConditions: [{ operator: 'lt', value: '50' }], extraLogic: 'AND' },
    ]);
    expect(ids(m)).toEqual([2, 3]);
    const box = floatBox(m, 'Qty');
    expect(box.readOnly).toBe(false);
    expect(box.value).toBe('>10 AND <50');
    setValue(box, '<15 OR >40');
    expect(ids(m)).toEqual([1, 4]);
    setValue(floatBox(m, 'City'), 'cork OR rome');
    expect(ids(m)).toEqual([1, 4]);
  });

  it('shows a compound filter set from code as text and still locks one it cannot write', () => {
    const m = mount({ showFloatingFilters: true });
    act(() => m.api.engine.setColumnFilter({ colKey: 'qty', operator: 'lt', value: 15, extraConditions: [{ operator: 'gt', value: 40 }], extraLogic: 'OR' }, 'qty'));
    expect(floatBox(m, 'Qty').value).toBe('<15 OR >40');
    expect(floatBox(m, 'Qty').readOnly).toBe(false);
    act(() => m.api.engine.setColumnFilter({ colKey: 'qty', operator: 'lt', value: 15, extraConditions: [{ operator: 'isEmpty' }], extraLogic: 'OR' }, 'qty'));
    expect(floatBox(m, 'Qty').readOnly).toBe(true);
  });
});

describe('valuesFollowFilters', () => {
  const listed = () => qa(pop(), '.cg-check-row:not(.cg-check-row-all) .cg-check-label').map((e) => e.textContent);
  it('lists only values some remaining row holds', () => {
    const m = mount({ columns: cols({ city: { filterParams: { valuesFollowFilters: true } } }), filters: [{ colKey: 'qty', operator: 'gte', value: 20 }] });
    openFilter(m, 'city');
    tab('Values');
    expect(listed()).toEqual(['Cork', 'Oslo', 'Rome']);
    act(() => m.api.engine.setFilters([{ colKey: 'qty', operator: 'gte', value: 40 }]));
    expect(listed()).toEqual(['Rome']);
  });

  it('keeps the values the column\'s own filter names', () => {
    const m = mount({
      columns: cols({ city: { filterParams: { valuesFollowFilters: true } } }),
      filters: [{ colKey: 'city', operator: 'in', value: ['Cork'] }, { colKey: 'qty', operator: 'gte', value: 40 }],
    });
    openFilter(m, 'city');
    tab('Values');
    expect(listed()).toEqual(['Cork', 'Rome']);
  });

  it('lists everything without it', () => {
    const m = mount({ filters: [{ colKey: 'qty', operator: 'gte', value: 40 }] });
    openFilter(m, 'city');
    tab('Values');
    expect(listed()).toEqual(['Cork', 'Oslo', 'Rome']);
  });
});

describe('valueTree', () => {
  const boxes = () => qa<HTMLInputElement>(pop(), '.cg-value-tree input[type="checkbox"]');
  const labels = () => qa(pop(), '.cg-value-tree .cg-check-label').map((e) => e.textContent);
  const toggle = (label: string) => click(qa(pop(), '.cg-tree-row').find((r) => r.querySelector('.cg-check-label')?.textContent === label)!.querySelector('.cg-tree-toggle') as HTMLElement);

  it('groups a date column by year, month and day with tri-state boxes', () => {
    const m = mount({ columns: cols({ day: { filterParams: { valueTree: true } } }) });
    openFilter(m, 'day');
    tab('Values');
    expect(labels()).toEqual(['2024']);
    toggle('2024');
    expect(labels()).toEqual(['2024', 'March', 'April', 'May']);
    toggle('March');
    expect(labels()).toEqual(['2024', 'March', '4', '12', 'April', 'May']);
    // Untick one day: the month and the year are mixed
    click(boxes()[2]);
    expect(m.api.engine.getState().filters).toEqual([{ colKey: 'day', operator: 'in', value: ['2024-03-12', '2024-04-01', '2024-05-20'] }]);
    expect(ids(m)).toEqual([2, 3, 4]);
    expect(boxes().map((b) => b.indeterminate)).toEqual([true, true, false, false, false, false]);
    // A mixed year ticks fully, which clears the filter, and then unticks fully
    click(boxes()[0]);
    expect(m.api.engine.getState().filters).toEqual([]);
    expect(boxes().every((b) => b.checked)).toBe(true);
    click(boxes()[0]);
    expect(boxes().map((b) => b.checked)).toEqual([false, false, false, false, false, false]);
    expect(ids(m)).toEqual([]);
    // Tick a month: the days under it come back
    click(boxes()[1]);
    expect(ids(m)).toEqual([1, 2]);
    expect(boxes().map((b) => b.indeterminate)).toEqual([true, false, false, false, false, false]);
  });

  describe('keyboard', () => {
    const item = (label: string) => qa(pop(), '[role="treeitem"]').find((r) => r.querySelector('.cg-check-label')?.textContent === label) as HTMLElement;
    const press = (el: Element, key: string) =>
      act(() => {
        el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
      });
    const focused = () => (document.activeElement as HTMLElement | null)?.querySelector('.cg-check-label')?.textContent;
    const open = () => {
      const m = mount({ columns: cols({ day: { filterParams: { valueTree: true } } }) });
      openFilter(m, 'day');
      tab('Values');
      return m;
    };

    it('has one tab stop, and arrows move through the open items', () => {
      open();
      expect(qa(pop(), '[role="treeitem"][tabindex="0"]')).toHaveLength(1);
      expect(qa(pop(), '.cg-value-tree input, .cg-value-tree button').every((e) => e.getAttribute('tabindex') === '-1')).toBe(true);
      const year = item('2024');
      act(() => year.focus());
      press(year, 'ArrowRight');
      expect(labels()).toEqual(['2024', 'March', 'April', 'May']);
      expect(year.getAttribute('aria-expanded')).toBe('true');
      // Right on an open branch goes to its first child, Down and Up walk the list
      press(year, 'ArrowRight');
      expect(focused()).toBe('March');
      press(item('March'), 'ArrowDown');
      expect(focused()).toBe('April');
      press(item('April'), 'ArrowUp');
      expect(focused()).toBe('March');
      press(item('March'), 'End');
      expect(focused()).toBe('May');
      press(item('May'), 'Home');
      expect(focused()).toBe('2024');
      expect(qa(pop(), '[role="treeitem"][tabindex="0"]')).toEqual([item('2024')]);
    });

    it('Left closes an open branch, then goes to the parent', () => {
      open();
      const year = item('2024');
      act(() => year.focus());
      press(year, 'ArrowRight');
      press(year, 'ArrowRight');
      press(item('March'), 'ArrowRight');
      expect(labels()).toEqual(['2024', 'March', '4', '12', 'April', 'May']);
      press(item('4'), 'ArrowLeft');
      expect(focused()).toBe('March');
      press(item('March'), 'ArrowLeft');
      expect(labels()).toEqual(['2024', 'March', 'April', 'May']);
      press(item('March'), 'ArrowLeft');
      expect(focused()).toBe('2024');
    });

    it('Space ticks or unticks the item and what is under it', () => {
      const m = open();
      const year = item('2024');
      act(() => year.focus());
      press(year, 'ArrowRight');
      press(item('March'), ' ');
      expect(m.api.engine.getState().filters).toEqual([{ colKey: 'day', operator: 'in', value: ['2024-04-01', '2024-05-20'] }]);
      expect(item('March').getAttribute('aria-checked')).toBe('false');
      expect(year.getAttribute('aria-checked')).toBe('mixed');
      press(item('March'), ' ');
      expect(m.api.engine.getState().filters).toEqual([]);
    });
  });

  it('opens the tree while searching', () => {
    const m = mount({ columns: cols({ day: { filterParams: { valueTree: true } } }) });
    openFilter(m, 'day');
    tab('Values');
    setValue(q<HTMLInputElement>(pop(), 'input[type="search"]') as HTMLInputElement, 'apr');
    expect(labels()).toEqual(['2024', 'April', '1']);
  });

  it('takes the path from a function', () => {
    const where: Record<string, string[]> = { Cork: ['Ireland', 'Munster'], Oslo: ['Norway'], Rome: ['Italy'] };
    const m = mount({ columns: cols({ city: { filterParams: { valueTree: (v) => where[String(v)] ?? null } } }) });
    openFilter(m, 'city');
    tab('Values');
    expect(labels()).toEqual(['Ireland', 'Norway', 'Italy']);
    toggle('Ireland');
    click(boxes()[0]);
    expect(m.api.engine.getState().filters).toEqual([{ colKey: 'city', operator: 'in', value: ['Oslo', 'Rome'] }]);
    expect(ids(m)).toEqual([2, 4]);
  });
});

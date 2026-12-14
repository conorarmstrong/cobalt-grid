import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ColumnDef } from '@cobalt-grid/core';
import '@cobalt-grid/dom/late-all';
import { CobaltGridElement, defineCobaltGridElement, type RowOptions } from '../index';
import { cellFeaturesPart, editingPart, extrasPart, headerPart, menuPart, rowExtrasPart, rowFeaturesPart, selectionPart } from '../parts';
import { S } from '../../../../e2e/element-selectors';

defineCobaltGridElement();
await Promise.all([editingPart.load(), extrasPart.load(), headerPart.load(), menuPart.load(), rowExtrasPart.load(), rowFeaturesPart.load(), cellFeaturesPart.load(), selectionPart.load()]);
await import('../filter-bar');

type Row = Record<string, unknown>;

const q = (el: CobaltGridElement, sel: string) => el.shadowRoot!.querySelector(sel) as HTMLElement;
const qa = (el: CobaltGridElement, sel: string) => Array.from(el.shadowRoot!.querySelectorAll(sel)) as HTMLElement[];

const columns: ColumnDef<Row>[] = [
  { key: 'name', title: 'Name' },
  { key: 'qty', title: 'Qty', dataType: 'number' },
  { key: 'team', title: 'Team' },
  { key: 'day', title: 'Day', dataType: 'date' },
];
const data = (): Row[] => [
  { id: 1, name: 'Ann', qty: 1, team: 'A', day: '2024-01-15' },
  { id: 2, name: 'Bob', qty: 5, team: 'B', day: '2024-01-20' },
  { id: 3, name: 'Cy', qty: 9, team: 'A', day: '2024-03-02' },
  { id: 4, name: 'Di', qty: 12, team: 'B', day: '2025-06-30' },
];

function mount(options?: RowOptions<Row>, attrs: string[] = [], cols: ColumnDef<Row>[] = columns): CobaltGridElement<Row> {
  const el = document.createElement('cobalt-grid') as CobaltGridElement<Row>;
  for (const a of attrs) el.setAttribute(a, '');
  document.body.appendChild(el);
  el.columns = cols;
  el.rows = data();
  if (options) el.rowOptions = options;
  return el;
}

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

describe('AND and OR in a floating filter box', () => {
  it('reads two conditions from one box and shows them as the text that made them', () => {
    const el = mount(undefined, ['floating-filters']);
    const input = qa(el, `${S.filterRow} ${S.filterCell} input`)[1] as HTMLInputElement;
    input.value = '>2 AND <10';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    expect(el.gridEngine.getState().visibleRows.map((r) => r.id)).toEqual([2, 3]);
    expect(el.gridEngine.getState().filters[0]).toMatchObject({ extraLogic: 'AND', extraConditions: [{ operator: 'lt', value: '10' }] });
    expect((qa(el, `${S.filterRow} ${S.filterCell} input`)[1] as HTMLInputElement).value).toBe('>2 AND <10');
  });

  it('reads OR', () => {
    const el = mount(undefined, ['floating-filters']);
    const input = qa(el, `${S.filterRow} ${S.filterCell} input`)[0] as HTMLInputElement;
    input.value = 'Ann OR Di';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    expect(el.gridEngine.getState().visibleRows.map((r) => r.id)).toEqual([1, 4]);
  });
});

describe('the filter box in the column menu', () => {
  it('fires cobalt-filter-opened and cobalt-filter-closed with the menu', () => {
    const el = mount();
    const opened = vi.fn();
    const closed = vi.fn();
    el.addEventListener('cobalt-filter-opened', (e) => opened((e as CustomEvent).detail));
    el.addEventListener('cobalt-filter-closed', (e) => closed((e as CustomEvent).detail));
    el.openColumnMenu('qty');
    expect(opened).toHaveBeenCalledWith({ colKey: 'qty' });
    expect(closed).not.toHaveBeenCalled();
    el.closeMenu();
    expect(closed).toHaveBeenCalledWith({ colKey: 'qty' });
  });

  it('fires for the column a menu moved to, and not for the columns panel', () => {
    const el = mount();
    const events: string[] = [];
    for (const n of ['cobalt-filter-opened', 'cobalt-filter-closed'] as const) el.addEventListener(n, (e) => events.push(`${n}:${(e as CustomEvent).detail.colKey}`));
    el.openColumnMenu('qty');
    el.openColumnMenu('name');
    expect(events).toEqual(['cobalt-filter-opened:qty', 'cobalt-filter-closed:qty', 'cobalt-filter-opened:name']);
  });
});

describe('value lists in the filter menu', () => {
  const checks = (el: CobaltGridElement) => qa(el, '.popover .fp .list label.ck span').map((s) => s.textContent);
  /** The menu opens on the conditions for a column that is not a set column, so the Values tab is pressed */
  const values = (el: CobaltGridElement, key: string) => {
    el.openColumnMenu(key);
    (qa(el, '.popover .seg button')[0] as HTMLButtonElement | undefined)?.click();
  };

  it('lists every value by default', () => {
    const el = mount(undefined, [], [{ key: 'name', title: 'Name' }, { key: 'team', title: 'Team', filterType: 'set' } as ColumnDef<Row>]);
    values(el, 'name');
    expect(checks(el)).toEqual(['Ann', 'Bob', 'Cy', 'Di']);
  });

  it('lists only the values rows that pass the other filters still hold with valuesFollowFilters', () => {
    const el = mount(undefined, [], [{ key: 'name', title: 'Name', filterParams: { valuesFollowFilters: true } } as ColumnDef<Row>, { key: 'team', title: 'Team' }]);
    el.gridEngine.setColumnFilter({ colKey: 'team', operator: 'equals', value: 'A' }, 'team');
    values(el, 'name');
    expect(checks(el)).toEqual(['Ann', 'Cy']);
  });

  it('keeps the values the column own filter names', () => {
    const el = mount(undefined, [], [{ key: 'name', title: 'Name', filterParams: { valuesFollowFilters: true } } as ColumnDef<Row>, { key: 'team', title: 'Team' }]);
    el.gridEngine.setColumnFilter({ colKey: 'team', operator: 'equals', value: 'A' }, 'team');
    el.gridEngine.setColumnFilter({ colKey: 'name', operator: 'in', value: ['Bob', 'Ann'] }, 'name');
    values(el, 'name');
    expect(checks(el)).toEqual(['Ann', 'Bob', 'Cy']);
  });

  it('lists dates as a tree of year, month and day with valueTree, and ticking a node ticks its values', async () => {
    const el = mount(undefined, [], [{ key: 'day', title: 'Day', dataType: 'date', filterParams: { valueTree: true } } as ColumnDef<Row>]);
    values(el, 'day');
    await vi.waitFor(() => expect(q(el, '.popover .vtree')).not.toBeNull());
    const labels = () => qa(el, '.popover .vtree [role=treeitem] > .vrow label span').map((s) => s.textContent);
    expect(labels()).toEqual(['2024', '2025']);
    // Open 2024: its months show
    (q(el, '.popover [data-tree-id] .vtoggle') as HTMLButtonElement).click();
    expect(labels()).toEqual(['2024', 'January', 'March', '2025']);
    // Untick January: the two January days leave the filter
    const january = qa(el, '.popover [role=treeitem]').find((n) => n.querySelector('label span')?.textContent === 'January')!;
    const box = january.querySelector('input') as HTMLInputElement;
    box.checked = false;
    box.dispatchEvent(new Event('change', { bubbles: true }));
    await vi.waitFor(() => expect(el.gridEngine.getState().filters.length).toBe(1));
    expect(el.gridEngine.getState().visibleRows.map((r) => r.id)).toEqual([3, 4]);
  });

  it('shows a tree of the path a function gives', async () => {
    const el = mount(undefined, [], [{ key: 'name', title: 'Name', filterParams: { valueTree: (v: unknown) => [String(v)[0] === 'A' || String(v)[0] === 'B' ? 'AB' : 'CD', String(v)] } } as ColumnDef<Row>]);
    values(el, 'name');
    await vi.waitFor(() => expect(q(el, '.popover .vtree')).not.toBeNull());
    expect(qa(el, '.popover .vtree [role=treeitem] > .vrow label span').map((s) => s.textContent)).toEqual(['AB', 'CD']);
  });
});

describe('filter pills', () => {
  const settle = () => new Promise((r) => setTimeout(r, 20));
  const label = (el: CobaltGridElement) => qa(el, '.fbar .pill .plabel').map((p) => p.textContent);

  it('draws no bar, and loads nothing, until the option is set', () => {
    const el = mount();
    expect(q(el, '.fbar')).toBeNull();
  });

  it('shows a pill for each filter, the expression and the search, and the x removes it', async () => {
    const el = mount({ filterPills: ['filters'] });
    await settle();
    el.gridEngine.setColumnFilter({ colKey: 'qty', operator: 'gt', value: 4 }, 'qty');
    el.gridEngine.setQuickSearch('b');
    el.gridEngine.setCompoundFilter({ logic: 'OR', conditions: [{ colKey: 'name', operator: 'equals', value: 'Ann' }, { colKey: 'name', operator: 'equals', value: 'Bob' }] });
    await settle();
    expect(label(el)).toEqual(['Qty: >4', expect.stringContaining('Expression'), 'Search: b']);
    (qa(el, '.fbar .px')[0] as HTMLButtonElement).click();
    expect(el.gridEngine.getState().filters).toEqual([]);
    (qa(el, '.fbar .px')[0] as HTMLButtonElement).click();
    expect(el.gridEngine.getState().compoundFilter).toBeNull();
    (qa(el, '.fbar .px')[0] as HTMLButtonElement).click();
    expect(el.gridEngine.getState().quickSearch).toBe('');
  });

  it('says so when no filter is set', async () => {
    const el = mount({ filterPills: true });
    await settle();
    expect(q(el, '.fbar [aria-label="Filters"]')?.textContent).toContain('No filters are set.');
  });

  it('opens the column menu from the label of a filter pill', async () => {
    const el = mount({ filterPills: ['filters'] });
    await settle();
    el.gridEngine.setColumnFilter({ colKey: 'qty', operator: 'gt', value: 4 }, 'qty');
    await settle();
    (qa(el, '.fbar .plabel')[0] as HTMLButtonElement).click();
    expect(q(el, '.popover')).not.toBeNull();
    expect(q(el, '.popover')!.getAttribute('aria-label')).toContain('Qty');
  });

  it('shows group pills that ungroup, add a group and move by Alt and the arrows', async () => {
    const el = mount({ filterPills: ['groups'] });
    await settle();
    const select = q(el, '.fbar select') as HTMLSelectElement;
    select.value = 'team';
    select.dispatchEvent(new Event('change'));
    select.value = 'name';
    el.gridEngine.setGrouping({ columns: ['team', 'name'] });
    await settle();
    expect(label(el)).toEqual(['Team', 'Name']);
    const first = qa(el, '.fbar .plabel')[0];
    first.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', altKey: true, bubbles: true, cancelable: true }));
    expect(el.gridEngine.getState().grouping.columns).toEqual(['name', 'team']);
    await settle();
    (qa(el, '.fbar .px')[0] as HTMLButtonElement).click();
    expect(el.gridEngine.getState().grouping.columns).toEqual(['team']);
  });

  it('shows a pill for each shown column, which hides it', async () => {
    const el = mount({ filterPills: ['columns'] });
    await settle();
    expect(label(el)).toEqual(['Name', 'Qty', 'Team', 'Day']);
    (qa(el, '.fbar .px')[1] as HTMLButtonElement).click();
    expect(el.gridEngine.getState().hiddenColumns.has('qty')).toBe(true);
    await settle();
    expect(label(el)).toEqual(['Name', 'Team', 'Day']);
  });

  it('goes away when the option is taken away', async () => {
    const el = mount({ filterPills: true });
    await settle();
    expect(q(el, '.fbar')).not.toBeNull();
    el.rowOptions = { frozenRows: 0 };
    expect(q(el, '.fbar')).toBeNull();
  });
});

describe('the filter expression box', () => {
  const settle = () => new Promise((r) => setTimeout(r, 20));
  const box = (el: CobaltGridElement) => q(el, '.fbar .xin') as HTMLInputElement;

  it('applies a line that reads, and leaves the filter alone for one that does not', async () => {
    const el = mount({ filterExpression: true });
    await settle();
    box(el).value = '[Qty] > 4 AND [Team] = "A"';
    box(el).dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    expect(el.gridEngine.getState().visibleRows.map((r) => r.id)).toEqual([3]);
    box(el).value = '[Qty] >';
    box(el).dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    expect(box(el).getAttribute('aria-invalid')).toBe('true');
    expect(q(el, '.fbar .xnote').textContent).not.toBe('');
    expect(el.gridEngine.getState().visibleRows.map((r) => r.id)).toEqual([3]);
  });

  it('applies after a short pause while typing', async () => {
    vi.useFakeTimers();
    try {
      const el = mount({ filterExpression: true });
      await vi.advanceTimersByTimeAsync(50);
      box(el).value = '[Name] = "Bob"';
      box(el).dispatchEvent(new Event('input', { bubbles: true }));
      expect(el.gridEngine.getState().compoundFilter).toBeNull();
      await vi.advanceTimersByTimeAsync(300);
      expect(el.gridEngine.getState().visibleRows.map((r) => r.id)).toEqual([2]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('shows a filter set from elsewhere as text', async () => {
    const el = mount({ filterExpression: true });
    await settle();
    el.gridEngine.setCompoundFilter({ logic: 'AND', conditions: [{ colKey: 'qty', operator: 'gt', value: 4 }] });
    await settle();
    expect(box(el).value).toContain('[Qty]');
  });
});

describe('saved filters', () => {
  const settle = () => new Promise((r) => setTimeout(r, 20));
  const names = (el: CobaltGridElement) => qa(el, '.fbar .sname').map((b) => b.textContent);

  it('saves the current filters under a name, applies them and deletes them', async () => {
    const onChange = vi.fn();
    const el = mount({ savedFilters: { onChange } });
    await settle();
    expect(q(el, '.fbar .srow')!.textContent).toContain('No saved filters yet.');
    el.gridEngine.setColumnFilter({ colKey: 'qty', operator: 'gt', value: 4 }, 'qty');
    await settle();
    const input = q(el, '.fbar .srow input') as HTMLInputElement;
    input.value = 'Big';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    expect(names(el)).toEqual(['Big']);
    expect(onChange).toHaveBeenCalledWith([{ name: 'Big', filters: [{ colKey: 'qty', operator: 'gt', value: 4 }], compoundFilter: null, quickSearch: '' }]);
    el.gridEngine.clearFilters();
    await settle();
    (qa(el, '.fbar .sname')[0] as HTMLButtonElement).click();
    expect(el.gridEngine.getState().filters).toMatchObject([{ colKey: 'qty', operator: 'gt', value: 4 }]);
    await settle();
    (qa(el, '.fbar .sx')[0] as HTMLButtonElement).click();
    expect(names(el)).toEqual([]);
  });

  it('saves nothing when no filter is set, and a name used twice replaces the first', async () => {
    const el = mount({ savedFilters: true });
    await settle();
    const input = () => q(el, '.fbar .srow input') as HTMLInputElement;
    input().value = 'None';
    input().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    expect(names(el)).toEqual([]);
    el.gridEngine.setQuickSearch('a');
    await settle();
    input().value = 'Mine';
    input().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    el.gridEngine.setQuickSearch('b');
    await settle();
    input().value = 'mine';
    input().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    expect(names(el)).toEqual(['mine']);
  });

  it('keeps the list in the storage under the key, and reads it when the bar is drawn', async () => {
    const memory = new Map<string, string>();
    const storage = { getItem: (k: string) => memory.get(k) ?? null, setItem: (k: string, v: string) => void memory.set(k, v) };
    memory.set('k', JSON.stringify([{ name: 'Old', filters: [], compoundFilter: null, quickSearch: 'x' }]));
    const el = mount({ savedFilters: { storageKey: 'k', storage } });
    await settle();
    expect(names(el)).toEqual(['Old']);
    el.gridEngine.setQuickSearch('y');
    await settle();
    const input = q(el, '.fbar .srow input') as HTMLInputElement;
    input.value = 'New';
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    expect(JSON.parse(memory.get('k')!).map((f: { name: string }) => f.name)).toEqual(['Old', 'New']);
  });
});

describe('the group panel options', () => {
  const settle = () => new Promise((r) => setTimeout(r, 30));

  it('shows the panel with groupPanelShow always, and hides it with never', async () => {
    const el = mount({ groupPanelShow: 'always' });
    await settle();
    expect(el.hasAttribute('group-panel')).toBe(true);
    expect(q(el, '.gpanel').hidden).toBe(false);
    el.rowOptions = { groupPanelShow: 'never' };
    await settle();
    expect(el.hasAttribute('group-panel')).toBe(false);
    expect(q(el, '.gpanel').hidden).toBe(true);
  });

  it('shows it only while the grid is grouped with onlyWhenGrouping', async () => {
    const el = mount({ groupPanelShow: 'onlyWhenGrouping' });
    await settle();
    expect(el.hasAttribute('group-panel')).toBe(false);
    el.gridEngine.setGrouping({ columns: ['team'] });
    await settle();
    expect(el.hasAttribute('group-panel')).toBe(true);
    el.gridEngine.setGrouping({ columns: [] });
    await settle();
    expect(el.hasAttribute('group-panel')).toBe(false);
  });

  it('puts the panel below the grid with groupPanelPosition bottom', async () => {
    const el = mount({ groupPanelShow: 'always', groupPanelPosition: 'bottom' });
    await settle();
    const panel = q(el, '.gpanel');
    expect(panel.previousElementSibling?.querySelector('.grid')).not.toBeNull();
  });
});

describe('tree guide lines', () => {
  it('is set through the engine and put on the grid as a class', () => {
    const el = mount();
    el.gridEngine.setTreeData({ enabled: true, guideLines: true, parentIdField: 'parent' } as never);
    expect(q(el, S.viewport).classList.contains('cg-tree-guided')).toBe(true);
  });
});

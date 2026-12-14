/* eslint-disable @typescript-eslint/no-explicit-any -- the element is driven through properties its type does not carry in these tests */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { COLUMN_DRAG_MIME as DOM_MIME } from '../../../dom/src/gestures/column-reorder';
import { CobaltGridElement, defineCobaltGridElement } from '../index';
import { COLUMN_DRAG_MIME } from '../ext/sidebar-columns';

defineCobaltGridElement();
vi.setConfig({ testTimeout: 30_000 });
const until = <R>(fn: () => R | Promise<R>) => vi.waitFor(fn, { timeout: 8000 });

type El = CobaltGridElement<Record<string, unknown>> & Record<string, any>;
type Rec = Record<string, unknown>;

const COLUMNS = [
  { key: 'region', title: 'Region', width: 100 },
  { key: 'product', title: 'Product', width: 100 },
  { key: 'amount', title: 'Amount', width: 100, dataType: 'number' as const },
];
const ROWS = [
  { id: 1, region: 'North', product: 'A', amount: 10 },
  { id: 2, region: 'North', product: 'B', amount: 20 },
  { id: 3, region: 'South', product: 'A', amount: 30 },
  { id: 4, region: 'South', product: 'B', amount: 40 },
];
const q = (el: Element, sel: string) => el.shadowRoot!.querySelector(sel) as HTMLElement | null;
const all = (el: Element, sel: string) => [...el.shadowRoot!.querySelectorAll<HTMLElement>(sel)];
const flush = (ms = 20) => new Promise<void>((r) => setTimeout(r, ms));
const click = (e: Element | null) => (e as HTMLElement).click();
const tab = (el: El, key: string) => q(el, `.cg-sb-tab[data-panel="${key}"]`)!;
const btn = (el: El, k: string) => q(el, `[data-k="${k}"]`)!;
const keysOf = (el: El) => el.gridEngine.getState().columnOrder.join();
afterEach(() => document.body.replaceChildren());

async function mount(sideBar: unknown, attrs: Record<string, string> = {}): Promise<El> {
  const el = document.createElement('cobalt-grid') as El;
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  document.body.appendChild(el);
  el.columns = COLUMNS;
  el.rows = ROWS;
  if (sideBar !== undefined) el.sideBar = sideBar;
  await until(() => expect(q(el, '.cg-sb-strip')).not.toBeNull());
  return el;
}
async function openPanel(el: El, key: string, ready: string): Promise<void> {
  click(tab(el, key));
  await until(() => expect(q(el, ready)).not.toBeNull());
}

describe('the side bar', () => {
  it('draws nothing and loads nothing until sideBar is set', async () => {
    const el = document.createElement('cobalt-grid') as El;
    document.body.appendChild(el);
    el.columns = COLUMNS;
    el.rows = ROWS;
    await flush(60);
    expect(q(el, '.cg-sb')).toBeNull();
    expect(q(el, '.cg-side-row')).toBeNull();
  });

  it('holds the same drag type as the header', () => {
    expect(COLUMN_DRAG_MIME).toBe(DOM_MIME);
  });

  it('puts a strip of toggle buttons beside the rows, with the toolbar role and the panels of the React grid', async () => {
    const el = await mount(true);
    const strip = q(el, '.cg-sb-strip')!;
    expect(strip.getAttribute('role')).toBe('toolbar');
    expect(strip.getAttribute('aria-orientation')).toBe('vertical');
    expect(strip.getAttribute('aria-label')).toBe('Side bar');
    expect(all(el, '.cg-sb-tab[data-panel]').map((b) => b.dataset.panel)).toEqual(['columns', 'filters', 'pivot']);
    expect(all(el, '.cg-sb-tab[data-panel]').map((b) => b.getAttribute('aria-expanded'))).toEqual(['false', 'false', 'false']);
    // The rows and the bar share a row of the layout, which narrows the rows
    const row = q(el, '.cg-side-row')!;
    expect([...row.children].map((c) => c.className.split(' ')[0])).toEqual(['gridbox', 'cg-side-slot']);
    expect(q(el, '.cg-sb-panel')).toBeNull();
  });

  it('toggles a panel with aria-expanded and aria-controls, and closes it from its button, and with Escape, giving the focus back', async () => {
    const el = await mount(true);
    const events: unknown[] = [];
    el.addEventListener('cobalt-side-bar-change', (e: Event) => events.push((e as CustomEvent).detail));
    await openPanel(el, 'columns', '.cg-sb-list');
    const panel = q(el, '.cg-sb-panel')!;
    expect(tab(el, 'columns').getAttribute('aria-expanded')).toBe('true');
    expect(tab(el, 'columns').getAttribute('aria-controls')).toBe(panel.id);
    expect(panel.getAttribute('role')).toBe('region');
    expect(q(el, `#${panel.getAttribute('aria-labelledby')}`)!.textContent).toBe('Columns');
    expect(panel.style.width).toBe('280px');
    // Another tab replaces the panel
    click(tab(el, 'filters'));
    await until(() => expect(q(el, '.cg-sb-filters')).not.toBeNull());
    expect(all(el, '.cg-sb-panel')).toHaveLength(1);
    expect(tab(el, 'columns').getAttribute('aria-expanded')).toBe('false');
    // Escape inside the panel
    q(el, '.cg-sb-fbody, .cg-sb-ftoggle')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    expect(q(el, '.cg-sb-panel')).toBeNull();
    expect(el.shadowRoot!.activeElement).toBe(tab(el, 'filters'));
    // The close button
    click(tab(el, 'columns'));
    click(q(el, '.cg-sb-head .cg-sb-tab'));
    expect(q(el, '.cg-sb-panel')).toBeNull();
    expect(events).toEqual([{ open: 'columns' }, { open: 'filters' }, { open: null }, { open: 'columns' }, { open: null }]);
  });

  it('sits at the start or the end, and takes a width', async () => {
    const el = await mount({ position: 'start', width: 320 });
    expect(q(el, '.cg-sb')!.classList.contains('cg-sb-start')).toBe(true);
    click(tab(el, 'columns'));
    expect(q(el, '.cg-sb-panel')!.style.width).toBe('320px');
    el.sideBar = { position: 'end', width: 200, open: 'columns' };
    await until(() => expect(q(el, '.cg-sb')!.classList.contains('cg-sb-end')).toBe(true));
    expect(q(el, '.cg-sb-panel')!.style.width).toBe('200px');
  });

  it('follows the layout direction: the strip is at the start edge in right to left', async () => {
    const el = await mount({ position: 'start' }, { dir: 'rtl' });
    expect(q(el, '.wrap')!.getAttribute('dir')).toBe('rtl');
    expect(q(el, '.cg-sb')!.classList.contains('cg-sb-start')).toBe(true);
  });

  it('opens the panel named by open, follows it as it changes, and lets the app hold the panel with onOpenChange', async () => {
    const el = await mount({ open: 'filters' });
    await until(() => expect(q(el, '.cg-sb-filters')).not.toBeNull());
    el.sideBar = { open: null };
    await until(() => expect(q(el, '.cg-sb-panel')).toBeNull());
    const seen: Array<string | null> = [];
    el.sideBar = { open: null, onOpenChange: (k: string | null) => seen.push(k) };
    click(tab(el, 'columns'));
    await flush();
    // The app has not set open, so the panel stays shut
    expect(seen).toEqual(['columns']);
    expect(q(el, '.cg-sb-panel')).toBeNull();
    el.sideBar = { open: 'columns', onOpenChange: (k: string | null) => seen.push(k) };
    await until(() => expect(q(el, '.cg-sb-list')).not.toBeNull());
  });

  it('switches on from the side-bar attribute, and goes with the property and the attribute', async () => {
    const el = await mount(undefined, { 'side-bar': '' });
    expect(all(el, '.cg-sb-tab[data-panel]')).toHaveLength(3);
    el.removeAttribute('side-bar');
    await until(() => expect(q(el, '.cg-sb')!.hidden).toBe(true));
    el.sideBar = true;
    await until(() => expect(q(el, '.cg-sb')!.hidden).toBe(false));
    el.sideBar = false;
    await until(() => expect(q(el, '.cg-sb')!.hidden).toBe(true));
  });

  it('picks panels by name, leaves out names it lacks, and draws panels of your own', async () => {
    const closed = vi.fn();
    const el = await mount({
      panels: ['filters', 'nope', { key: 'mine', title: 'Mine', icon: 'M', render: ({ state, close }: any) => { const b = document.createElement('button'); b.id = 'mine-btn'; b.textContent = `${state.columns.length} columns`; b.onclick = close; return Object.assign(b, { }); } }, { key: 'text', title: 'Text', render: () => 'plain words' }, { key: 'clean', title: 'Clean', render: () => closed }],
    });
    expect(all(el, '.cg-sb-tab[data-panel]').map((b) => b.dataset.panel)).toEqual(['filters', 'mine', 'text', 'clean']);
    expect(tab(el, 'mine').textContent).toBe('M');
    expect(tab(el, 'mine').title).toBe('Mine');
    click(tab(el, 'mine'));
    expect(q(el, '#mine-btn')!.textContent).toBe('3 columns');
    click(q(el, '#mine-btn'));
    expect(q(el, '.cg-sb-panel')).toBeNull();
    click(tab(el, 'text'));
    expect(q(el, '.cg-sb-body')!.textContent).toBe('plain words');
    click(tab(el, 'clean'));
    expect(closed).not.toHaveBeenCalled();
    click(tab(el, 'clean'));
    expect(closed).toHaveBeenCalledTimes(1);
  });

  it('opens and closes from code, and says which panel is open', async () => {
    const el = await mount(true);
    const events: unknown[] = [];
    el.addEventListener('cobalt-side-bar-change', (e: Event) => events.push((e as CustomEvent).detail));
    await el.openSideBar();
    expect(await el.getSideBarPanel()).toBe('columns');
    await el.openSideBar('pivot');
    expect(await el.getSideBarPanel()).toBe('pivot');
    await el.openSideBar('nope');
    expect(await el.getSideBarPanel()).toBe('pivot');
    await el.closeSideBar();
    expect(await el.getSideBarPanel()).toBeNull();
    expect(events).toEqual([{ open: 'columns' }, { open: 'pivot' }, { open: null }]);
  });
});

describe('the columns panel', () => {
  it('lists the columns with a checkbox each that shows or hides the column, and keeps the first column', async () => {
    const el = await mount(true);
    await openPanel(el, 'columns', '.cg-sb-list');
    expect(all(el, '.cg-sb-item .cg-sb-label').map((l) => l.textContent)).toEqual(['Region', 'Product', 'Amount']);
    const box = btn(el, 'show:product') as HTMLInputElement;
    expect(box.checked).toBe(true);
    box.checked = false;
    box.dispatchEvent(new Event('change'));
    expect(el.gridEngine.getState().hiddenColumns.has('product')).toBe(true);
    expect((btn(el, 'show:product') as HTMLInputElement).checked).toBe(false);
    click(q(el, '.cg-sb-text[data-k="hide-all"]'));
    expect(el.gridEngine.getState().hiddenColumns.has('amount')).toBe(true);
    expect(el.gridEngine.getState().hiddenColumns.has('region')).toBe(false);
    click(q(el, '.cg-sb-text[data-k="show-all"]'));
    expect(el.gridEngine.getState().hiddenColumns.size).toBe(0);
  });

  it('searches the titles', async () => {
    const el = await mount(true);
    await openPanel(el, 'columns', '.cg-sb-list');
    const input = q(el, '.cg-sb-tool input[type=search]') as HTMLInputElement;
    input.value = 'amo';
    input.dispatchEvent(new Event('input'));
    expect(all(el, '.cg-sb-item .cg-sb-label').map((l) => l.textContent)).toEqual(['Amount']);
  });

  it('moves a searched column one place in the whole order', async () => {
    const el = await mount(true);
    await openPanel(el, 'columns', '.cg-sb-list');
    const input = q(el, '.cg-sb-tool input[type=search]') as HTMLInputElement;
    input.value = 'amo';
    input.dispatchEvent(new Event('input'));
    expect((btn(el, 'up:amount') as HTMLButtonElement).disabled).toBe(false);
    click(btn(el, 'up:amount'));
    expect(keysOf(el)).toBe('region,amount,product');
  });

  it('moves a column with the buttons, which keep the focus, and the first and last cannot move off the list', async () => {
    const el = await mount(true);
    await openPanel(el, 'columns', '.cg-sb-list');
    expect((btn(el, 'up:region') as HTMLButtonElement).disabled).toBe(true);
    expect((btn(el, 'down:amount') as HTMLButtonElement).disabled).toBe(true);
    (btn(el, 'down:region') as HTMLElement).focus();
    click(btn(el, 'down:region'));
    expect(keysOf(el)).toBe('product,region,amount');
    expect(el.shadowRoot!.activeElement).toBe(btn(el, 'down:region'));
    expect(all(el, '.cg-sb-item .cg-sb-label').map((l) => l.textContent)).toEqual(['Product', 'Region', 'Amount']);
    click(btn(el, 'up:amount'));
    expect(keysOf(el)).toBe('product,amount,region');
    expect(btn(el, 'up:amount').getAttribute('aria-label')).toBe('Move up: Amount');
  });

  it('reorders by dragging a row onto another', async () => {
    const el = await mount(true);
    await openPanel(el, 'columns', '.cg-sb-list');
    const rows = all(el, '.cg-sb-item');
    const data = new Map<string, string>();
    const dt = { effectAllowed: '', types: [COLUMN_DRAG_MIME], setData: (k: string, v: string) => data.set(k, v), getData: (k: string) => data.get(k) ?? '' };
    const fire = (node: Element, type: string, init: Rec = {}) => node.dispatchEvent(Object.assign(new Event(type, { bubbles: true, cancelable: true }), { dataTransfer: dt, clientY: 0, ...init }));
    fire(rows[2], 'dragstart');
    // jsdom has no layout, so every box is empty and the pointer is at its middle: that is the lower half
    fire(rows[0], 'dragover');
    fire(rows[0], 'drop');
    expect(keysOf(el)).toBe('region,amount,product');
  });

  it('pins, and groups, and takes a column dragged from a header into the Row groups area', async () => {
    const el = await mount(true);
    await openPanel(el, 'columns', '.cg-sb-list');
    click(btn(el, 'pin:product'));
    expect(el.gridEngine.getState().pinnedColumns.product).toBe('left');
    expect(btn(el, 'pin:product').getAttribute('aria-pressed')).toBe('true');
    click(btn(el, 'pin:product'));
    expect(el.gridEngine.getState().pinnedColumns.product).toBeFalsy();
    click(btn(el, 'group:region'));
    expect(el.gridEngine.getState().grouping.columns).toEqual(['region']);
    expect(btn(el, 'group:region').getAttribute('aria-pressed')).toBe('true');
    expect(q(el, '.cg-sb-area')!.textContent).toContain('Region');
    const area = q(el, '.cg-sb-area')!;
    const dt = { types: [COLUMN_DRAG_MIME], getData: () => 'product' };
    area.dispatchEvent(Object.assign(new Event('drop', { bubbles: true, cancelable: true }), { dataTransfer: dt }));
    expect(el.gridEngine.getState().grouping.columns).toEqual(['region', 'product']);
    click(btn(el, 'rm:Row groups:region'));
    expect(el.gridEngine.getState().grouping.columns).toEqual(['product']);
  });

  it('does not offer to pin, hide or group a column that says no', async () => {
    const el = document.createElement('cobalt-grid') as El;
    document.body.appendChild(el);
    el.columns = [{ key: 'a', title: 'A', lockPinned: true, lockVisible: true, groupable: false }, { key: 'b', title: 'B' }];
    el.rows = [{ id: 1, a: 1, b: 2 }];
    el.sideBar = { panels: ['columns'], open: 'columns' };
    await until(() => expect(q(el, '.cg-sb-list')).not.toBeNull());
    expect((btn(el, 'pin:a') as HTMLButtonElement).disabled).toBe(true);
    expect((btn(el, 'show:a') as HTMLInputElement).disabled).toBe(true);
    expect((btn(el, 'group:a') as HTMLButtonElement).disabled).toBe(true);
    expect((btn(el, 'group:b') as HTMLButtonElement).disabled).toBe(false);
  });

  it('has Pivot mode, with value and label buttons, and the Values and Column labels areas', async () => {
    const el = await mount(true);
    await openPanel(el, 'columns', '.cg-sb-list');
    expect(q(el, '[data-k="value:amount"]')).toBeNull();
    const mode = btn(el, 'pivot-mode') as HTMLInputElement;
    mode.checked = true;
    mode.dispatchEvent(new Event('change'));
    expect(el.gridEngine.getState().pivot.enabled).toBe(true);
    expect(all(el, '.cg-sb-area-title').map((a) => a.textContent)).toEqual(['Row groups', 'Values', 'Column labels']);
    click(btn(el, 'group:region'));
    expect(el.gridEngine.getState().pivot.rowGroupColumns).toEqual(['region']);
    click(btn(el, 'value:amount'));
    expect(el.gridEngine.getState().pivot.valueColumns).toEqual([{ colKey: 'amount', aggFunc: 'sum' }]);
    const agg = btn(el, 'agg:amount') as HTMLSelectElement;
    agg.value = 'max';
    agg.dispatchEvent(new Event('change'));
    expect(el.gridEngine.getState().pivot.valueColumns[0].aggFunc).toBe('max');
    click(btn(el, 'label:product'));
    expect(el.gridEngine.getState().pivot.pivotColumns).toEqual(['product']);
    click(btn(el, 'rm:Column labels:product'));
    expect(el.gridEngine.getState().pivot.pivotColumns).toEqual([]);
    click(btn(el, 'value:amount'));
    expect(el.gridEngine.getState().pivot.valueColumns).toEqual([]);
  });
});

describe('the filters panel', () => {
  it('lists the filterable columns, each with an editor that opens under its name', async () => {
    const el = await mount(true);
    await openPanel(el, 'filters', '.cg-sb-filters');
    expect(all(el, '.cg-sb-ftitle').map((c) => c.textContent)).toEqual(['Region', 'Product', 'Amount']);
    const toggle = btn(el, 'toggle:amount');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    click(toggle);
    expect(btn(el, 'toggle:amount').getAttribute('aria-expanded')).toBe('true');
    const body = q(el, `#${btn(el, 'toggle:amount').getAttribute('aria-controls')}`)!;
    expect(body.querySelector('.fp')).not.toBeNull();
    click(btn(el, 'toggle:amount'));
    expect(q(el, '.cg-sb-fbody')).toBeNull();
  });

  it('sets a condition filter, shows its summary, and removes it from the column row and with Clear filters', async () => {
    const el = await mount(true);
    await openPanel(el, 'filters', '.cg-sb-filters');
    click(btn(el, 'toggle:amount'));
    const body = q(el, '.cg-sb-fbody')!;
    const input = body.querySelector<HTMLInputElement>('input[type=number]')!;
    input.focus();
    input.value = '20';
    input.dispatchEvent(new Event('input'));
    expect(el.gridEngine.getState().filters).toEqual([{ colKey: 'amount', operator: 'equals', value: '20' }]);
    expect(q(el, '[data-sum="amount"]')!.textContent).not.toBe('');
    expect((btn(el, 'rm:amount') as HTMLElement).hidden).toBe(false);
    expect((btn(el, 'rm:region') as HTMLElement).hidden).toBe(true);
    // The box the person types in is kept as the state follows
    expect(q(el, '.cg-sb-fbody input[type=number]')).toBe(input);
    click(btn(el, 'rm:amount'));
    expect(el.gridEngine.getState().filters).toEqual([]);
    expect(q(el, '.cg-sb-fbody input[type=number]')!.value).toBe('');
    el.gridEngine.setColumnFilter({ colKey: 'region', operator: 'equals', value: 'North' });
    const clear = q(el, '.cg-sb-foot, .cg-sb-row .cg-sb-text:last-child') as HTMLButtonElement;
    expect(clear.disabled).toBe(false);
    click(clear);
    expect(el.gridEngine.getState().filters).toEqual([]);
    expect(clear.disabled).toBe(true);
  });

  it('lists the values of a column and filters by the ones ticked', async () => {
    const el = await mount(true);
    await openPanel(el, 'filters', '.cg-sb-filters');
    click(btn(el, 'toggle:region'));
    const seg = [...el.shadowRoot!.querySelectorAll<HTMLElement>('.fp [role=tab]')];
    expect(seg.map((b) => b.textContent)).toEqual(['Values', 'Condition']);
    click(seg[0]);
    const boxes = [...el.shadowRoot!.querySelectorAll<HTMLInputElement>('.fp .list input[type=checkbox]')];
    expect(boxes).toHaveLength(2);
    boxes[1].checked = false;
    boxes[1].dispatchEvent(new Event('change'));
    expect(el.gridEngine.getState().filters).toEqual([{ colKey: 'region', operator: 'in', value: ['North'] }]);
  });

  it('draws the editor again when a filter is set from outside it', async () => {
    const el = await mount(true);
    await openPanel(el, 'filters', '.cg-sb-filters');
    click(btn(el, 'toggle:amount'));
    const first = q(el, '.cg-sb-fbody input[type=number]') as HTMLInputElement;
    el.gridEngine.setColumnFilter({ colKey: 'amount', operator: 'gt', value: 15 });
    const next = q(el, '.cg-sb-fbody input[type=number]') as HTMLInputElement;
    expect(next).not.toBe(first);
    expect(next.value).toBe('15');
  });

  it('has the quick search, and searches the columns', async () => {
    const el = await mount(true);
    await openPanel(el, 'filters', '.cg-sb-filters');
    const [quick, find] = all(el, '.cg-sb-tool > input[type=search]') as HTMLInputElement[];
    quick.value = 'south';
    quick.dispatchEvent(new Event('input'));
    expect(el.gridEngine.getState().quickSearch).toBe('south');
    find.value = 'prod';
    find.dispatchEvent(new Event('input'));
    expect(all(el, '.cg-sb-ftitle').map((c) => c.textContent)).toEqual(['Product']);
  });

  it('raises the filter opened and closed events with ui sideBar', async () => {
    const el = await mount(true);
    const seen: string[] = [];
    el.addEventListener('cobalt-filter-opened', (e: Event) => seen.push(`open ${JSON.stringify((e as CustomEvent).detail)}`));
    el.addEventListener('cobalt-filter-closed', (e: Event) => seen.push(`close ${JSON.stringify((e as CustomEvent).detail)}`));
    click(tab(el, 'filters'));
    click(tab(el, 'columns'));
    await flush();
    expect(seen).toEqual(['open {"ui":"sideBar"}', 'close {"ui":"sideBar"}']);
  });

  it('keeps saved filters at the top, with the element\'s own saved filters code, and the expression box', async () => {
    const list: unknown[] = [];
    const el = await mount({ savedFilters: { onChange: (l: unknown[]) => list.splice(0, list.length, ...l) }, filterExpression: true });
    const changes: unknown[] = [];
    el.addEventListener('cobalt-saved-filters-change', (e: Event) => changes.push((e as CustomEvent).detail));
    await openPanel(el, 'filters', '.fbar');
    expect(q(el, '.fbar .xin')).not.toBeNull();
    el.gridEngine.setColumnFilter({ colKey: 'region', operator: 'equals', value: 'North' });
    const name = q(el, '.fbar .srow input') as HTMLInputElement;
    name.value = 'North only';
    click(q(el, '.fbar .srow .plabel'));
    expect(list).toHaveLength(1);
    expect(changes).toHaveLength(1);
    expect(q(el, '.fbar .sname')!.textContent).toBe('North only');
    el.gridEngine.clearFilters();
    click(q(el, '.fbar .sname'));
    expect(el.gridEngine.getState().filters).toEqual([{ colKey: 'region', operator: 'equals', value: 'North' }]);
    click(q(el, '.fbar .sx'));
    expect(list).toEqual([]);
  });

  it('has no saved filters or expression box unless asked for', async () => {
    const el = await mount(true);
    await openPanel(el, 'filters', '.cg-sb-filters');
    await flush(50);
    expect(q(el, '.fbar')).toBeNull();
  });
});

describe('the pivot panel and the groups panel', () => {
  it('draws the pivot panel in the side bar, and under the grid again when it closes with pivot-panel set', async () => {
    const el = await mount(true, { 'pivot-panel': '' });
    await until(() => expect(q(el, '.cg-pivot-host .cg-pivot-panel')).not.toBeNull());
    click(tab(el, 'pivot'));
    await until(() => expect(q(el, '.cg-sb-body .cg-pivot-panel')).not.toBeNull());
    expect(q(el, '.cg-pivot-host')).toBeNull();
    el.gridEngine.setPivot({ rowGroupColumns: ['region'], valueColumns: [{ colKey: 'amount', aggFunc: 'sum' }] });
    await until(() => expect(q(el, '.cg-sb-body [data-k="agg:amount"]')).not.toBeNull());
    click(tab(el, 'pivot'));
    await until(() => expect(q(el, '.cg-pivot-host .cg-pivot-panel')).not.toBeNull());
    expect(q(el, '.cg-sb-body')).toBeNull();
  });

  it('starts the pivot part for a panel on its own, and takes the panel away when it closes', async () => {
    const el = await mount(true);
    click(tab(el, 'pivot'));
    await until(() => expect(q(el, '.cg-sb-body .cg-pivot-panel')).not.toBeNull());
    click(tab(el, 'pivot'));
    await flush(50);
    expect(q(el, '.cg-pivot-panel')).toBeNull();
  });

  it('draws the Row groups panel when it is named', async () => {
    const el = await mount({ panels: ['groups'] });
    await openPanel(el, 'groups', '.cg-sb-tool');
    expect(q(el, '.cg-sb-panel strong')!.textContent).toBe('Row groups');
    const sel = btn(el, 'add-group') as HTMLSelectElement;
    sel.value = 'region';
    sel.dispatchEvent(new Event('change'));
    expect(el.gridEngine.getState().grouping.columns).toEqual(['region']);
    click(btn(el, 'ungroup:region'));
    expect(el.gridEngine.getState().grouping.columns).toEqual([]);
  });
});

describe('the side bar and the element', () => {
  it('goes back to the plain layout when the element leaves the page, and comes back with it', async () => {
    const el = await mount({ open: 'columns' });
    await until(() => expect(q(el, '.cg-sb-list')).not.toBeNull());
    const parent = el.parentElement!;
    el.remove();
    await flush(30);
    expect(q(el, '.cg-side-row')).toBeNull();
    parent.append(el);
    await until(() => expect(q(el, '.cg-sb-strip')).not.toBeNull());
  });
});

describe('the side bar, review fixes', () => {
  const cssText = (el: El) => all(el, 'style').map((n) => n.textContent ?? '').join('');
  const key = (node: Element, k: string, init: KeyboardEventInit = {}) => node.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init }));

  it('keeps the focus on the sibling button when a move leaves its own disabled, and says where the column went', async () => {
    const el = await mount(true);
    await openPanel(el, 'columns', '.cg-sb-list');
    (btn(el, 'up:product') as HTMLElement).focus();
    click(btn(el, 'up:product'));
    expect(keysOf(el)).toBe('product,region,amount');
    expect((btn(el, 'up:product') as HTMLButtonElement).disabled).toBe(true);
    expect(el.shadowRoot!.activeElement).toBe(btn(el, 'down:product'));
    expect(q(el, '.cg-sb-panel [aria-live=polite]')!.textContent).toBe('Moved Product to position 1');
    (btn(el, 'down:region') as HTMLElement).focus();
    click(btn(el, 'down:region'));
    expect(keysOf(el)).toBe('product,amount,region');
    expect(el.shadowRoot!.activeElement).toBe(btn(el, 'up:region'));
  });

  it('moves one place in the whole column order while a search hides columns in between', async () => {
    const el = await mount(true);
    el.gridEngine.moveColumn('amount', 'product', 'before');
    expect(keysOf(el)).toBe('region,amount,product');
    await openPanel(el, 'columns', '.cg-sb-list');
    const input = q(el, '.cg-sb-tool input[type=search]') as HTMLInputElement;
    input.value = 'r';
    input.dispatchEvent(new Event('input'));
    expect(all(el, '.cg-sb-item .cg-sb-label').map((l) => l.textContent)).toEqual(['Region', 'Product']);
    click(btn(el, 'up:product'));
    expect(keysOf(el)).toBe('region,product,amount');
  });

  it('forgets a drag a redraw cut short: a later drop that carries no column moves nothing', async () => {
    const el = await mount(true);
    await openPanel(el, 'columns', '.cg-sb-list');
    const data = new Map<string, string>();
    const dt = { effectAllowed: '', types: [COLUMN_DRAG_MIME], setData: (k: string, v: string) => data.set(k, v), getData: (k: string) => data.get(k) ?? '' };
    const fire = (node: Element, type: string, d: Rec) => node.dispatchEvent(Object.assign(new Event(type, { bubbles: true, cancelable: true }), { dataTransfer: d, clientY: 0 }));
    fire(all(el, '.cg-sb-item')[2], 'dragstart', dt);
    // The list is drawn again, so the source row is gone and no dragend comes
    el.gridEngine.setColumnHidden('product', true);
    expect(all(el, '.cg-sb-item').length).toBe(3);
    const foreign = { types: ['text/plain'], getData: () => '' };
    const rows = all(el, '.cg-sb-item');
    fire(rows[0], 'dragover', foreign);
    fire(rows[0], 'drop', foreign);
    expect(keysOf(el)).toBe('region,product,amount');
  });

  it('sets aria-controls on a filter heading only while its editor is there', async () => {
    const el = await mount(true);
    await openPanel(el, 'filters', '.cg-sb-filters');
    expect(btn(el, 'toggle:amount').hasAttribute('aria-controls')).toBe(false);
    click(btn(el, 'toggle:amount'));
    const id = btn(el, 'toggle:amount').getAttribute('aria-controls')!;
    expect(q(el, `#${id}`)).not.toBeNull();
    expect(btn(el, 'toggle:region').hasAttribute('aria-controls')).toBe(false);
  });

  it('turns the filter caret over in right to left', async () => {
    const el = await mount(true, { dir: 'rtl' });
    await openPanel(el, 'filters', '.cg-sb-filters');
    expect(cssText(el)).toContain('[dir=rtl] .cg-sb-caret{transform:scaleX(-1)}');
  });

  it('reads the saved filters and expression options again when they change while the panel is open', async () => {
    const el = await mount({ open: 'filters' });
    await until(() => expect(q(el, '.cg-sb-filters')).not.toBeNull());
    expect(q(el, '.cg-sb-tool .fbar')).toBeNull();
    el.sideBar = { open: 'filters', savedFilters: true, filterExpression: true };
    await until(() => expect(q(el, '.cg-sb-tool .fbar')).not.toBeNull());
    el.sideBar = { open: 'filters' };
    await until(() => expect(q(el, '.cg-sb-tool .fbar')).toBeNull());
  });

  it('leaves an editor that has the focus until it loses it, then shows the filter that was set from outside', async () => {
    const el = await mount(true);
    await openPanel(el, 'filters', '.cg-sb-filters');
    click(btn(el, 'toggle:amount'));
    const input = q(el, '.cg-sb-fbody input[type=number]') as HTMLInputElement;
    input.focus();
    input.value = '5';
    input.dispatchEvent(new Event('input'));
    expect(el.gridEngine.getState().filters[0]).toMatchObject({ value: '5' });
    await flush(0);
    el.gridEngine.setColumnFilter({ colKey: 'amount', operator: 'gt', value: 99 });
    // Still the same box: the user is in it
    expect(q(el, '.cg-sb-fbody input[type=number]')).toBe(input);
    input.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: null }));
    const next = q(el, '.cg-sb-fbody input[type=number]') as HTMLInputElement;
    expect(next).not.toBe(input);
    expect(next.value).toBe('99');
  });

  it('shows one tab for a panel key given twice', async () => {
    const el = await mount({ panels: ['columns', 'filters', 'columns', { key: 'filters', title: 'Again', render: () => 'x' }] });
    expect(all(el, '.cg-sb-tab[data-panel]').map((b) => b.dataset.panel)).toEqual(['columns', 'filters']);
  });

  it('keeps focus on the panel when the app refuses to close it', async () => {
    const el = await mount({ open: 'columns', onOpenChange: () => undefined });
    await until(() => expect(q(el, '.cg-sb-list')).not.toBeNull());
    const input = q(el, '.cg-sb-tool input[type=search]') as HTMLInputElement;
    input.focus();
    key(input, 'Escape');
    expect(q(el, '.cg-sb-panel')).not.toBeNull();
    expect(el.shadowRoot!.activeElement).toBe(input);
  });

  it('leaves Escape to a search box that has text, and closes the panel when it is empty', async () => {
    const el = await mount(true);
    await openPanel(el, 'columns', '.cg-sb-list');
    const input = q(el, '.cg-sb-tool input[type=search]') as HTMLInputElement;
    input.value = 'am';
    input.dispatchEvent(new Event('input'));
    key(input, 'Escape');
    expect(q(el, '.cg-sb-panel')).not.toBeNull();
    input.value = '';
    input.dispatchEvent(new Event('input'));
    key(input, 'Escape');
    expect(q(el, '.cg-sb-panel')).toBeNull();
  });

  it('closes a panel of your own whose render throws, and says so', async () => {
    const el = await mount({ panels: [{ key: 'bad', title: 'Bad', render: () => { throw new Error('no'); } }] });
    expect(() => click(tab(el, 'bad'))).not.toThrow();
    expect(q(el, '.cg-sb-panel')).toBeNull();
    expect(tab(el, 'bad').getAttribute('aria-expanded')).toBe('false');
    expect(el.shadowRoot!.textContent).toContain('could not be loaded');
  });

  it('has one tab stop in the strip, which the arrow keys, Home and End move', async () => {
    const el = await mount(true);
    const tabs = () => all(el, '.cg-sb-tab[data-panel]');
    expect(tabs().map((b) => b.tabIndex)).toEqual([0, -1, -1]);
    const strip = q(el, '.cg-sb-strip')!;
    tabs()[0].focus();
    key(tabs()[0], 'ArrowDown');
    expect(el.shadowRoot!.activeElement).toBe(tabs()[1]);
    expect(tabs().map((b) => b.tabIndex)).toEqual([-1, 0, -1]);
    key(tabs()[1], 'End');
    expect(el.shadowRoot!.activeElement).toBe(tabs()[2]);
    key(tabs()[2], 'ArrowUp');
    expect(el.shadowRoot!.activeElement).toBe(tabs()[1]);
    key(tabs()[1], 'Home');
    expect(el.shadowRoot!.activeElement).toBe(tabs()[0]);
    expect(strip.getAttribute('aria-orientation')).toBe('vertical');
  });

  it('says nothing when the element leaves the page, keeps the open panel for its return, and opens by open again after off and on', async () => {
    const el = await mount(true);
    await openPanel(el, 'filters', '.cg-sb-filters');
    const seen: string[] = [];
    for (const n of ['cobalt-filter-closed', 'cobalt-filter-opened', 'cobalt-side-bar-change']) el.addEventListener(n, () => seen.push(n));
    const parent = el.parentElement!;
    el.remove();
    await flush(30);
    expect(seen).toEqual([]);
    parent.append(el);
    await until(() => expect(q(el, '.cg-sb-filters')).not.toBeNull());
    expect(tab(el, 'filters').getAttribute('aria-expanded')).toBe('true');
    expect(seen).toEqual([]);
    // Off and on with the same open
    el.sideBar = { open: 'columns' };
    await until(() => expect(q(el, '.cg-sb-list')).not.toBeNull());
    click(tab(el, 'columns'));
    expect(q(el, '.cg-sb-panel')).toBeNull();
    el.sideBar = false;
    await until(() => expect(q(el, '.cg-sb')!.hidden).toBe(true));
    el.sideBar = { open: 'columns' };
    await until(() => expect(q(el, '.cg-sb-list')).not.toBeNull());
  });
});

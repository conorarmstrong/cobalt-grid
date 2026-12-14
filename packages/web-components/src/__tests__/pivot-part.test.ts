/* eslint-disable @typescript-eslint/no-explicit-any -- the element is driven through properties its type does not carry in these tests */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CobaltGridElement, defineCobaltGridElement } from '../index';
import { S } from '../../../../e2e/element-selectors';

defineCobaltGridElement();

type El = CobaltGridElement<Record<string, unknown>> & Record<string, any>;

function mount(attrs: Record<string, string> = {}): El {
  const el = document.createElement('cobalt-grid') as El;
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  document.body.appendChild(el);
  el.columns = [
    { key: 'region', title: 'Region', width: 100 },
    { key: 'product', title: 'Product', width: 100 },
    { key: 'amount', title: 'Amount', width: 100, dataType: 'number', editable: true },
  ];
  el.rows = [
    { id: 1, region: 'North', product: 'A', amount: 10 },
    { id: 2, region: 'North', product: 'B', amount: 20 },
    { id: 3, region: 'South', product: 'A', amount: 30 },
    { id: 4, region: 'South', product: 'B', amount: 40 },
  ];
  return el;
}
const q = (el: Element, sel: string) => el.shadowRoot!.querySelector(sel) as HTMLElement;
const qa = (el: Element, sel: string) => Array.from(el.shadowRoot!.querySelectorAll(sel)) as HTMLElement[];
const change = (e: HTMLElement, value?: string | boolean) => {
  if (typeof value === 'boolean') (e as HTMLInputElement).checked = value;
  else if (value !== undefined) (e as HTMLInputElement).value = value;
  e.dispatchEvent(new Event('change', { bubbles: true }));
};
const flush = (ms = 30) => new Promise<void>((r) => setTimeout(r, ms));
const setup = { rowGroupColumns: ['region'], pivotColumns: [], valueColumns: [{ colKey: 'amount', aggFunc: 'sum' }] } as const;
afterEach(() => {
  document.body.replaceChildren();
});

describe('pivot-panel', () => {
  it('draws the panel under the grid and lists the fields and the four areas', async () => {
    const el = mount({ 'pivot-panel': '' });
    await vi.waitFor(() => expect(q(el, '.cg-pivot-panel')).not.toBeNull());
    expect(qa(el, '.cg-pivot-panel .cg-pivot-list')[0].querySelectorAll('.cg-pivot-field')).toHaveLength(3);
    expect(qa(el, '.cg-pivot-area').map((a) => a.querySelector('.cg-pivot-title')?.textContent)).toEqual(['Rows', 'Columns', 'Values', 'Filters']);
    expect(q(el, '.cg-pivot-hint')?.textContent).toMatch(/Values/);
  });

  it('moves a field into an area with its select, and sets its function', async () => {
    const el = mount({ 'pivot-panel': '' });
    await vi.waitFor(() => expect(q(el, '[data-k="field:region"]')).not.toBeNull());
    change(q(el, '[data-k="field:region"]'), 'rows');
    change(await vi.waitFor(() => { const s = q(el, '[data-k="field:amount"]'); expect(s).not.toBeNull(); return s; }), 'values');
    expect(el.gridEngine.getState().pivot.rowGroupColumns).toEqual(['region']);
    expect(el.gridEngine.getState().pivot.valueColumns).toEqual([{ colKey: 'amount', aggFunc: 'sum' }]);
    await vi.waitFor(() => expect(q(el, '[data-k="agg:amount"]')).not.toBeNull());
    change(q(el, '[data-k="agg:amount"]'), 'avg');
    expect(el.gridEngine.getState().pivot.valueColumns[0].aggFunc).toBe('avg');
    change(q(el, '[data-k="switch"]'), true);
    expect(el.gridEngine.getState().pivot.enabled).toBe(true);
  });

  it('reorders fields in an area with the move buttons, and takes a field out', async () => {
    const el = mount({ 'pivot-panel': '' });
    await vi.waitFor(() => expect(q(el, '.cg-pivot-panel')).not.toBeNull());
    el.gridEngine.setPivot({ ...setup, rowGroupColumns: ['region', 'product'] });
    await vi.waitFor(() => expect(q(el, '[data-k="rows:region:down"]')).not.toBeNull());
    q(el, '[data-k="rows:region:down"]').click();
    expect(el.gridEngine.getState().pivot.rowGroupColumns).toEqual(['product', 'region']);
    await vi.waitFor(() => expect((q(el, '[data-k="rows:product:up"]') as HTMLButtonElement).disabled).toBe(true));
    change(q(el, '[data-k="field:product"]'), '');
    expect(el.gridEngine.getState().pivot.rowGroupColumns).toEqual(['region']);
  });

  it('sets the layout, the totals and the heat map', async () => {
    const el = mount({ 'pivot-panel': '' });
    el.gridEngine.setPivot({ ...setup, enabled: true });
    await vi.waitFor(() => expect(q(el, '[data-k="layout"]')).not.toBeNull());
    change(q(el, '[data-k="layout"]'), 'outline');
    expect(el.gridEngine.getState().pivot.layout).toBe('outline');
    change(q(el, '#cg-pv-grow'), 'top');
    expect(el.gridEngine.getState().pivot.grandTotalRow).toBe('top');
    change(q(el, '#cg-pv-gcol'), 'off');
    expect(el.gridEngine.getState().pivot.showRowTotals).toBe(false);
    change(q(el, '[data-k="heat"]'), true);
    expect(el.gridEngine.getState().pivot.heatMap).toBe(true);
    await vi.waitFor(() => expect(q(el, '.cg-pivot-heat-legend')).not.toBeNull());
  });

  it('filters a report field by its labels', async () => {
    const el = mount({ 'pivot-panel': '' });
    el.gridEngine.setPivot({ ...setup, filterColumns: ['product'] });
    await vi.waitFor(() => expect(q(el, '.cg-pivot-filter-values')).not.toBeNull());
    change(q(el, '[data-k="fv:product:B"]'), false);
    expect(el.gridEngine.getState().pivot.filters).toEqual([{ colKey: 'product', values: ['A'] }]);
    await vi.waitFor(() => expect((q(el, '[data-k="fv:product:B"]') as HTMLInputElement).checked).toBe(false));
    change(q(el, '[data-k="fv:product:all"]'), true);
    expect(el.gridEngine.getState().pivot.filters ?? []).toEqual([]);
  });

  it('saves, loads and deletes a layout by name', async () => {
    const el = mount({ 'pivot-panel': '' });
    el.gridEngine.setPivot({ ...setup, enabled: true });
    await vi.waitFor(() => expect(q(el, '[data-k="layout-name"]')).not.toBeNull());
    const input = q(el, '[data-k="layout-name"]') as HTMLInputElement;
    input.value = 'By region';
    input.dispatchEvent(new Event('input'));
    q(el, '[data-k="layout-save"]').click();
    await vi.waitFor(() => expect(qa(el, '[data-k="layout-pick"] option').map((o) => o.textContent)).toContain('By region'));
    el.gridEngine.setPivot({ rowGroupColumns: [], valueColumns: [], pivotColumns: [] });
    await vi.waitFor(() => expect((q(el, '[data-k="layout-load"]') as HTMLButtonElement).disabled).toBe(false));
    q(el, '[data-k="layout-load"]').click();
    expect(el.gridEngine.getState().pivot.rowGroupColumns).toEqual(['region']);
    q(el, '[data-k="layout-delete"]').click();
    await vi.waitFor(() => expect(qa(el, '[data-k="layout-pick"] option').map((o) => o.textContent)).not.toContain('By region'));
  });

  it('is taken away when the attribute goes', async () => {
    const el = mount({ 'pivot-panel': '' });
    await vi.waitFor(() => expect(q(el, '.cg-pivot-panel')).not.toBeNull());
    el.removeAttribute('pivot-panel');
    await vi.waitFor(() => expect(q(el, '.cg-pivot-panel')).toBeNull());
  });
});

describe('enable-pivot-switch', () => {
  it('shows a toolbar button once the pivot has a value, and turns the pivot on and off', async () => {
    const el = mount({ 'enable-pivot-switch': '' });
    await flush(60);
    expect(qa(el, '.toolbar button').some((b) => b.textContent === 'Pivot')).toBe(false);
    el.gridEngine.setPivot(setup);
    const button = await vi.waitFor(() => {
      const b = qa(el, '.toolbar button').find((x) => x.textContent === 'Pivot');
      expect(b).toBeDefined();
      return b as HTMLElement;
    });
    expect(button.getAttribute('aria-pressed')).toBe('false');
    button.click();
    expect(el.gridEngine.getState().pivot.enabled).toBe(true);
    await vi.waitFor(() => expect(button.getAttribute('aria-pressed')).toBe('true'));
    button.click();
    expect(el.gridEngine.getState().pivot.enabled).toBe(false);
  });
});

describe('pivot-tree-map', () => {
  it('draws a rectangle for each row of the pivot and raises the click of a leaf', async () => {
    const el = mount({ 'pivot-tree-map': '' });
    await vi.waitFor(() => expect(q(el, '.cg-pivot-treemap-empty')).not.toBeNull());
    el.gridEngine.setPivot({ ...setup, enabled: true });
    await vi.waitFor(() => expect(q(el, '.cg-pivot-treemap')).not.toBeNull());
    const cells = qa(el, '.cg-pivot-treemap-cell[role=button]');
    expect(cells.length).toBe(2);
    const seen = vi.fn();
    el.addEventListener('cobalt-pivot-tree-map-click', (e) => seen((e as CustomEvent).detail));
    cells[0].dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(['North', 'South']).toContain(seen.mock.calls[0][0].path[0]);
  });
});

describe('pivot-drill-down', () => {
  it('adds Show records to the cell menu, raises the event and opens the records', async () => {
    const el = mount({ 'pivot-drill-down': '', 'context-menu': '' });
    el.gridEngine.setPivot({ ...setup, enabled: true });
    const seen = vi.fn();
    el.addEventListener('cobalt-pivot-drill-down', (e) => seen((e as CustomEvent).detail));
    await vi.waitFor(() => expect(q(el, S.body + ' ' + S.row + '[data-ri="0"] ' + S.cell + '[data-ci="1"]')).not.toBeNull());
    await flush(60);
    q(el, S.body + ' ' + S.row + '[data-ri="0"] ' + S.cell + '[data-ci="1"]').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 10, clientY: 10, composed: true }));
    const item = await vi.waitFor(() => {
      const found = qa(el, '.mi').find((b) => b.textContent?.includes('Show records'));
      expect(found).toBeTruthy();
      return found!;
    });
    item.click();
    await vi.waitFor(() => expect(q(el, '.cg-pivot-drill')).not.toBeNull());
    const detail = seen.mock.calls[0][0];
    expect(detail.records.length).toBeGreaterThan(0);
    expect(qa(el, '.cg-pivot-drill tbody tr')).toHaveLength(detail.records.length);
    expect(q(el, '.cg-pivot-drill .cg-pivot-hint').textContent).toBe(`${detail.records.length} records`);
  });

  it('writes an edit in the records table to the grid data', async () => {
    const el = mount();
    const rows = el.gridEngine.getState().rawRows;
    await el.showPivotRecords(rows.slice(0, 2));
    const input = qa(el, '.cg-pivot-drill tbody tr')[0].querySelector('input') as HTMLInputElement;
    expect(input.value).toBe('10');
    input.value = '99';
    input.dispatchEvent(new Event('input'));
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(el.gridEngine.getRowById(1)?.data.amount).toBe(99);
    input.value = 'abc';
    input.dispatchEvent(new Event('input'));
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(el.gridEngine.getRowById(1)?.data.amount).toBe(99);
    q(el, '.cg-pivot-drill .btn').click();
    await vi.waitFor(() => expect(q(el, '.cg-pivot-drill')).toBeNull());
  });
});

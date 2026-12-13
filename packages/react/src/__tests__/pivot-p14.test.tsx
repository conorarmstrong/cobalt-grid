import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { GridEngine, createEnterprisePipelineHook, getPivotLayoutNames, getPivotRecords, type ColumnDef } from '@cobalt-grid/core';
import { PivotPanel, PivotRecordsDialog, PivotTreeMap } from '../index.js';
import { layoutTreeMap, squarify } from '../components/pivotTreeMapLayout.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

interface Sale {
  id: string;
  region: string;
  country: string;
  when: string;
  secret: string;
  revenue: number;
}
const data: Sale[] = [
  { id: '1', region: 'EMEA', country: 'UK', when: '2023-02-14', secret: 'x', revenue: 100 },
  { id: '2', region: 'EMEA', country: 'FR', when: '2024-01-03', secret: 'x', revenue: 40 },
  { id: '3', region: 'AMER', country: 'US', when: '2024-05-20', secret: 'x', revenue: 300 },
];
const columns: ColumnDef<Sale>[] = [
  { key: 'region', title: 'Region' },
  { key: 'country', title: 'Country' },
  { key: 'when', title: 'When', dataType: 'date' },
  { key: 'secret', title: 'Secret', pivotable: false },
  { key: 'revenue', title: 'Revenue', dataType: 'number', editable: true },
];
const make = () => {
  const engine = new GridEngine<Sale>({ rows: data, columns });
  engine.registerPipelineHook(createEnterprisePipelineHook<Sale>());
  return engine;
};

const live: Root[] = [];
afterEach(() => {
  for (const r of live.splice(0)) act(() => r.unmount());
  document.body.innerHTML = '';
});
async function mountNode(node: React.ReactNode) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  const root = createRoot(el);
  live.push(root);
  await act(async () => {
    root.render(node);
  });
  // The lazy code loads on a later turn
  await act(async () => {
    await new Promise((r) => setTimeout(r, 20));
  });
  return el;
}
const byLabel = (el: HTMLElement, label: string) => el.querySelector(`[aria-label="${label}"]`) as HTMLElement;
function choose(select: HTMLElement, value: string) {
  act(() => {
    const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!;
    set.call(select, value);
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
}
const click = (e: Element) => act(() => void e.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })));
function typeInto(input: HTMLInputElement, value: string) {
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
const fieldSelect = (el: HTMLElement, title: string) => byLabel(el, `Area for ${title}`) as HTMLSelectElement;
const labelled = (el: HTMLElement, text: string) => Array.from(el.querySelectorAll('label')).find((l) => l.textContent === text) as HTMLElement;

describe('7.50 pivotable', () => {
  it('leaves a column with pivotable false out of the field list', async () => {
    const el = await mountNode(<PivotPanel<Sale> engine={make()} />);
    expect(fieldSelect(el, 'Secret')).toBeNull();
    expect(fieldSelect(el, 'Region')).not.toBeNull();
  });
});

describe('7.263 date parts in the panel', () => {
  it('lists the parts of a date column and puts one in the rows', async () => {
    const engine = make();
    const el = await mountNode(<PivotPanel<Sale> engine={engine} />);
    choose(fieldSelect(el, 'When (Year)'), 'rows');
    choose(fieldSelect(el, 'Revenue'), 'values');
    expect(engine.getState().pivot.rowGroupColumns).toEqual(['when::year']);
    act(() => engine.setPivot({ enabled: true }));
    expect(engine.getState().visibleRows.map((r) => (r.data as Record<string, unknown>)['when::year'])).toEqual(['2023', '2024', 'Grand Total']);
    expect(el.textContent).toContain('When (Year)');
  });
});

describe('7.284, 7.117 and the heat map in the panel', () => {
  it('sets the layout and where the grand totals go', async () => {
    const engine = make();
    engine.setPivot({ rowGroupColumns: ['region'], valueColumns: [{ colKey: 'revenue', aggFunc: 'sum' }], enabled: true });
    const el = await mountNode(<PivotPanel<Sale> engine={engine} />);
    choose(labelled(el, 'Row layout').nextElementSibling as HTMLElement, 'compact');
    expect(engine.getState().pivot.layout).toBe('compact');
    choose(labelled(el, 'Grand total row').nextElementSibling as HTMLElement, 'top');
    expect(engine.getState().pivot).toMatchObject({ showGrandTotal: true, grandTotalRow: 'top' });
    expect(engine.getState().visibleRows[0].id).toBe('pivot-grand-total');
    choose(labelled(el, 'Grand total column').nextElementSibling as HTMLElement, 'left');
    expect(engine.getState().visibleColumns[1].key).toContain('TOTAL');
    choose(labelled(el, 'Grand total column').nextElementSibling as HTMLElement, 'off');
    expect(engine.getState().pivot.showRowTotals).toBe(false);
    choose(labelled(el, 'Grand total row').nextElementSibling as HTMLElement, 'off');
    expect(engine.getState().pivot.showGrandTotal).toBe(false);
  });

  it('turns the heat map on and shows its key with the smallest and largest numbers', async () => {
    const engine = make();
    engine.setPivot({ rowGroupColumns: ['region'], pivotColumns: ['country'], valueColumns: [{ colKey: 'revenue', aggFunc: 'sum' }], enabled: true });
    const el = await mountNode(<PivotPanel<Sale> engine={engine} />);
    expect(el.querySelector('.cg-pivot-heat-legend')).toBeNull();
    click(labelled(el, 'Heat map').querySelector('input') as HTMLElement);
    expect(engine.getState().pivot.heatMap).toBe(true);
    const legend = el.querySelector('.cg-pivot-heat-legend') as HTMLElement;
    expect(legend.getAttribute('aria-label')).toContain('Heat map key');
    expect(legend.textContent).toContain('40');
    expect(legend.textContent).toContain('300');
    click(labelled(el, 'Heat map').querySelector('input') as HTMLElement);
    expect(el.querySelector('.cg-pivot-heat-legend')).toBeNull();
  });
});

describe('7.138 filter fields in the panel', () => {
  it('lists the values of a filter field and keeps only the ticked ones', async () => {
    const engine = make();
    engine.setPivot({ rowGroupColumns: ['region'], valueColumns: [{ colKey: 'revenue', aggFunc: 'sum' }], enabled: true });
    const el = await mountNode(<PivotPanel<Sale> engine={engine} />);
    choose(fieldSelect(el, 'Country'), 'filters');
    expect(engine.getState().pivot.filterColumns).toEqual(['country']);
    const list = byLabel(el, 'Values for Country');
    const box = (text: string) => labelled(list as HTMLElement, text).querySelector('input') as HTMLInputElement;
    expect(Array.from(list.querySelectorAll('li')).map((li) => li.textContent)).toEqual(['(All)', 'FR', 'UK', 'US']);
    click(box('FR'));
    expect(engine.getState().pivot.filters).toEqual([{ colKey: 'country', values: ['UK', 'US'] }]);
    const total = () => engine.getState().visibleRows.find((r) => r.id === 'pivot-grand-total')!.data as Record<string, unknown>;
    expect(total()['pivot::All::revenue::sum']).toBe(400);
    click(box('FR'));
    expect(engine.getState().pivot.filters).toEqual([]);
    expect(total()['pivot::All::revenue::sum']).toBe(440);
    click(box('(All)'));
    expect(engine.getState().pivot.filters).toEqual([{ colKey: 'country', values: [] }]);
    click(box('(All)'));
    expect(engine.getState().pivot.filters).toEqual([]);
  });

  it('drops the filter when the field leaves the area', async () => {
    const engine = make();
    engine.setPivot({ valueColumns: [{ colKey: 'revenue', aggFunc: 'sum' }], filterColumns: ['country'], filters: [{ colKey: 'country', values: ['UK'] }] });
    const el = await mountNode(<PivotPanel<Sale> engine={engine} />);
    choose(fieldSelect(el, 'Country'), '');
    expect(engine.getState().pivot.filterColumns).toBeUndefined();
    expect(engine.getState().pivot.filters).toEqual([]);
  });
});

describe('7.204 saved layouts in the panel', () => {
  it('saves under a name, loads it back and deletes it', async () => {
    const engine = make();
    engine.setPivot({ rowGroupColumns: ['region'], valueColumns: [{ colKey: 'revenue', aggFunc: 'sum' }], layout: 'compact' });
    const el = await mountNode(<PivotPanel<Sale> engine={engine} />);
    const save = () => Array.from(el.querySelectorAll('button')).find((b) => b.textContent === 'Save') as HTMLButtonElement;
    expect(save().disabled).toBe(true);
    typeInto(byLabel(el, 'Layout name') as HTMLInputElement, 'by region');
    click(save());
    expect(getPivotLayoutNames(engine)).toEqual(['by region']);
    act(() => engine.setPivot({ rowGroupColumns: ['country'], layout: 'tabular' }));
    const picker = byLabel(el, 'Saved layouts') as HTMLSelectElement;
    expect(picker.value).toBe('by region');
    click(Array.from(el.querySelectorAll('button')).find((b) => b.textContent === 'Load') as HTMLElement);
    expect(engine.getState().pivot.rowGroupColumns).toEqual(['region']);
    expect(engine.getState().pivot.layout).toBe('compact');
    click(Array.from(el.querySelectorAll('button')).find((b) => b.textContent === 'Delete') as HTMLElement);
    expect(getPivotLayoutNames(engine)).toEqual([]);
  });
});

describe('7.285 records dialog', () => {
  it('lists the records behind a cell and sends an edit back so the pivot recomputes', async () => {
    const engine = make();
    engine.setPivot({ rowGroupColumns: ['region'], valueColumns: [{ colKey: 'revenue', aggFunc: 'sum' }], enabled: true });
    const row = engine.getState().visibleRows.find((r) => (r.data as Record<string, unknown>).region === 'EMEA')!;
    const records = getPivotRecords(row);
    let closed = 0;
    const el = await mountNode(<PivotRecordsDialog<Sale> engine={engine} records={records} onClose={() => closed++} />);
    expect(el.querySelector('[role="dialog"]')).not.toBeNull();
    expect(el.textContent).toContain('2 records');
    // Revenue is editable, Region is not
    expect(el.querySelectorAll('input')).toHaveLength(2);
    const input = el.querySelector('input[aria-label="Edit Revenue of record 1"]') as HTMLInputElement;
    typeInto(input, '150');
    act(() => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    expect(engine.getRowById('1')!.data.revenue).toBe(150);
    const emea = engine.getState().visibleRows.find((r) => (r.data as Record<string, unknown>).region === 'EMEA')!;
    expect((emea.data as Record<string, unknown>)['pivot::All::revenue::sum']).toBe(190);
    expect((el.querySelector('input[aria-label="Edit Revenue of record 1"]') as HTMLInputElement).value).toBe('150');
    click(Array.from(el.querySelectorAll('button')).find((b) => b.textContent === 'Close') as HTMLElement);
    expect(closed).toBe(1);
  });

  it('does not send text that is not a number to a number column', async () => {
    const engine = make();
    const el = await mountNode(<PivotRecordsDialog<Sale> engine={engine} records={[engine.getRowById('1')!]} />);
    const input = el.querySelector('input[aria-label="Edit Revenue of record 1"]') as HTMLInputElement;
    typeInto(input, 'abc');
    act(() => {
      input.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    });
    expect(engine.getRowById('1')!.data.revenue).toBe(100);
    expect(input.getAttribute('aria-invalid')).toBe('true');
  });

  it('shows a message when there are no records', async () => {
    const el = await mountNode(<PivotRecordsDialog<Sale> engine={make()} records={[]} />);
    expect(el.textContent).toContain('No records.');
  });
});

describe('7.313 tree map', () => {
  it('draws a rectangle for each row, nested by the row groups', async () => {
    const engine = make();
    engine.setPivot({ rowGroupColumns: ['region', 'country'], valueColumns: [{ colKey: 'revenue', aggFunc: 'sum' }], enabled: true });
    const clicked: string[][] = [];
    const el = await mountNode(<PivotTreeMap<Sale> engine={engine} onCellClick={(p) => clicked.push(p)} />);
    const cells = Array.from(el.querySelectorAll('.cg-pivot-treemap-cell'));
    // Two regions and three countries
    expect(cells).toHaveLength(5);
    const us = cells.find((c) => c.getAttribute('aria-label') === 'AMER / US: 300') as HTMLElement;
    expect(us).toBeDefined();
    click(us);
    act(() => void us.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));
    expect(clicked).toEqual([['AMER', 'US'], ['AMER', 'US']]);
    expect(el.querySelector('svg')!.getAttribute('aria-label')).toBe('Tree map of Revenue');
  });

  it('follows the pivot and says when there is nothing to draw', async () => {
    const engine = make();
    const el = await mountNode(<PivotTreeMap<Sale> engine={engine} />);
    expect(el.textContent).toContain('Nothing to draw');
    act(() => engine.setPivot({ rowGroupColumns: ['region'], valueColumns: [{ colKey: 'revenue', aggFunc: 'sum' }], enabled: true }));
    expect(el.querySelectorAll('.cg-pivot-treemap-cell')).toHaveLength(2);
    act(() => engine.setPivot({ layout: 'compact' }));
    expect(el.querySelectorAll('.cg-pivot-treemap-cell')).toHaveLength(2);
  });
});

describe('tree map layout', () => {
  it('fills the box, in proportion, with no overlap', () => {
    const boxes = squarify([6, 6, 4, 3, 2, 2, 1], { x: 0, y: 0, w: 600, h: 400 });
    const area = boxes.reduce((s, b) => s + b.w * b.h, 0);
    expect(area).toBeCloseTo(600 * 400, 3);
    expect(boxes[0].w * boxes[0].h / (600 * 400)).toBeCloseTo(6 / 24, 5);
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i];
        const b = boxes[j];
        const overlapW = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
        const overlapH = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
        expect(overlapW > 1e-6 && overlapH > 1e-6).toBe(false);
      }
    }
  });

  it('gives no area to a size of zero and keeps cells near square', () => {
    const boxes = squarify([4, 0, 4, 4, 4], { x: 0, y: 0, w: 100, h: 100 });
    expect(boxes[1].w * boxes[1].h).toBe(0);
    for (const b of boxes.filter((x) => x.w > 0)) expect(Math.max(b.w / b.h, b.h / b.w)).toBeLessThan(2.1);
  });

  it('nests groups, puts children inside their parent and skips leaves of no size', () => {
    const rects = layoutTreeMap(
      [
        { path: ['A', 'x'], value: 3 },
        { path: ['A', 'y'], value: 1 },
        { path: ['B', 'z'], value: 4 },
        { path: ['B', 'w'], value: 0 },
      ],
      400,
      300
    );
    expect(rects.filter((r) => r.leaf)).toHaveLength(3);
    const a = rects.find((r) => r.path.join() === 'A')!;
    const ax = rects.find((r) => r.path.join() === 'A,x')!;
    expect(ax.x).toBeGreaterThanOrEqual(a.x);
    expect(ax.x + ax.w).toBeLessThanOrEqual(a.x + a.w + 1e-6);
    expect(ax.y + ax.h).toBeLessThanOrEqual(a.y + a.h + 1e-6);
    expect(a.value).toBe(4);
    expect(rects.some((r) => r.path.join() === 'B,w')).toBe(false);
  });
});

import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { GridEngine, createEnterprisePipelineHook, type ColumnDef } from '@cobalt-grid/core';
import { CobaltGrid, PivotPanel, type CobaltGridApi, type CobaltGridProps, type PivotPanelProps } from '../index.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

interface Sale {
  id: string;
  region: string;
  year: string;
  revenue: number;
}
const data: Sale[] = [
  { id: '1', region: 'EMEA', year: '2023', revenue: 100 },
  { id: '2', region: 'AMER', year: '2024', revenue: 50 },
  { id: '3', region: 'EMEA', year: '2024', revenue: 25 },
];
const columns: ColumnDef<Sale>[] = [
  { key: 'region', title: 'Region' },
  { key: 'year', title: 'Year' },
  { key: 'revenue', title: 'Revenue', dataType: 'number' },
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
  return el;
}

const panel = (props: PivotPanelProps<Sale>) => mountNode(<PivotPanel<Sale> {...props} />);
const byLabel = (el: HTMLElement, label: string) => el.querySelector(`[aria-label="${label}"]`) as HTMLElement;
function choose(select: HTMLElement, value: string) {
  act(() => {
    const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!;
    set.call(select, value);
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
}
const click = (e: HTMLElement) => act(() => e.click());

describe('PivotPanel', () => {
  it('loads its code, then moves fields between areas with the lists', async () => {
    const engine = make();
    const el = await panel({ engine });
    choose(byLabel(el, 'Area for Region'), 'rows');
    choose(byLabel(el, 'Area for Year'), 'columns');
    choose(byLabel(el, 'Area for Revenue'), 'values');
    expect(engine.getState().pivot.rowGroupColumns).toEqual(['region']);
    expect(engine.getState().pivot.pivotColumns).toEqual(['year']);
    expect(engine.getState().pivot.valueColumns).toEqual([{ colKey: 'revenue', aggFunc: 'sum' }]);
    expect(el.querySelector('[role="status"]')!.textContent).toBe('Revenue moved to Values');
    expect(engine.getState().pivot.enabled).toBe(false);
    click(el.querySelector('[role="switch"]') as HTMLElement);
    expect(engine.getState().pivot.enabled).toBe(true);
    expect(engine.getState().visibleColumns.some((c) => c.key === 'pivot::2023::revenue::sum')).toBe(true);
  });

  it('changes the function of a value and orders fields in an area', async () => {
    const engine = make();
    engine.setPivot({ rowGroupColumns: ['region', 'year'], valueColumns: [{ colKey: 'revenue', aggFunc: 'sum' }] });
    const el = await panel({ engine });
    choose(byLabel(el, 'Function for Revenue'), 'max');
    expect(engine.getState().pivot.valueColumns[0].aggFunc).toBe('max');
    click(byLabel(el, 'Move Year up'));
    expect(engine.getState().pivot.rowGroupColumns).toEqual(['year', 'region']);
    expect((byLabel(el, 'Move Year up') as HTMLButtonElement).disabled).toBe(true);
  });

  it('takes a field out of every area, and follows changes made elsewhere', async () => {
    const engine = make();
    engine.setPivot({ rowGroupColumns: ['region'] });
    const el = await panel({ engine });
    expect((byLabel(el, 'Area for Region') as HTMLSelectElement).value).toBe('rows');
    act(() => engine.setPivot({ rowGroupColumns: [], pivotColumns: ['region'] }));
    expect((byLabel(el, 'Area for Region') as HTMLSelectElement).value).toBe('columns');
    choose(byLabel(el, 'Area for Region'), '');
    expect(engine.getState().pivot.pivotColumns).toEqual([]);
  });

  it('moves a field by dragging it to an area', async () => {
    const engine = make();
    const el = await panel({ engine });
    const field = byLabel(el, 'Area for Region').closest('li') as HTMLElement;
    const area = el.querySelector('[role="group"]') as HTMLElement;
    const store: Record<string, string> = {};
    const dataTransfer = { setData: (k: string, v: string) => (store[k] = v), getData: (k: string) => store[k] ?? '', effectAllowed: '', dropEffect: '' };
    const fire = (target: HTMLElement, type: string) =>
      act(() => {
        const e = new Event(type, { bubbles: true, cancelable: true });
        Object.defineProperty(e, 'dataTransfer', { value: dataTransfer });
        target.dispatchEvent(e);
      });
    fire(field, 'dragstart');
    fire(area, 'dragover');
    fire(area, 'drop');
    expect(engine.getState().pivot.rowGroupColumns).toEqual(['region']);
  });

  it('uses localeText', async () => {
    const el = await panel({ engine: make(), localeText: { pivotFields: 'Felder' } });
    expect(el.textContent).toContain('Felder');
  });
});

describe('pivot in the grid', () => {
  const pivot = {
    rowGroupColumns: ['region', 'year'],
    pivotColumns: [],
    valueColumns: [{ colKey: 'revenue', aggFunc: 'sum' as const }],
  };
  const grid = async (props: Partial<CobaltGridProps<Sale>>) => {
    const api = { current: null } as React.MutableRefObject<CobaltGridApi<Sale> | null>;
    const el = await mountNode(<CobaltGrid<Sale> rows={data} columns={columns} apiRef={api} {...props} />);
    return { el, api };
  };
  const pivotButton = (el: HTMLElement) =>
    Array.from(el.querySelectorAll<HTMLButtonElement>('.cg-toolbar button')).find((b) => b.textContent === 'Pivot');

  it('has a toolbar switch between the pivot and the normal view', async () => {
    const { el, api } = await grid({ pivot, enablePivotSwitch: true });
    expect(pivotButton(el)!.getAttribute('aria-pressed')).toBe('false');
    click(pivotButton(el)!);
    expect(pivotButton(el)!.getAttribute('aria-pressed')).toBe('true');
    expect(api.current!.engine.getState().pivot.enabled).toBe(true);
    click(pivotButton(el)!);
    expect(api.current!.engine.getState().visibleRows).toHaveLength(3);
  });

  it('shows no switch unless asked, or without a value column', async () => {
    expect(pivotButton((await grid({ pivot })).el)).toBeUndefined();
    expect(pivotButton((await grid({ enablePivotSwitch: true })).el)).toBeUndefined();
  });

  it('draws subtotal rows as group rows that close and open', async () => {
    const { el, api } = await grid({ pivot: { ...pivot, enabled: true, rowSubtotals: 'top' } });
    expect(el.querySelectorAll('.cg-row-group')).toHaveLength(3);
    const toggle = el.querySelector('.cg-row-group .cg-group-overlay-inner') as HTMLElement;
    click(toggle);
    expect(api.current!.engine.getState().visibleRows.filter((r) => r.kind === 'data')).toHaveLength(1);
    click(el.querySelector('.cg-row-group .cg-group-overlay-inner') as HTMLElement);
    expect(api.current!.engine.getState().visibleRows.filter((r) => r.kind === 'data')).toHaveLength(3);
  });

  it('adds Show records to the menu of a pivot cell, and gives the records behind it', async () => {
    const seen: string[][] = [];
    const { el } = await grid({
      pivot: { ...pivot, enabled: true },
      onPivotDrillDown: ({ records }) => seen.push(records.map((r) => String(r.id))),
    });
    const cell = el.querySelector('.cg-row[data-ri="0"] .cg-cell:nth-child(1), [data-ri="0"] [role="gridcell"]') as HTMLElement;
    await act(async () => {
      cell.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: 5, clientY: 5 }));
    });
    const item = Array.from(document.querySelectorAll<HTMLElement>('[role="menuitem"]')).find((i) => i.textContent?.includes('Show records'));
    expect(item).toBeDefined();
    click(item!);
    expect(seen).toEqual([['1']]);
  });
});

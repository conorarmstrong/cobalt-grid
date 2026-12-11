import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { CobaltGrid, type CobaltGridApi, type CobaltGridProps } from '../index.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Rec = { id: number; region: string; amount: number };
const live: Root[] = [];
afterEach(() => {
  for (const r of live.splice(0)) act(() => r.unmount());
  document.body.innerHTML = '';
});

const rows: Rec[] = [
  { id: 1, region: 'EMEA', amount: 10 },
  { id: 2, region: 'AMER', amount: 20 },
  { id: 3, region: 'EMEA', amount: 5 },
];

function mount(props: Partial<CobaltGridProps<Rec>>) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  const root = createRoot(el);
  live.push(root);
  const apiRef = { current: null } as React.MutableRefObject<CobaltGridApi<Rec> | null>;
  const render = (p: Partial<CobaltGridProps<Rec>>) =>
    act(() =>
      root.render(
        <CobaltGrid<Rec>
          rows={rows}
          columns={[
            { key: 'region', title: 'Region' },
            { key: 'amount', title: 'Amount', dataType: 'number', aggFunc: 'sum' },
          ]}
          grouping={{ columns: ['region'], expandedGroups: {}, defaultExpanded: true }}
          enableRowSelection
          apiRef={apiRef}
          {...p}
        />
      )
    );
  render(props);
  return { el, api: apiRef, render };
}

it('draws a totals row in each open group, with its label and sum, and nothing to select or toggle', () => {
  const { el, api } = mount({ groupTotals: 'bottom' });
  const totals = Array.from(el.querySelectorAll('.cg-row-total-group'));
  expect(totals).toHaveLength(2);
  expect(totals[0].textContent).toContain('Total EMEA');
  expect(totals[0].textContent).toContain('15');
  expect(totals[0].querySelector('input[type="checkbox"]')).toBeNull();
  expect(totals[0].querySelector('.cg-expand-btn')).toBeNull();
  expect(api.current!.engine.getState().filteredRowCount).toBe(3);
});

it('pins a grand total row and shows it in the label column', () => {
  const { el } = mount({ grandTotal: 'bottom', grouping: undefined });
  const pinned = el.querySelector('.cg-pinned-rows-bottom .cg-row-total-grand');
  expect(pinned?.textContent).toContain('Grand Total');
  expect(pinned?.textContent).toContain('35');
});

it('follows the props when they change', () => {
  const { el, render } = mount({});
  expect(el.querySelector('.cg-row-total')).toBeNull();
  render({ groupTotals: 'top', grandTotal: 'top' });
  expect(el.querySelectorAll('.cg-row-total-group')).toHaveLength(2);
  expect(el.querySelector('.cg-pinned-rows-top .cg-row-total-grand')).not.toBeNull();
  render({});
  expect(el.querySelector('.cg-row-total')).toBeNull();
});

it('puts the grand total in a CSV', async () => {
  let blob: Blob | undefined;
  URL.createObjectURL = ((b: Blob) => ((blob = b), 'blob:x')) as never;
  URL.revokeObjectURL = () => undefined;
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
  const { api } = mount({ grandTotal: 'bottom', grouping: undefined });
  await act(async () => api.current!.exportAs('csv'));
  const text = await new Promise<string>((done) => {
    const r = new FileReader();
    r.onload = () => done(String(r.result));
    r.readAsText(blob as Blob);
  });
  const lines = text.replace(/^\uFEFF/, '').trim().split('\r\n');
  expect(lines[lines.length - 1]).toBe('Grand Total,35');
});

it('copies a totals row with its label and values', () => {
  const { api } = mount({ groupTotals: 'bottom' });
  const s = api.current!.engine.getState();
  const at = s.visibleRows.findIndex((r) => r.total === 'group');
  const range = { start: { rowIndex: at, colIndex: 0 }, end: { rowIndex: at, colIndex: 1 } };
  expect(api.current!.copyRangeToTSV(range)).toBe('Total EMEA\t15');
});

it('does not take a totals row for a row to edit or select', () => {
  const { api } = mount({ groupTotals: 'bottom' });
  const e = api.current!.engine;
  const at = e.getState().visibleRows.findIndex((r) => r.total === 'group');
  expect(e.getState().visibleRows[at].kind).toBe('group');
  const result = api.current!.pasteTSVAt(at, 1, '99');
  expect(result.applied).toBe(0);
});

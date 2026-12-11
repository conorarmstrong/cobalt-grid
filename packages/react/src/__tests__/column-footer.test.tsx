import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, it } from 'vitest';
import { CobaltGrid, type CobaltGridColumn } from '../index.js';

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

function mount(columns: CobaltGridColumn<Rec>[], extra: Record<string, unknown> = {}) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  const root = createRoot(el);
  live.push(root);
  act(() => root.render(<CobaltGrid<Rec> rows={rows} columns={columns} {...extra} />));
  return el;
}

it('draws no footer band when no column has a footer', () => {
  const el = mount([{ key: 'region', title: 'Region' }]);
  expect(el.querySelector('.cg-row-footer')).toBeNull();
});

it('draws a footer cell with a label and an aggregate', () => {
  const el = mount([
    { key: 'region', title: 'Region', footer: 'Total' },
    { key: 'amount', title: 'Amount', dataType: 'number', footer: { aggFunc: 'sum' } },
  ]);
  const band = el.querySelector('.cg-row-footer');
  expect(band?.getAttribute('aria-label')).toBe('Column totals');
  const cells = band!.querySelectorAll('.cg-footer-cell');
  expect(cells[0].textContent).toBe('Total');
  expect(cells[1].textContent).toBe('35');
});

it('follows the filters', () => {
  const el = mount(
    [
      { key: 'region', title: 'Region' },
      { key: 'amount', title: 'Amount', dataType: 'number', footer: { aggFunc: 'sum' } },
    ],
    { filters: [{ colKey: 'region', operator: 'equals', value: 'EMEA' }] }
  );
  const text = el.querySelector('.cg-row-footer')?.textContent;
  expect(text).toBe('15');
});

it('lets footerRenderer draw the cell and gives it the context', () => {
  const el = mount(
    [
      {
        key: 'amount',
        title: 'Amount',
        dataType: 'number',
        footer: { aggFunc: 'max' },
        footerRenderer: ({ value, context }) => <b data-x="1">{`${String(context)}:${String(value)}`}</b>,
      },
    ],
    { context: 'ctx' }
  );
  expect(el.querySelector('.cg-row-footer b')?.textContent).toBe('ctx:20');
});

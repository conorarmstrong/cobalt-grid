import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { GridRow } from '@cobalt-grid/core';
import { CobaltGrid, type CobaltGridApi } from '../components/CobaltGrid.js';
import type { CobaltGridColumn } from '../components/grid/GridRow.js';

type Rec = Record<string, unknown>;

beforeAll(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

let live: { root: Root; container: HTMLElement } | null = null;
afterEach(() => {
  if (live) act(() => live?.root.unmount());
  live?.container.remove();
  live = null;
});

function makeRows(N: number): GridRow<Rec>[] {
  const rows: GridRow<Rec>[] = [];
  for (let i = 0; i < N; i++) {
    rows.push({
      id: `r${i}`,
      data: { qty: (i % 7) + 1, price: (i % 5) + 1, note: 'n' },
      formulas: { total: `=[r${i}|qty]*[r${i}|price]` },
    });
  }
  rows.push({ id: 'sum', data: {}, formulas: { total: `=SUM([r0|total]:[r${N - 1}|total])` } });
  return rows;
}

function setup(n = 5000) {
  // Counts how often each row's total cell is drawn
  const draws = new Map<string, number>();
  const columns: CobaltGridColumn<Rec>[] = [
    { key: 'qty', title: 'Qty', dataType: 'number', width: 100, editable: true },
    { key: 'price', title: 'Price', dataType: 'number', width: 100, editable: true },
    { key: 'note', title: 'Note', width: 100, editable: true },
    {
      key: 'total',
      title: 'Total',
      dataType: 'number',
      width: 100,
      cellRenderer: ({ row, value }) => {
        draws.set(String(row.id), (draws.get(String(row.id)) ?? 0) + 1);
        return String(value);
      },
    },
  ];
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  live = { root, container };
  let api: CobaltGridApi<Rec> | null = null;
  const rows = makeRows(n);
  act(() =>
    root.render(
      <CobaltGrid<Rec>
        rows={rows}
        columns={columns}
        getRowId={(d) => String((d as Rec).id)}
        onGridReady={(a) => {
          api = a;
        }}
      />
    )
  );
  return { api: () => api as CobaltGridApi<Rec>, draws, container };
}

describe('grid redraw after an edit on a formula sheet', () => {
  it('draws only the rows that depend on the edit', () => {
    const { api, draws, container } = setup();
    const drawnAtStart = new Set(draws.keys());
    expect(drawnAtStart.size).toBeGreaterThan(1);
    expect(drawnAtStart.has('r5')).toBe(true);
    draws.clear();
    act(() => {
      api().engine.updateCell('r5', 'qty', 100);
    });
    // Row 5 reads the edited cell. The sum row is off screen, so it is not drawn.
    expect(Array.from(draws.keys())).toEqual(['r5']);
    const total = container.querySelector('.cg-body [data-ri="5"] [data-ci="3"]')?.textContent;
    expect(total).toBe(String(100 * ((5 % 5) + 1)));
    console.info(`rows on screen ${drawnAtStart.size}, rows drawn after one edit ${draws.size}`);
  });

  it('draws the edited row and a summary row that reads it', () => {
    const { api, draws, container } = setup(8);
    draws.clear();
    act(() => {
      api().engine.updateCell('r2', 'qty', 10);
    });
    expect(Array.from(draws.keys()).sort()).toEqual(['r2', 'sum']);
    const cells = Array.from(container.querySelectorAll('.cg-body [data-ci="3"]')).map((c) => c.textContent);
    // Totals are qty * price: 1*1, 2*2, 10*3, 4*4, 5*5, 6*1, 7*2, 1*3. They sum to 98.
    expect(cells[2]).toBe('30');
    expect(cells[8]).toBe(String(1 + 4 + 30 + 16 + 25 + 6 + 14 + 3));
  });

  it('does not draw other rows when an edit changes a cell no formula reads', () => {
    const { api, draws } = setup();
    draws.clear();
    act(() => {
      api().engine.updateCell('r3', 'note', 'changed');
    });
    // The note column has no formula, so r3 draws because its own row changed and nothing else does
    expect(Array.from(draws.keys())).toEqual(['r3']);
  });
});

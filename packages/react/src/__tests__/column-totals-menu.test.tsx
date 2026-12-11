import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { CobaltGrid, type CobaltGridApi, type CobaltGridProps } from '../components/CobaltGrid.js';
import type { MenuEntry } from '../components/grid/menuTree.js';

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
});

const ROWS: Rec[] = Array.from({ length: 6 }, (_, i) => ({ id: i + 1, team: i % 2 ? 'a' : 'b', qty: i * 10 }));

function mount(props: Partial<CobaltGridProps<Rec>>, seen: MenuEntry[][]) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  let api: CobaltGridApi<Rec> | null = null;
  act(() =>
    root.render(
      <CobaltGrid<Rec>
        rows={ROWS}
        columns={[
          { key: 'team', title: 'Team', width: 100 },
          { key: 'qty', title: 'Qty', dataType: 'number', width: 100, aggFunc: 'sum' },
        ]}
        getRowId={(d) => d.id as number}
        rowHeight={30}
        columnMenuItems={(_p, defaults) => {
          seen.push(defaults);
          return defaults;
        }}
        onGridReady={(a) => (api = a)}
        {...props}
      />
    )
  );
  live.push({ root, container });
  const open = () => act(() => (container.querySelector('[data-col-key="qty"] .cg-header-menu-btn') as HTMLElement).click());
  return { api: () => api as CobaltGridApi<Rec>, open };
}

const grouping = { columns: ['team'], expandedGroups: {}, defaultExpanded: false };

describe('choose the total of a column', () => {
  it('offers a Total entry for a numeric column, with the current choice ticked', () => {
    const seen: MenuEntry[][] = [];
    const m = mount({ enableColumnTotals: true, grouping }, seen);
    m.open();
    const total = seen[0].find((e) => e.kind !== 'separator' && e.key === 'columnTotal');
    expect(total && total.kind !== 'separator' && total.items?.map((i) => (i.kind === 'separator' ? '' : i.label))).toEqual([
      'None', 'Sum', 'Average', 'Minimum', 'Maximum', 'Count', 'Median', 'Standard deviation', 'Variance', 'Range', 'Distinct count',
    ]);
    const sum = total && total.kind !== 'separator' ? total.items?.find((i) => i.kind !== 'separator' && i.key === 'total_sum') : undefined;
    expect(sum && sum.kind !== 'separator' && sum.checked).toBe(true);
  });

  it('is left out by default, and when nothing shows totals', () => {
    const off: MenuEntry[][] = [];
    mount({ grouping }, off).open();
    expect(off[0].some((e) => e.key === 'columnTotal')).toBe(false);
    const flat: MenuEntry[][] = [];
    mount({ enableColumnTotals: true }, flat).open();
    expect(flat[0].some((e) => e.key === 'columnTotal')).toBe(false);
  });

  it('changes the total the group rows show', () => {
    const m = mount({ enableColumnTotals: true, grouping }, []);
    const qtyOf = () => m.api().engine.getState().visibleRows.map((r) => (r.data as Rec).qty);
    expect(qtyOf()).toEqual([60, 90]);
    act(() => m.api().engine.setColumnAggFunc('qty', 'max'));
    expect(qtyOf()).toEqual([40, 50]);
    act(() => m.api().engine.setColumnAggFunc('qty', null));
    expect(qtyOf()).toEqual([undefined, undefined]);
    act(() => m.api().engine.setColumnAggFunc('qty', undefined));
    expect(qtyOf()).toEqual([60, 90]);
  });
});

import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { beforeAll, describe, expect, it } from 'vitest';
import { CobaltGrid, type CobaltGridApi } from '../components/CobaltGrid.js';

type Rec = Record<string, unknown>;

beforeAll(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

describe('Header select-all checkbox', () => {
  it('is not checked when the selected rows are filtered out', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    let api: CobaltGridApi<Rec> | null = null;
    const rows = [1, 2, 3, 4, 5].map((n) => ({ id: n, n }));
    act(() =>
      root.render(
        <CobaltGrid<Rec>
          rows={rows}
          columns={[{ key: 'n', title: 'N', dataType: 'number', width: 120 }]}
          getRowId={(d) => d.id as number}
          enableRowSelection
          onGridReady={(a) => {
            api = a;
          }}
        />
      )
    );
    act(() => api!.engine.setSelectedRowIds([1, 2, 3]));
    act(() => api!.engine.setFilters([{ colKey: 'n', operator: 'gt', value: '3' }]));
    expect(api!.engine.getState().filteredRowCount).toBe(2);
    const box = container.querySelector<HTMLInputElement>('.cg-header-row .cg-checkbox');
    expect(box).not.toBeNull();
    expect(box!.checked).toBe(false);
    act(() => root.unmount());
    container.remove();
  });
});

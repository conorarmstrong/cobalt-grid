import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { CobaltGrid, type CobaltGridApi } from '../components/CobaltGrid.js';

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

describe('refresh affordance for held rows', () => {
  it('shows a refresh button in the status bar and settles rows when pressed', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    let api: CobaltGridApi<Rec> | null = null;
    act(() =>
      root.render(
        <CobaltGrid<Rec>
          rows={[
            { id: 1, n: 1 },
            { id: 2, n: 2 },
          ]}
          columns={[{ key: 'n', title: 'N', width: 120, editable: true }]}
          getRowId={(d) => d.id as number}
          deferReordering
          onGridReady={(a) => {
            api = a;
          }}
        />
      )
    );
    live.push({ root, container });
    const engine = (api as unknown as CobaltGridApi<Rec>).engine;
    act(() => {
      engine.setSortModel([{ colKey: 'n', direction: 'asc' }]);
    });
    expect(container.querySelector('.cg-status-held')).toBeNull();
    act(() => {
      engine.updateCell(1, 'n', 9);
    });
    const held = container.querySelector('.cg-status-held');
    expect(held).not.toBeNull();
    expect(engine.getState().visibleRows.map((r) => r.id)).toEqual([1, 2]);
    act(() => {
      (held!.querySelector('button') as HTMLButtonElement).click();
    });
    expect(container.querySelector('.cg-status-held')).toBeNull();
    expect(engine.getState().visibleRows.map((r) => r.id)).toEqual([2, 1]);
  });
});

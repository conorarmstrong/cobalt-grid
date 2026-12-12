import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it } from 'vitest';
import { CobaltGrid, type CobaltGridApi } from '../components/CobaltGrid.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Rec = Record<string, unknown>;
const ROWS: Rec[] = [{ id: 1, a: 'x' }];
const COLUMNS = [{ key: 'a', title: 'A' }];

it('keeps the api object when localeText is a new object on every render', () => {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  const seen = new Set<unknown>();
  const draw = (tick: number) =>
    root.render(
      <CobaltGrid<Rec>
        rows={ROWS}
        columns={COLUMNS}
        getRowId={(d) => d.id as number}
        localeText={{ export: 'Out' }}
        isFullWidthRow={(r) => r.id === 99}
        renderFullWidthRow={() => null}
        data-tick={tick}
        onGridReady={(a: CobaltGridApi<Rec>) => void seen.add(a)}
        apiRef={{ current: null }}
        renderToolbar={({ api }) => (seen.add(api), null)}
      />
    );
  act(() => draw(0));
  act(() => draw(1));
  act(() => draw(2));
  expect(seen.size).toBe(1);
  act(() => root.unmount());
  container.remove();
});

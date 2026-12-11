import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, it } from 'vitest';
import { CobaltGrid, type CobaltGridApi } from '../index.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Rec = { id: number; name: string };
const live: Root[] = [];
afterEach(() => {
  for (const r of live.splice(0)) act(() => r.unmount());
  document.body.innerHTML = '';
});
const rows: Rec[] = [{ id: 1, name: 'a' }];

it('gives context to a renderer, and the column meta comes back with the column', () => {
  const el = document.createElement('div');
  document.body.appendChild(el);
  const root = createRoot(el);
  live.push(root);
  const apiRef = { current: null } as React.MutableRefObject<CobaltGridApi<Rec> | null>;
  act(() =>
    root.render(
      <CobaltGrid<Rec>
        rows={rows}
        apiRef={apiRef}
        context={{ lang: 'ga' }}
        columns={[
          {
            key: 'name',
            title: 'Name',
            meta: { note: 'hello' },
            cellRenderer: ({ context, column }) => (
              <i data-t="r">{`${(context as { lang: string }).lang}/${String(column.meta?.note)}`}</i>
            ),
          },
        ]}
      />
    )
  );
  expect(el.querySelector('[data-t="r"]')?.textContent).toBe('ga/hello');
  expect(apiRef.current?.getContext()).toEqual({ lang: 'ga' });
});

it('api.getContext reads the latest context', () => {
  const el = document.createElement('div');
  document.body.appendChild(el);
  const root = createRoot(el);
  live.push(root);
  const apiRef = { current: null } as React.MutableRefObject<CobaltGridApi<Rec> | null>;
  const draw = (context: unknown) =>
    act(() => root.render(<CobaltGrid<Rec> rows={rows} apiRef={apiRef} context={context} columns={[{ key: 'name', title: 'Name' }]} />));
  draw(1);
  draw(2);
  expect(apiRef.current?.getContext()).toBe(2);
});

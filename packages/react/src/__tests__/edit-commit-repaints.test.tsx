import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { GridRow } from '@cobalt-grid/core';
import { CobaltGrid, type CobaltGridApi } from '../components/CobaltGrid.js';
import type { CobaltGridColumn } from '../components/grid/GridRow.js';

type Rec = Record<string, unknown>;

beforeAll(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
afterEach(() => {
  document.body.innerHTML = '';
});

const columns: CobaltGridColumn<Rec>[] = Array.from({ length: 20 }, (_, i) => ({ key: `c${i}`, title: `C${i}`, width: 80, editable: true }));
const rows: Rec[] = Array.from({ length: 50 }, (_, r) => ({ id: r, ...Object.fromEntries(columns.map((c, i) => [c.key, `v${r}-${i}`])) }));

describe('one edit commit', () => {
  it('writes the edited row once', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    let api!: CobaltGridApi<Rec>;
    act(() => root.render(<CobaltGrid<Rec> rows={rows} columns={columns} getRowId={(d) => d.id as number} onGridReady={(a) => void (api = a)} />));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });
    const cell = container.querySelector<HTMLElement>('.cg-body [data-ri="3"] [data-ci="2"]')!;
    act(() => {
      cell.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
      window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    });
    const vp = container.querySelector<HTMLElement>('.cg-viewport')!;
    act(() => void vp.dispatchEvent(new KeyboardEvent('keydown', { key: 'F2', bubbles: true, cancelable: true })));
    const input = container.querySelector<HTMLInputElement>('.cg-cell-editor')!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'new');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    // The view asks the virtualizer for the row's place each time it binds the row, by either path
    let writes = 0;
    const realVirt = api.engine.getVirtualizer.bind(api.engine);
    api.engine.getVirtualizer = () => {
      const v = realVirt();
      return new Proxy(v, {
        get: (t, k) => (k === 'getRowOffset' ? (i: number) => (i === 3 && new Error().stack!.includes('bindRow') && writes++, t.getRowOffset(i)) : typeof t[k as keyof typeof t] === 'function' ? (t[k as keyof typeof t] as () => unknown).bind(t) : t[k as keyof typeof t]),
      });
    };
    act(() => void input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })));
    expect((api.engine.getRowById(3) as GridRow<Rec>).data.c2).toBe('new');
    expect(writes).toBe(1);
    act(() => root.unmount());
  });
});

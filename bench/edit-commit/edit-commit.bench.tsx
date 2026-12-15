// Edit commit benchmark: 10,000 rows by 20 columns, 200 edits of a Name-like cell, each committed with Enter.
// For the React grid and the element it reports the median time of the Enter key event handler, and the median number of times
// the view wrote the edited row. jsdom has no layout or paint, so the times are the JavaScript cost only. Run:
//   npx vitest run --config bench/edit-commit/vitest.config.ts
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, it } from 'vitest';
import type { ColumnDef, GridEngine } from '@cobalt-grid/core';
import { CobaltGrid, type CobaltGridApi } from '../../packages/react/src/components/CobaltGrid';
import type { CobaltGridColumn } from '../../packages/react/src/components/grid/GridRow';
import { CobaltGridElement, defineCobaltGridElement } from '../../packages/web-components/src/index';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
defineCobaltGridElement();

type Rec = Record<string, unknown>;
const ROWS = 10_000;
const COLS = 20;
const EDITS = 200;
const WARM = 10;

const keys = Array.from({ length: COLS }, (_, i) => `c${i}`);
const data: Rec[] = Array.from({ length: ROWS }, (_, r) => ({ id: r, ...Object.fromEntries(keys.map((k, i) => [k, i % 3 === 0 ? `name ${r}-${i}` : r * (i + 1)])) }));
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[xs.length >> 1];

/** Counts the times the view binds a row: it asks the virtualizer for the row's place once for each, by the fast path or the model path */
function countBinds(engine: GridEngine<Rec>): { reset(row: number): void; count(): number } {
  let target = -1;
  let n = 0;
  const real = engine.getVirtualizer.bind(engine);
  engine.getVirtualizer = () =>
    new Proxy(real(), {
      get(t, k) {
        const v = t[k as keyof typeof t];
        if (k !== 'getRowOffset') return typeof v === 'function' ? (v as () => unknown).bind(t) : v;
        return (i: number) => (i === target && new Error().stack!.includes('bindRow') && n++, t.getRowOffset(i));
      },
    });
  return { reset: (row) => ((target = row), (n = 0)), count: () => n };
}

const report = (name: string, times: number[], binds: number[]) =>
  console.log(`BENCH ${name}: median ${median(times).toFixed(3)} ms per edit, median ${median(binds)} row writes per edit, ${times.length} edits, ${ROWS} rows x ${COLS} columns`);

describe('edit commit', () => {
  it('React grid', async () => {
    const columns: CobaltGridColumn<Rec>[] = keys.map((k) => ({ key: k, title: k, width: 80, editable: true }));
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    let api!: CobaltGridApi<Rec>;
    act(() => root.render(<CobaltGrid<Rec> rows={data} columns={columns} getRowId={(d) => d.id as number} onGridReady={(a) => void (api = a)} />));
    await act(async () => void (await new Promise((r) => setTimeout(r, 100))));
    const binds = countBinds(api.engine);
    const times: number[] = [];
    const writes: number[] = [];
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    for (let i = 0; i < EDITS + WARM; i++) {
      const ri = 3 + (i % 10);
      const cell = container.querySelector<HTMLElement>(`.cg-body [data-ri="${ri}"] [data-ci="0"]`)!;
      act(() => {
        cell.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
        window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
      });
      act(() => void container.querySelector('.cg-viewport')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'F2', bubbles: true, cancelable: true })));
      const input = container.querySelector<HTMLInputElement>('.cg-cell-editor')!;
      act(() => {
        set.call(input, `edit ${i}`);
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
      binds.reset(ri);
      const t0 = performance.now();
      act(() => void input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })));
      const dt = performance.now() - t0;
      if (i >= WARM) {
        times.push(dt);
        writes.push(binds.count());
      }
    }
    report('react', times, writes);
    act(() => root.unmount());
  });

  it('element', () => {
    const columns: ColumnDef<Rec>[] = keys.map((k) => ({ key: k, title: k, width: 80 }));
    const el = document.createElement('cobalt-grid') as CobaltGridElement<Rec>;
    el.setAttribute('editable', '');
    document.body.appendChild(el);
    el.columns = columns;
    el.rows = data;
    const binds = countBinds(el.engine as GridEngine<Rec>);
    const q = (sel: string) => el.shadowRoot!.querySelector<HTMLElement>(sel)!;
    const times: number[] = [];
    const writes: number[] = [];
    for (let i = 0; i < EDITS + WARM; i++) {
      const ri = 3 + (i % 10);
      q(`[data-ri="${ri}"] [data-ci="0"]`).dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
      const input = q(`[data-ri="${ri}"] [data-ci="0"] input`) as HTMLInputElement;
      input.value = `edit ${i}`;
      binds.reset(ri);
      const t0 = performance.now();
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      const dt = performance.now() - t0;
      if (i >= WARM) {
        times.push(dt);
        writes.push(binds.count());
      }
    }
    report('element', times, writes);
    el.remove();
  });
});

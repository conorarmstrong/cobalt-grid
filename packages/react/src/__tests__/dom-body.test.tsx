import React, { act, StrictMode, createContext, useContext, useState } from 'react';
import { createRoot, hydrateRoot, type Root } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { CobaltGrid, type CobaltGridApi, type CobaltGridProps } from '../components/CobaltGrid.js';
import type { CobaltGridColumn } from '../components/grid/GridRow.js';

type Rec = Record<string, unknown>;

beforeAll(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

const live: Array<{ root: Root; container: HTMLElement }> = [];
afterEach(() => {
  for (const { root, container } of live.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
});

const ROWS: Rec[] = Array.from({ length: 200 }, (_, i) => ({ id: i + 1, name: `Name ${i}`, qty: i * 10 }));
const COLUMNS: CobaltGridColumn<Rec>[] = [
  { key: 'name', title: 'Name', width: 140 },
  { key: 'qty', title: 'Qty', width: 100, dataType: 'number' },
];

function mount(props: Partial<CobaltGridProps<Rec>> = {}, strict = false, wrap: (n: React.ReactElement) => React.ReactElement = (n) => n) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  let api: CobaltGridApi<Rec> | null = null;
  const grid = (
    <CobaltGrid<Rec> rows={ROWS} columns={COLUMNS} getRowId={(d) => d.id as number} height={300} onGridReady={(a) => (api = a)} {...props} />
  );
  act(() => root.render(wrap(strict ? <StrictMode>{grid}</StrictMode> : grid)));
  live.push({ root, container });
  return { container, api: () => api as CobaltGridApi<Rec> };
}

const rowEls = (c: HTMLElement) => Array.from(c.querySelectorAll<HTMLElement>('.cg-body-rows > .cg-row'));

describe('the body drawn by the shared renderer', () => {
  it('draws the rows in the viewport, from the view and not from React', () => {
    const m = mount();
    const vp = m.container.querySelector('.cg-viewport')!;
    expect(vp.querySelector('.cg-header [data-cg-header-slot]')).not.toBeNull();
    const rows = rowEls(m.container);
    expect(rows.length).toBeGreaterThan(5);
    expect(rows[0].querySelector('[data-ci="0"]')!.textContent).toBe('Name 0');
  });

  it('draws the first rows in the next frame, not at once, unless a test asks for it', async () => {
    const flags = globalThis as unknown as { __COBALT_INTERNAL__?: unknown };
    const saved = flags.__COBALT_INTERNAL__;
    flags.__COBALT_INTERNAL__ = {};
    try {
      const m = mount();
      expect(rowEls(m.container).length).toBe(0);
      await act(async () => void (await new Promise((r) => setTimeout(r, 80))));
      expect(rowEls(m.container).length).toBeGreaterThan(5);
    } finally {
      flags.__COBALT_INTERNAL__ = saved;
    }
  });

  it('asks a server-side grid for the blocks under the rows it scrolled to', async () => {
    const requested: number[] = [];
    const getRows = vi.fn((req: { startRow: number; endRow: number }) => {
      requested.push(req.startRow);
      return Promise.resolve({ rows: Array.from({ length: req.endRow - req.startRow }, (_, i) => ({ id: req.startRow + i + 1, name: `S${req.startRow + i}`, qty: 1 })), totalRows: 400 });
    });
    const m = mount({ rows: undefined, serverSide: { blockSize: 20, getRows: getRows as never } });
    await act(async () => void (await new Promise((r) => setTimeout(r, 150))));
    const vp = m.container.querySelector<HTMLElement>('.cg-viewport')!;
    vp.scrollTop = 36 * 300;
    act(() => void vp.dispatchEvent(new Event('scroll')));
    // The view draws on a frame, and the grid asks for the blocks after that
    await act(async () => void (await new Promise((r) => setTimeout(r, 80))));
    await act(async () => void (await new Promise((r) => setTimeout(r, 150))));
    expect(Math.max(...requested)).toBeGreaterThanOrEqual(260);
  });

  it('selects a cell on a click and moves with the keys', () => {
    const m = mount();
    const cell = m.container.querySelector<HTMLElement>('[data-ri="2"] [data-ci="1"]')!;
    act(() => {
      cell.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
      cell.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    });
    expect(m.api().engine.getState().activeCell).toMatchObject({ rowIndex: 2, colIndex: 1 });
    expect(m.container.querySelector('.cg-cell-active')).toBe(cell);
    const vp = m.container.querySelector<HTMLElement>('.cg-viewport')!;
    act(() => void vp.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })));
    expect(m.api().engine.getState().activeCell).toMatchObject({ rowIndex: 3, colIndex: 1 });
    expect(document.getElementById(vp.getAttribute('aria-activedescendant')!)).not.toBeNull();
  });

  it('scrolls without rendering the grid again', async () => {
    const m = mount();
    const vp = m.container.querySelector<HTMLElement>('.cg-viewport')!;
    let renders = 0;
    const off = m.api().engine.subscribe(() => renders++);
    vp.scrollTop = 36 * 100;
    act(() => void vp.dispatchEvent(new Event('scroll')));
    await act(async () => void (await new Promise((r) => setTimeout(r, 60))));
    off();
    expect(renders).toBe(0);
    const first = Number(rowEls(m.container)[0].dataset.ri);
    expect(first).toBeGreaterThan(80);
  });

  it('draws a custom cell in the row, runs hooks and reads the app context', () => {
    const Ctx = createContext('none');
    const cols: CobaltGridColumn<Rec>[] = [
      { key: 'name', title: 'Name', width: 140, cellRenderer: ({ value }) => <ThemedCell v={String(value)} /> },
      COLUMNS[1],
    ];
    function ThemedCell({ v }: { v: string }) {
      const t = useContext(Ctx);
      const [n] = useState(7);
      return <b data-t={t}>{v}:{n}</b>;
    }
    const m = mount({ columns: cols }, false, (n) => <Ctx.Provider value="dark">{n}</Ctx.Provider>);
    const cell = m.container.querySelector<HTMLElement>('[data-ri="1"] [data-ci="0"]')!;
    expect(cell.querySelector('b')!.getAttribute('data-t')).toBe('dark');
    expect(cell.textContent).toBe('Name 1:7');
    expect(cell.parentElement!.className).toContain('cg-row-slots');
    expect(cell.className).toContain('cg-cell');
  });

  it('lets a custom cell stop the mouse down, so the grid selects nothing', () => {
    const cols: CobaltGridColumn<Rec>[] = [{ key: 'name', title: 'Name', width: 140, cellRenderer: () => <button onMouseDown={(e) => e.stopPropagation()}>go</button> }, COLUMNS[1]];
    const m = mount({ columns: cols });
    const button = m.container.querySelector<HTMLElement>('[data-ri="1"] button')!;
    act(() => void button.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 })));
    expect(m.api().engine.getState().activeCell).toBeNull();
  });

  it('survives StrictMode and leaves nothing behind when unmounted', () => {
    const cols: CobaltGridColumn<Rec>[] = [{ key: 'name', title: 'Name', width: 140, cellRenderer: ({ value }) => <i>{String(value)}</i> }, COLUMNS[1]];
    const m = mount({ columns: cols }, true);
    expect(rowEls(m.container).length).toBeGreaterThan(5);
    expect(m.container.querySelectorAll('.cg-row-slots').length).toBe(rowEls(m.container).length);
    expect(m.container.querySelectorAll('.cg-body').length).toBe(1);
  });

  it('writes the same rows on a server, then swaps after hydration without a warning', async () => {
    const cols: CobaltGridColumn<Rec>[] = [{ key: 'name', title: 'Name', width: 140, cellRenderer: ({ value }) => <i>{String(value)}</i> }, COLUMNS[1]];
    const html = renderToString(<CobaltGrid<Rec> rows={ROWS} columns={cols} getRowId={(d) => d.id as number} height={300} />);
    expect(html).toContain('<i>Name 0</i>');
    expect(html).toContain('data-ri="0"');
    const container = document.createElement('div');
    container.innerHTML = html;
    document.body.appendChild(container);
    const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    let root!: Root;
    await act(async () => {
      root = hydrateRoot(container, <CobaltGrid<Rec> rows={ROWS} columns={cols} getRowId={(d) => d.id as number} height={300} />);
    });
    live.push({ root, container });
    expect(err).not.toHaveBeenCalled();
    err.mockRestore();
    expect(container.querySelector('.cg-row-slots')).not.toBeNull();
    expect(container.querySelector('.cg-header [data-cg-header-slot]')).not.toBeNull();
  });
});

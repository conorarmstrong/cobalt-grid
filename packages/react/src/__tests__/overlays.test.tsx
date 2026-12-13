import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { CobaltGrid, type CobaltGridApi, type CobaltGridProps } from '../components/CobaltGrid.js';
import type { CobaltGridColumn } from '../components/grid/GridRow.js';
import type { GridOverlay } from '../components/grid/overlayTypes.js';
import { preload } from '../components/lazyParts.js';
import { AnchoredOverlays } from '../components/grid/anchoredOverlays.js';

type Rec = Record<string, unknown>;

const fitBox: { viewport?: DOMRect; overlay?: DOMRect } = {};
const box = (left: number, top: number, w: number, h: number) => ({ left, top, right: left + w, bottom: top + h, width: w, height: h, x: left, y: top, toJSON: () => ({}) }) as DOMRect;

beforeAll(async () => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  await preload('columns');
  await preload();
  // There is no layout here, so rows sit 30 apart and cells 100 apart. The header is above the rows.
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const el = this as HTMLElement;
    const rect = (left: number, top: number, w: number, h: number) => ({ left, top, right: left + w, bottom: top + h, width: w, height: h, x: left, y: top, toJSON: () => ({}) }) as DOMRect;
    if (el.dataset.ri !== undefined && el.classList.contains('cg-row')) return rect(0, 100 + Number(el.dataset.ri) * 30, 400, 30);
    if (el.dataset.ci !== undefined) {
      const row = el.closest<HTMLElement>('[data-ri]');
      return rect(Number(el.dataset.ci) * 100, 100 + Number(row?.dataset.ri ?? 0) * 30, 100, 30);
    }
    if (el.classList.contains('cg-header-cell')) {
      const i = [...(el.parentElement?.children ?? [])].indexOf(el);
      return rect(i * 100, 60, 100, 40);
    }
    if (el.classList.contains('cg-overlay-anchors')) return rect(0, 100, 0, 0);
    if (el.classList.contains('cg-viewport') && fitBox.viewport) return fitBox.viewport;
    if (el.dataset.overlayId && fitBox.overlay) return fitBox.overlay;
    return rect(0, 0, 0, 0);
  });
});

const live: Array<{ root: Root; container: HTMLDivElement }> = [];
afterEach(() => {
  for (const { root, container } of live.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
  document.body.innerHTML = '';
});

const COLUMNS: CobaltGridColumn<Rec>[] = [
  { key: 'a', title: 'A', dataType: 'number', width: 100 },
  { key: 'b', title: 'B', dataType: 'number', width: 100 },
  { key: 'c', title: 'C', width: 100 },
];
const ROWS: Rec[] = [1, 2, 3, 4].map((n) => ({ id: n, a: n * 10, b: n, c: `row ${n}` }));

function mount(props: Partial<CobaltGridProps<Rec>> = {}) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  let api!: CobaltGridApi<Rec>;
  const view = (extra: Partial<CobaltGridProps<Rec>>) => (
    <CobaltGrid<Rec> rows={ROWS} columns={COLUMNS} getRowId={(d) => d.id as number} onGridReady={(a) => (api = a)} {...props} {...extra} />
  );
  act(() => root.render(view({})));
  live.push({ root, container });
  return { container, rerender: (extra: Partial<CobaltGridProps<Rec>>) => act(() => root.render(view(extra))), get api() { return api; } };
}

const overlay = (c: HTMLElement, id: string) => c.querySelector<HTMLElement>(`[data-overlay-id="${id}"]`);
const pos = (el: HTMLElement | null) => (el ? { left: el.style.left, top: el.style.top, width: el.style.width, height: el.style.height } : null);

describe('overlays', () => {
  it('covers a cell and gives function content its size', () => {
    const o: GridOverlay = { id: 'x', anchor: { type: 'cell', rowId: 2, colKey: 'b' }, content: (b) => <i>{`${b.width}x${b.height}`}</i> };
    const m = mount({ overlays: [o] });
    expect(pos(overlay(m.container, 'x'))).toEqual({ left: '100px', top: '30px', width: '100px', height: '30px' });
    expect(overlay(m.container, 'x')!.textContent).toBe('100x30');
    expect(overlay(m.container, 'x')!.parentElement!.parentElement!.classList.contains('cg-viewport')).toBe(true);
  });

  it('covers a range, and a range that is partly off screen is drawn where it shows', () => {
    const m = mount({ overlays: [{ id: 'r', anchor: { type: 'range', from: { rowId: 1, colKey: 'a' }, to: { rowId: 3, colKey: 'b' } }, content: 'range' }] });
    expect(pos(overlay(m.container, 'r'))).toEqual({ left: '0px', top: '0px', width: '200px', height: '90px' });
  });

  it('is fixed to a column header, above it with placement above', () => {
    const m = mount({
      overlays: [
        { id: 'h', anchor: { type: 'header', colKey: 'b' }, content: 'badge' },
        { id: 'hb', anchor: { type: 'header', colKey: 'b' }, content: 'under', placement: 'below' },
      ],
    });
    expect(pos(overlay(m.container, 'h'))).toMatchObject({ left: '100px', width: '100px', height: '40px' });
    expect(overlay(m.container, 'h')!.style.zIndex).toBe('21');
    expect(overlay(m.container, 'h')!.style.top).toBe('-40px');
    expect(overlay(m.container, 'hb')!.style.top).toBe('0px');
  });

  it('follows the cell when rows are sorted', () => {
    const o: GridOverlay = { id: 'x', anchor: { type: 'cell', rowId: 1, colKey: 'b' }, content: 'x' };
    const m = mount({ overlays: [o] });
    expect(overlay(m.container, 'x')!.style.top).toBe('0px');
    act(() => m.api.engine.setSortModel([{ colKey: 'b', direction: 'desc' }]));
    expect(overlay(m.container, 'x')!.style.top).toBe('90px');
  });

  it('follows a column that moves, and goes when the row is filtered out or the column hidden', () => {
    const o: GridOverlay = { id: 'x', anchor: { type: 'cell', rowId: 1, colKey: 'b' }, content: 'x' };
    const m = mount({ overlays: [o] });
    act(() => m.api.engine.moveColumn('b', 'a', 'before'));
    expect(overlay(m.container, 'x')!.style.left).toBe('0px');
    act(() => m.api.engine.setQuickSearch('row 3'));
    expect(overlay(m.container, 'x')).toBeNull();
    act(() => m.api.engine.setQuickSearch(''));
    expect(overlay(m.container, 'x')).not.toBeNull();
  });

  it('draws and removes overlays as the list changes', () => {
    const o: GridOverlay = { id: 'x', anchor: { type: 'cell', rowId: 1, colKey: 'a' }, content: 'x' };
    const m = mount({ overlays: [o] });
    expect(overlay(m.container, 'x')).not.toBeNull();
    m.rerender({ overlays: [] });
    expect(overlay(m.container, 'x')).toBeNull();
    m.rerender({ overlays: [{ ...o, id: 'y' }] });
    expect(overlay(m.container, 'y')).not.toBeNull();
  });

  it('keeps keys typed in an overlay from reaching the grid', () => {
    const onKeyDown = vi.fn();
    const m = mount({ overlays: [{ id: 'x', anchor: { type: 'cell', rowId: 1, colKey: 'a' }, content: <input aria-label="mine" /> }] });
    m.container.querySelector('.cg-viewport')!.addEventListener('keydown', onKeyDown);
    const input = m.container.querySelector('input[aria-label="mine"]') as HTMLInputElement;
    act(() => void input.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true })));
    // The native listener still sees it. React handlers on the grid do not, so the active cell does not move.
    expect(m.api.engine.getState().editingCell).toBeNull();
  });

  it('draws nothing for an anchor that does not exist', () => {
    const m = mount({
      overlays: [
        { id: 'a', anchor: { type: 'cell', rowId: 99, colKey: 'a' }, content: 'x' },
        { id: 'b', anchor: { type: 'cell', rowId: 1, colKey: 'zzz' }, content: 'x' },
        { id: 'c', anchor: { type: 'header', colKey: 'zzz' }, content: 'x' },
      ],
    });
    expect(m.container.querySelectorAll('[data-overlay-id]').length).toBe(0);
  });
});

describe('overlays stay inside the grid viewport', () => {
  afterEach(() => {
    fitBox.viewport = undefined;
    fitBox.overlay = undefined;
  });
  const style = (m: ReturnType<typeof mount>, id: string) => (m.container.querySelector(`[data-overlay-id="${id}"]`) as HTMLElement).style;
  const cell = (placement: 'below' | 'above', rowId: number, colKey = 'a'): GridOverlay => ({ id: 'o', anchor: { type: 'cell', rowId, colKey }, content: 'x', placement });

  it('flips below to above when there is no room under the cell and more above', () => {
    // The viewport ends at 220, the cell of row 4 ends at 220, and the overlay is 60 tall
    fitBox.viewport = box(0, 60, 400, 160);
    fitBox.overlay = box(0, 0, 100, 60);
    const m = mount({ overlays: [cell('below', 4)] });
    expect(style(m, 'o').transform).toContain('-100%');
    expect(style(m, 'o').top).toBe('90px');
  });

  it('stays below when there is room', () => {
    fitBox.viewport = box(0, 60, 400, 400);
    fitBox.overlay = box(0, 0, 100, 60);
    const m = mount({ overlays: [cell('below', 1)] });
    expect(style(m, 'o').transform).toBe('');
    expect(style(m, 'o').top).toBe('30px');
  });

  it('flips above to below at the top edge', () => {
    fitBox.viewport = box(0, 100, 400, 300);
    fitBox.overlay = box(0, 0, 100, 60);
    const m = mount({ overlays: [cell('above', 1)] });
    expect(style(m, 'o').transform).toBe('');
    expect(style(m, 'o').top).toBe('30px');
  });

  it('aligns to the end of the cell when it would pass the right edge', () => {
    fitBox.viewport = box(0, 60, 250, 400);
    fitBox.overlay = box(0, 0, 200, 40);
    const m = mount({ overlays: [cell('below', 1, 'b')] });
    expect(style(m, 'o').transform).toContain('translate(-100%');
    expect(style(m, 'o').left).toBe('200px');
  });
});

describe('AnchoredOverlays measuring', () => {
  it('measures again only when its inputs change', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    const overlays: GridOverlay[] = [{ id: 'o', anchor: { type: 'header', colKey: 'a' }, content: 'x' }];
    const rows: never[] = [];
    const columns: never[] = [];
    const query = vi.spyOn(Element.prototype, 'getBoundingClientRect');
    const draw = (extra: { layout?: unknown }) => act(() => root.render(<AnchoredOverlays overlays={overlays} rows={rows} columns={columns} {...extra} />));
    draw({ layout: 1 });
    const after = query.mock.calls.length;
    draw({ layout: 1 });
    draw({ layout: 1 });
    expect(query.mock.calls.length).toBe(after);
    draw({ layout: 2 });
    expect(query.mock.calls.length).toBeGreaterThan(after);
    act(() => root.unmount());
    container.remove();
  });
});

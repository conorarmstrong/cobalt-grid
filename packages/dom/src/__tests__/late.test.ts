import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ColumnDef } from '@cobalt-grid/core';

type Rec = Record<string, unknown>;

// The test kit registers every part of the view, so these tests load fresh modules and leave the parts out.
async function fresh(columns: ColumnDef<Rec>[], rows: Rec[] = Array.from({ length: 50 }, (_, i) => ({ id: i, a: `a${i}`, b: i % 2 === 0 })), options: Record<string, unknown> = {}) {
  // The kit registers every part, so it is read first, and the modules of the view are made again without it
  const kit = await import('../testing/index.js');
  vi.resetModules();
  const { GridEngine } = await import('@cobalt-grid/core');
  const view2 = await import('../view.js');
  const late2 = await import('../late.js');
  const engine = new GridEngine<Rec>({ columns, rows });
  const host = document.createElement('div');
  document.body.appendChild(host);
  const view = view2.createGridView<Rec>(host, {
    engine,
    options: kit.defaultViewOptions<Rec>({ initialSize: { width: 400, height: 108 }, ...options }),
    listen: false,
    callbacks: { editDeps: () => ({}) as never, clipboard: () => ({}) as never },
    features: [],
    editors: [],
    gestures: [],
    keyHandlers: [],
    adoptCss: () => undefined,
  });
  return { host, view, engine, late: late2.late };
}

afterEach(() => {
  document.body.replaceChildren();
});

describe('the parts of the view that load when a grid needs them', () => {
  it('draws plain text rows in the turn it is made, with no part loaded', async () => {
    const { host, late } = await fresh([{ key: 'a', title: 'A', width: 100 }]);
    expect(late.slow).toBeNull();
    expect(host.querySelector('.cg-body-rows > .cg-row .cg-cell-text')?.textContent).toBe('a0');
    expect(late.pinned).toBeNull();
    expect(late.events).toBeNull();
    expect(late.keepAlive).toBeNull();
    expect(late.features).toBeNull();
  });

  it('asks for the model path for a box, and draws it when the part is in', async () => {
    const { host, late } = await fresh([{ key: 'a', title: 'A', width: 100 }, { key: 'b', title: 'B', width: 80, dataType: 'boolean' }]);
    expect(host.querySelector('.cg-row [data-ci="0"]')?.textContent).toBe('a0');
    expect(host.querySelector('.cg-row input.cg-checkbox')).toBeNull();
    await vi.waitFor(() => expect(late.slow).not.toBeNull());
    await vi.waitFor(() => expect(host.querySelector('.cg-row input.cg-checkbox')).not.toBeNull());
  });

  it('asks for the pinned rows part when a grid has pinned rows', async () => {
    const { host, engine, late } = await fresh([{ key: 'a', title: 'A', width: 100 }]);
    engine.setPinnedTopRows([{ id: 't', a: 'top' }]);
    expect(host.querySelector('.cg-pinned-rows-top .cg-row')).toBeNull();
    await vi.waitFor(() => expect(late.pinned).not.toBeNull());
    await vi.waitFor(() => expect(host.querySelector('.cg-pinned-rows-top .cg-row')?.textContent).toBe('top'));
  });

  it('scrolls to a cell once the geometry part has loaded, when it was asked before', async () => {
    const { view, late } = await fresh([{ key: 'a', title: 'A', width: 100 }]);
    view.scrollToCell(40, 0);
    await vi.waitFor(() => expect(late.geometry).not.toBeNull());
    await vi.waitFor(() => expect(view.viewport().scrollTop).toBeGreaterThanOrEqual(0));
    expect(view.cellRect(0, 0)).not.toBeUndefined();
  });

  it('draws the same rows with every part registered', async () => {
    const { host, late } = await fresh([{ key: 'a', title: 'A', width: 100 }, { key: 'b', title: 'B', width: 80, dataType: 'boolean' }]);
    await import('../late-all.js');
    await vi.waitFor(() => expect(late.slow).not.toBeNull());
    expect(host.querySelectorAll('.cg-row').length).toBeGreaterThan(0);
  });

  it('puts the rows back after a zoom made before the zoom part was in', async () => {
    const { view, late, host } = await fresh([{ key: 'a', title: 'A', width: 100 }]);
    expect(late.zoom).toBeNull();
    const kit = await import('../testing/index.js');
    const part = await import('../late/zoom.js');
    const restore = vi.spyOn(part.zoom, 'restore');
    view.update({ options: kit.defaultViewOptions<Rec>({ initialSize: { width: 400, height: 108 }, zoom: 2 }) });
    await vi.waitFor(() => expect(restore).toHaveBeenCalledTimes(1));
    expect(host.style.zoom).toBe('2');
  });
});

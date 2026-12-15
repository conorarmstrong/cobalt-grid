import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { CobaltGrid, type CobaltGridPlugin } from '../index.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => {
  document.body.innerHTML = '';
});

const rows = [{ id: 1, n: 1 }, { id: 2, n: 2 }, { id: 3, n: 3 }];
const columns = [{ key: 'n', title: 'N' }];

function mount(plugins: CobaltGridPlugin<Record<string, unknown>>[]) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  const root = createRoot(el);
  const draw = (p: typeof plugins) => act(() => root.render(<CobaltGrid rows={rows} columns={columns} plugins={p} />));
  draw(plugins);
  return { el, root, draw };
}

it('starts a plugin, lets its hook change rows, and stops it on unmount', () => {
  const onInit = vi.fn();
  const onDestroy = vi.fn();
  const plugin: CobaltGridPlugin<Record<string, unknown>> = {
    name: 'only-even',
    onInit,
    onDestroy,
    pipelineHook: { transformRows: (r) => r.filter((x) => Number(x.id) % 2 === 0) },
  };
  const { el, root } = mount([plugin]);
  expect(onInit).toHaveBeenCalledTimes(1);
  expect(el.querySelectorAll('.cg-row[data-ri]').length).toBe(1);
  act(() => root.unmount());
  expect(onDestroy).toHaveBeenCalledTimes(1);
});

it('keeps a plugin when the list is a new array of the same plugins, and stops one that is removed', () => {
  const onInit = vi.fn();
  const onDestroy = vi.fn();
  const plugin: CobaltGridPlugin<Record<string, unknown>> = { name: 'p', onInit, onDestroy };
  const { draw } = mount([plugin]);
  draw([plugin]);
  expect(onInit).toHaveBeenCalledTimes(1);
  draw([]);
  expect(onDestroy).toHaveBeenCalledTimes(1);
});

it('leaves out a plugin that throws on start and still draws the grid', () => {
  const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const { el } = mount([{ name: 'bad', onInit: () => { throw new Error('no'); } }]);
  expect(el.querySelectorAll('.cg-row[data-ri]').length).toBe(3);
  expect(err).toHaveBeenCalled();
  err.mockRestore();
});

// The plugin manager is code that loads when a grid has plugins, so this starts from fresh modules, as a page's first load does
it('starts a plugin once the manager code has arrived, and never when the grid went first', async () => {
  vi.resetModules();
  const React2 = await import('react');
  const { createRoot: create } = await import('react-dom/client');
  const { pluginsPart } = await import('@cobalt-grid/core/internal');
  const { CobaltGrid: Grid } = await import('../index.js');
  expect(pluginsPart.get()).toBeUndefined();
  const onInit = vi.fn();
  const plugin: CobaltGridPlugin<Record<string, unknown>> = { name: 'late', onInit };
  const el = document.createElement('div');
  document.body.appendChild(el);
  const root = create(el);
  await React2.act(async () => root.render(<Grid rows={rows} columns={columns} plugins={[plugin]} />));
  expect(onInit).toHaveBeenCalledTimes(1);
  await React2.act(async () => root.unmount());

  vi.resetModules();
  const part = (await import('@cobalt-grid/core/internal')).pluginsPart;
  const Grid2 = (await import('../index.js')).CobaltGrid;
  const React3 = await import('react');
  const root2 = (await import('react-dom/client')).createRoot(el);
  const onInit2 = vi.fn();
  // Drawn and gone in one turn, before the code can arrive
  React3.act(() => root2.render(<Grid2 rows={rows} columns={columns} plugins={[{ name: 'gone', onInit: onInit2 }]} />));
  React3.act(() => root2.render(<Grid2 rows={rows} columns={columns} />));
  await part.load();
  await Promise.resolve();
  expect(onInit2).not.toHaveBeenCalled();
  // Unmount, so parts that load later do not update a grid after the test ends
  await React3.act(async () => root2.unmount());
  el.remove();
});

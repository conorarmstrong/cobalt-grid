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

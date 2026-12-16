import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

export const columns = [
  { key: 'name', title: 'Name', width: 140 },
  { key: 'qty', title: 'Qty', dataType: 'number' as const, width: 100 },
];
export const rows = [
  { id: 1, name: 'Widgets', qty: 4 },
  { id: 2, name: 'Gadgets', qty: 9 },
];

export type GridEl = HTMLElement & { rows: Array<{ id: unknown; data: Record<string, unknown> }>; columns: unknown[]; gridEngine: { getRowById(id: unknown): unknown } };

const roots: Array<{ root: Root; target: HTMLElement }> = [];
afterEach(() => {
  for (const { root, target } of roots.splice(0)) {
    act(() => root.unmount());
    target.remove();
  }
});

/** Mounts a tree and returns the container with a way to render again. */
export function mount(tree: ReactElement) {
  const target = document.createElement('div');
  document.body.append(target);
  const root = createRoot(target);
  roots.push({ root, target });
  act(() => root.render(tree));
  return { target, root, render: (next: ReactElement) => act(() => root.render(next)), unmount: () => act(() => root.unmount()) };
}

/** Waits for the element module to load and the first properties to land. */
export async function ready() {
  await act(async () => {
    await customElements.whenDefined('cobalt-grid');
    await new Promise((r) => setTimeout(r, 40));
  });
}

export const grid = (target: HTMLElement) => target.querySelector('cobalt-grid') as GridEl;

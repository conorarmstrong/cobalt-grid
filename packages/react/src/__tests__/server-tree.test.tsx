import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, it } from 'vitest';
import { CobaltGrid } from '../index.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Node = { id: string; name: string; kids: number };
const live: Root[] = [];
afterEach(() => {
  for (const r of live.splice(0)) act(() => r.unmount());
  document.body.innerHTML = '';
});
const wait = () => act(async () => void (await new Promise((r) => setTimeout(r, 150))));

const data: Record<string, Node[]> = {
  '': [{ id: 'a', name: 'Alpha', kids: 2 }, { id: 'b', name: 'Beta', kids: 0 }],
  a: [{ id: 'a1', name: 'Alpha one', kids: 0 }, { id: 'a2', name: 'Alpha two', kids: 0 }],
};

it('opens a server-side tree row from the arrow and shows its children', async () => {
  const paths: string[] = [];
  const el = document.createElement('div');
  document.body.appendChild(el);
  const root = createRoot(el);
  live.push(root);
  act(() =>
    root.render(
      <CobaltGrid<Node>
        columns={[{ key: 'name', title: 'Name' }]}
        treeData={{ enabled: true }}
        getRowId={(d) => d.id}
        serverSide={{
          tree: { hasChildren: (d) => d.kids > 0 },
          getRows: async (req) => {
            paths.push((req.treePath ?? []).join('/'));
            const all = data[(req.treePath ?? []).join('/')] ?? [];
            return { rows: all.slice(req.startRow, req.endRow), totalRows: all.length };
          },
        }}
      />
    )
  );
  await wait();
  const texts = () => Array.from(el.querySelectorAll('.cg-row .cg-cell')).map((c) => c.textContent);
  expect(texts()).toEqual(expect.arrayContaining(['Alpha', 'Beta']));
  const arrows = el.querySelectorAll('.cg-expand-btn');
  expect(arrows).toHaveLength(1);
  expect(arrows[0].getAttribute('aria-expanded')).toBe('false');
  act(() => (arrows[0] as HTMLButtonElement).click());
  await wait();
  expect(texts()).toEqual(expect.arrayContaining(['Alpha one', 'Alpha two']));
  expect(paths).toEqual(['', 'a']);
  expect(el.querySelector('.cg-expand-btn')?.getAttribute('aria-expanded')).toBe('true');
});

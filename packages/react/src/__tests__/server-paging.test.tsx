import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, it } from 'vitest';
import { CobaltGrid, type CobaltGridProps } from '../index.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Rec = { id: number; a: string };
const live: Root[] = [];
afterEach(() => {
  for (const r of live.splice(0)) act(() => r.unmount());
  document.body.innerHTML = '';
});
const wait = () => act(async () => void (await new Promise((r) => setTimeout(r, 150))));

function mount(props: Partial<CobaltGridProps<Rec>>) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  const root = createRoot(el);
  live.push(root);
  act(() => root.render(<CobaltGrid<Rec> columns={[{ key: 'a', title: 'A' }]} {...props} />));
  return el;
}

it('pages a server-side grid with the pager, one request for each page', async () => {
  const asked: Array<{ page?: number; pageSize?: number }> = [];
  const el = mount({
    pagination: { enabled: true, pageSize: 5 },
    serverSide: {
      paging: 'page',
      getRows: async (req) => {
        asked.push({ page: req.page, pageSize: req.pageSize });
        const rows = Array.from({ length: Math.min(5, 12 - req.startRow) }, (_, i) => ({ id: req.startRow + i, a: `row${req.startRow + i}` }));
        return { rows, totalRows: 12 };
      },
    },
  });
  await wait();
  const texts = () => Array.from(el.querySelectorAll('.cg-row .cg-cell')).map((c) => c.textContent);
  expect(texts()).toContain('row0');
  expect(texts()).not.toContain('row5');
  act(() => (el.querySelector('button[aria-label="Next page"]') as HTMLButtonElement).click());
  await wait();
  expect(texts()).toContain('row5');
  expect(texts()).not.toContain('row0');
  expect(asked).toEqual([
    { page: 0, pageSize: 5 },
    { page: 1, pageSize: 5 },
  ]);
  expect(el.querySelector('.cg-pagination')?.textContent).toContain('3');
});

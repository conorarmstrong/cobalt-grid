import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { CobaltGrid, type CobaltGridApi, type CobaltGridProps } from '../index.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Rec = { id: number; a: string };
const live: Root[] = [];
afterEach(() => {
  for (const r of live.splice(0)) act(() => r.unmount());
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});
const wait = () => act(async () => void (await new Promise((r) => setTimeout(r, 150))));

const N = 45;
const getRows = vi.fn(async (req: { startRow: number; endRow: number }) => ({
  rows: Array.from({ length: Math.max(0, Math.min(req.endRow, N) - req.startRow) }, (_, i) => ({ id: req.startRow + i, a: `row${req.startRow + i}` })),
  totalRows: N,
}));

function mount(props: Partial<CobaltGridProps<Rec>>) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  const root = createRoot(el);
  live.push(root);
  const apiRef = { current: null } as React.MutableRefObject<CobaltGridApi<Rec> | null>;
  act(() => root.render(<CobaltGrid<Rec> columns={[{ key: 'a', title: 'A' }]} apiRef={apiRef} serverSide={{ getRows, blockSize: 10 }} {...props} />));
  return { el, api: apiRef };
}

async function csv(run: () => Promise<void>): Promise<string[]> {
  let blob: Blob | undefined;
  URL.createObjectURL = ((b: Blob) => ((blob = b), 'blob:x')) as never;
  URL.revokeObjectURL = () => undefined;
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
  await act(run);
  if (!blob) return [];
  const text = await new Promise<string>((done) => {
    const r = new FileReader();
    r.onload = () => done(String(r.result));
    r.readAsText(blob as Blob);
  });
  return text.replace(/^\uFEFF/, '').trim().split('\r\n');
}

it('writes only the loaded rows by default', async () => {
  const { api } = mount({});
  await wait();
  const lines = await csv(() => api.current!.exportAs('csv'));
  expect(lines.length - 1).toBeLessThan(N);
});

it('fetches every row with allFromServer, and reports progress', async () => {
  const { api } = mount({});
  await wait();
  const progress: number[] = [];
  const lines = await csv(() => api.current!.exportAs('csv', { allFromServer: true, onProgress: (p) => progress.push(p.loaded) }));
  expect(lines).toHaveLength(N + 1);
  expect(lines[N]).toBe(`row${N - 1}`);
  expect(progress[progress.length - 1]).toBe(N);
});

it('does the same for every export when exportAllFromServer is set', async () => {
  const { api } = mount({ exportAllFromServer: true });
  await wait();
  const lines = await csv(() => api.current!.exportAs('csv'));
  expect(lines).toHaveLength(N + 1);
});

it('cuts at maxRows and tells the user', async () => {
  const { api, el } = mount({});
  await wait();
  const lines = await csv(() => api.current!.exportAs('csv', { allFromServer: true, maxRows: 15 }));
  expect(lines).toHaveLength(16);
  expect(el.textContent).toContain('The export stopped at 15 rows.');
});

it('writes no file when stopped or when a block fails', async () => {
  const { api, el } = mount({});
  await wait();
  const ctl = new AbortController();
  ctl.abort();
  expect(await csv(() => api.current!.exportAs('csv', { allFromServer: true, signal: ctl.signal }))).toEqual([]);
  getRows.mockRejectedValueOnce(new Error('offline'));
  expect(await csv(() => api.current!.exportAs('csv', { allFromServer: true }))).toEqual([]);
  expect(el.textContent).toContain('offline');
});

it('asks onBeforeExport before the server fetch and does not fetch when it says no', async () => {
  const onBeforeExport = vi.fn(() => false);
  const { api } = mount({ exportAllFromServer: true, onBeforeExport });
  await wait();
  getRows.mockClear();
  expect(await csv(() => api.current!.exportAs('csv'))).toEqual([]);
  expect(onBeforeExport).toHaveBeenCalledTimes(1);
  expect(getRows).not.toHaveBeenCalled();
});

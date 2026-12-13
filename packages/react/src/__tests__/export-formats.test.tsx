import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { CobaltGrid, type CobaltGridApi, type CobaltGridProps } from '../index.js';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

type Rec = { id: number; name: string; amount: number };
const live: Root[] = [];
afterEach(() => {
  for (const r of live.splice(0)) act(() => r.unmount());
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

const rows: Rec[] = Array.from({ length: 30 }, (_, i) => ({ id: i, name: `Name ${i}`, amount: i * 2 }));

function mount(props: Partial<CobaltGridProps<Rec>> = {}) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  const root = createRoot(el);
  live.push(root);
  const apiRef = { current: null } as React.MutableRefObject<CobaltGridApi<Rec> | null>;
  act(() =>
    root.render(
      <CobaltGrid<Rec>
        rows={rows}
        columns={[
          { key: 'name', title: 'Name' },
          { key: 'amount', title: 'Amount', dataType: 'number' },
        ]}
        apiRef={apiRef}
        {...props}
      />
    )
  );
  return apiRef;
}

async function download(run: () => Promise<void>): Promise<{ blob: Blob; name: string } | null> {
  let blob: Blob | undefined;
  let name = '';
  URL.createObjectURL = ((b: Blob) => ((blob = b), 'blob:x')) as never;
  URL.revokeObjectURL = () => undefined;
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    name = this.download;
  });
  await act(run);
  // The background path finishes after the call returns
  for (let i = 0; i < 100 && !blob; i++) await act(async () => new Promise((r) => setTimeout(r, 10)));
  return blob ? { blob, name } : null;
}

const bytesOf = async (blob: Blob) => new Uint8Array(await new Promise<ArrayBuffer>((done) => {
  const r = new FileReader();
  r.onload = () => done(r.result as ArrayBuffer);
  r.readAsArrayBuffer(blob);
}));

it('exports JSON Lines', async () => {
  const api = mount();
  const out = await download(() => api.current!.exportAs('jsonl', 'lines'));
  expect(out?.name).toBe('lines.jsonl');
  const text = new TextDecoder().decode(await bytesOf(out!.blob));
  const lines = text.trim().split('\n');
  expect(lines).toHaveLength(30);
  expect(JSON.parse(lines[2])).toEqual({ name: 'Name 2', amount: 4 });
});

it('exports Arrow and Parquet files', async () => {
  const api = mount();
  const arrow = await download(() => api.current!.exportAs('arrow', 'a'));
  expect(arrow?.name).toBe('a.arrow');
  const a = await bytesOf(arrow!.blob);
  expect(new TextDecoder().decode(a.subarray(0, 6))).toBe('ARROW1');
  const parquet = await download(() => api.current!.exportAs('parquet', 'p'));
  expect(parquet?.name).toBe('p.parquet');
  const p = await bytesOf(parquet!.blob);
  expect(new TextDecoder().decode(p.subarray(0, 4))).toBe('PAR1');
  expect(new TextDecoder().decode(p.subarray(p.length - 4))).toBe('PAR1');
});

it('passes PDF options through and follows a right-to-left grid', async () => {
  const api = mount({ dir: 'rtl' });
  const out = await download(() => api.current!.exportAs('pdf', { pdf: { watermark: 'DRAFT', coverPage: true, orientation: 'landscape' } }));
  const text = Array.from(await bytesOf(out!.blob), (b) => String.fromCharCode(b)).join('');
  expect(text).toContain('(DRAFT)');
  expect(text).toContain('/MediaBox [0 0 792 612]');
  expect(text.match(/\/Type \/Page /g)).toHaveLength(2);
});

it('writes in the background in chunks, with progress', async () => {
  const api = mount();
  const progress: string[] = [];
  const out = await download(() =>
    api.current!.exportAs('csv', { filename: 'bg', background: { chunkSize: 10 }, onWriteProgress: (p) => progress.push(`${p.phase}:${p.done}`) })
  );
  expect(out?.name).toBe('bg.csv');
  expect(progress).toEqual(['write:10', 'write:20', 'write:30', 'done:30']);
  const text = new TextDecoder('utf-8', { ignoreBOM: true }).decode(await bytesOf(out!.blob));
  expect(text.split('\r\n')).toHaveLength(31);
});

it('stops a background export when the signal aborts, and writes no file', async () => {
  const api = mount();
  const c = new AbortController();
  const out = await download(async () => {
    const p = api.current!.exportAs('parquet', { background: true, signal: c.signal });
    c.abort();
    await p;
  });
  expect(out).toBeNull();
});

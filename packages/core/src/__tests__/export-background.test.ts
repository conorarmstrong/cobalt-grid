import { describe, it, expect, vi } from 'vitest';
import { exportInBackground, exportToCSV, exportToJSONL, exportToXlsxBytes, type ColumnDef, type ExportProgress, type GridRow } from '../index';
import { runWorkerJob } from '../export-background';
import { readArrow, readParquet } from './helpers/columnar-readers';

interface R { name: string; n: number; d: Date }
const cols: ColumnDef<R>[] = [
  { key: 'name', title: 'Name' } as ColumnDef<R>,
  { key: 'n', title: 'N', dataType: 'number', valueFormatter: (v: unknown) => `#${String(v)}` } as ColumnDef<R>,
  { key: 'd', title: 'D' } as ColumnDef<R>,
];
const mk = (count: number): GridRow<R>[] =>
  Array.from({ length: count }, (_, i) => ({ id: String(i), kind: 'data' as const, data: { name: `row ${i}`, n: i, d: new Date(Date.UTC(2024, 0, 1 + i)) } }));
const dec = (b: Uint8Array) => new TextDecoder('utf-8', { ignoreBOM: true }).decode(b);

/** A worker that runs the job in this thread, after copying the message as a real worker would. */
function fakeWorker() {
  const listeners = new Set<(e: { data: unknown }) => void>();
  const w = {
    emit: (data: unknown) => listeners.forEach((fn) => fn({ data })),
    terminated: false,
    posted: 0,
    addEventListener: (_t: string, fn: (e: { data: unknown }) => void) => {
      if (_t === 'message') listeners.add(fn);
    },
    removeEventListener: (_t: string, fn: (e: { data: unknown }) => void) => {
      listeners.delete(fn);
    },
    postMessage(data: Parameters<typeof runWorkerJob>[0]) {
      w.posted++;
      const copy = structuredClone(data);
      setTimeout(() => runWorkerJob(copy, (message) => w.emit(structuredClone(message))));
    },
    terminate() {
      w.terminated = true;
    },
  };
  return w;
}

describe('exportInBackground on the main thread', () => {
  it('writes CSV in chunks that join into the one file the writer makes', async () => {
    const rows = mk(25);
    const seen: ExportProgress[] = [];
    const r = await exportInBackground(rows, cols, { format: 'csv', chunkSize: 10, writer: { bom: true }, onProgress: (p) => seen.push(p) });
    expect(dec(r.bytes)).toBe(exportToCSV(rows, cols, { bom: true }));
    expect(r.worker).toBe(false);
    expect(r.extension).toBe('csv');
    expect(seen.filter((p) => p.phase === 'write').map((p) => p.done)).toEqual([10, 20, 25]);
    expect(seen.at(-1)).toEqual({ phase: 'done', done: 25, total: 25 });
  });
  it('writes CSV for no rows as the header alone', async () => {
    const r = await exportInBackground([], cols, { format: 'csv' });
    expect(dec(r.bytes)).toBe(exportToCSV([], cols));
  });
  it('writes JSON Lines in chunks', async () => {
    const rows = mk(7);
    const r = await exportInBackground(rows, cols, { format: 'jsonl', chunkSize: 3 });
    expect(dec(r.bytes)).toBe(exportToJSONL(rows, cols));
  });
  it('writes XLSX as a stream and reports the rows it has read', async () => {
    const rows = mk(3000);
    const seen: number[] = [];
    const r = await exportInBackground(rows, cols, { format: 'xlsx', onProgress: (p) => p.phase === 'write' && seen.push(p.done) });
    expect(r.bytes[0]).toBe(0x50);
    expect(r.bytes[1]).toBe(0x4b);
    expect(r.mimeType).toContain('spreadsheetml');
    expect(exportToXlsxBytes(rows, cols)[0]).toBe(0x50);
    expect(seen.every((n, i) => i === 0 || n >= seen[i - 1])).toBe(true);
  });
  it('writes JSON, PDF, Arrow and Parquet in one block', async () => {
    const rows = mk(30);
    expect(JSON.parse(dec((await exportInBackground(rows, cols, { format: 'json' })).bytes))).toHaveLength(30);
    const pdf = await exportInBackground(rows, cols, { format: 'pdf', writer: { title: 'T' } });
    expect(dec(pdf.bytes.subarray(0, 5))).toBe('%PDF-');
    const arrowSeen: number[] = [];
    const arrow = await exportInBackground(rows, cols, { format: 'arrow', writer: { batchSize: 10 }, onProgress: (p) => p.phase === 'write' && arrowSeen.push(p.done) });
    expect(readArrow(arrow.bytes).rows).toBe(30);
    expect(arrowSeen).toEqual([0, 10, 20, 30]);
    const parquet = await exportInBackground(rows, cols, { format: 'parquet', writer: { rowGroupSize: 10 } });
    expect(readParquet(parquet.bytes).groups).toBe(3);
  });
  it('stops when the signal aborts, before and during the work', async () => {
    const c = new AbortController();
    c.abort();
    await expect(exportInBackground(mk(5), cols, { format: 'csv', signal: c.signal })).rejects.toMatchObject({ name: 'AbortError' });
    const later = new AbortController();
    const p = exportInBackground(mk(100), cols, { format: 'csv', chunkSize: 10, signal: later.signal, onProgress: (e) => e.done >= 20 && later.abort() });
    await expect(p).rejects.toMatchObject({ name: 'AbortError' });
  });
  it('rejects an unknown format', async () => {
    await expect(exportInBackground(mk(1), cols, { format: 'nope' as never })).rejects.toThrow('unknown format');
  });
});

describe('exportInBackground with a worker', () => {
  it('writes in the worker and reports its progress', async () => {
    const w = fakeWorker();
    const seen: ExportProgress[] = [];
    const rows = mk(40);
    const r = await exportInBackground(rows, cols, { format: 'arrow', writer: { batchSize: 10 }, worker: w as unknown as Worker, onProgress: (p) => seen.push(p) });
    expect(r.worker).toBe(true);
    expect(w.posted).toBe(1);
    expect(w.terminated).toBe(false);
    const t = readArrow(r.bytes);
    expect(t.rows).toBe(40);
    expect(t.columns[1].values.slice(0, 3)).toEqual([0, 1, 2]);
    expect(seen[0].phase).toBe('prepare');
    expect(seen.filter((p) => p.phase === 'write').map((p) => p.done)).toEqual([10, 20, 30, 40]);
    expect(seen.at(-1)?.phase).toBe('done');
  });
  it('gives a PDF the text the grid shows, and stops a worker it made', async () => {
    let made: ReturnType<typeof fakeWorker> | undefined;
    const rows = mk(3);
    const r = await exportInBackground(rows, cols, { format: 'pdf', worker: () => (made = fakeWorker()) as unknown as Worker });
    expect(r.worker).toBe(true);
    expect(made?.terminated).toBe(true);
    const text = Array.from(r.bytes, (b) => String.fromCharCode(b)).join('');
    expect(text).toContain('(#1)');
    expect(text).not.toContain('(##1)');
  });
  it('writes CSV in the worker with formatted text when asked', async () => {
    const r = await exportInBackground(mk(3), cols, { format: 'csv', writer: { formatted: true }, worker: fakeWorker() as unknown as Worker });
    expect(r.worker).toBe(true);
    expect(dec(r.bytes)).toBe(exportToCSV(mk(3), cols, { formatted: true }));
  });
  it('keeps dates and big numbers in Parquet from the worker', async () => {
    const r = await exportInBackground(mk(5), cols, { format: 'parquet', worker: fakeWorker() as unknown as Worker });
    expect(r.worker).toBe(true);
    expect(readParquet(r.bytes).columns[2].values[1]).toBe(Date.UTC(2024, 0, 2));
  });
  it('falls back to the main thread when the worker cannot take the message', async () => {
    const w = fakeWorker();
    w.postMessage = () => {
      throw new DOMException('could not be cloned', 'DataCloneError');
    };
    const r = await exportInBackground(mk(5), cols, { format: 'jsonl', worker: w as unknown as Worker });
    expect(r.worker).toBe(false);
    expect(dec(r.bytes)).toBe(exportToJSONL(mk(5), cols));
  });
  it('falls back when a writer option holds a function, which a worker cannot receive', async () => {
    const w = fakeWorker();
    const r = await exportInBackground(mk(5), cols, { format: 'pdf', writer: { pageLabel: () => 'x' }, worker: w as unknown as Worker });
    expect(r.worker).toBe(false);
    expect(w.posted).toBe(0);
  });
  it('falls back when the worker reports an error', async () => {
    const w = fakeWorker();
    w.postMessage = (data: { job: number }) => {
      setTimeout(() => w.emit({ job: data.job, type: 'error', message: 'boom' }));
    };
    const r = await exportInBackground(mk(2), cols, { format: 'jsonl', worker: w as unknown as Worker });
    expect(r.worker).toBe(false);
  });
  it('rejects with an AbortError when stopped while the worker runs', async () => {
    const w = fakeWorker();
    const c = new AbortController();
    const p = exportInBackground(mk(5), cols, { format: 'arrow', worker: w as unknown as Worker, signal: c.signal });
    c.abort();
    await expect(p).rejects.toMatchObject({ name: 'AbortError' });
  });
});

describe('runWorkerJob', () => {
  it('answers with an error message for a table it cannot write', () => {
    const post = vi.fn();
    runWorkerJob({ job: 7, format: 'pdf', table: { columns: [], rows: [] }, writer: { font: new Uint8Array(3) } }, post);
    expect(post).toHaveBeenCalledWith({ job: 7, type: 'error', message: expect.stringContaining('font') });
  });
});

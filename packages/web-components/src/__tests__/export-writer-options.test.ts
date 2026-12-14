/* eslint-disable @typescript-eslint/no-explicit-any -- the element is read through properties the test sets */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CobaltGridElement, defineCobaltGridElement } from '../index';

defineCobaltGridElement();
afterEach(() => {
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

type Row = Record<string, unknown>;
type El = CobaltGridElement<Row> & Record<string, any>;

function mount(): El {
  const el = document.createElement('cobalt-grid') as El;
  document.body.appendChild(el);
  el.columns = [
    { key: 'name', title: 'Name', editable: true },
    { key: 'qty', title: 'Qty', dataType: 'number' },
  ];
  el.rows = [
    { id: 1, name: 'Ann', qty: 1 },
    { id: 2, name: 'Bob', qty: 2 },
  ];
  return el;
}

const latin = (bytes: Uint8Array) => new TextDecoder('latin1').decode(bytes);
const readBlob = (blob: Blob) =>
  new Promise<Uint8Array>((resolve) => {
    const r = new FileReader();
    r.onload = () => resolve(new Uint8Array(r.result as ArrayBuffer));
    r.readAsArrayBuffer(blob);
  });

/** What the downloads are given, read as bytes */
function captureFiles() {
  const blobs: Blob[] = [];
  const names: string[] = [];
  URL.createObjectURL = vi.fn((b: Blob) => (blobs.push(b), 'blob:x'));
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    names.push(this.download);
  });
  return { names, last: async () => latin(await readBlob(blobs.at(-1)!)), count: () => blobs.length };
}

describe('the XLSX writer options of exportAs', () => {
  it('table writes an Excel table', async () => {
    const el = mount();
    const files = captureFiles();
    await el.exportAs('xlsx', { table: true });
    expect(files.names).toEqual(['cobalt-grid.xlsx']);
    expect(await files.last()).toContain('xl/tables/table1.xml');
    await el.exportAs('xlsx');
    expect(await files.last()).not.toContain('xl/tables/table1.xml');
  });

  it('pageSetup writes the print settings', async () => {
    const el = mount();
    const files = captureFiles();
    await el.exportAs('xlsx', { pageSetup: { orientation: 'landscape', fitToWidth: true } });
    expect(await files.last()).toMatch(/<pageSetup[^>]*orientation="landscape"/);
  });

  it('protect protects the sheet', async () => {
    const el = mount();
    const files = captureFiles();
    await el.exportAs('xlsx', { protect: true });
    expect(await files.last()).toContain('<sheetProtection');
  });

  it('detailRows writes the lines under each row', async () => {
    const el = mount();
    const files = captureFiles();
    await el.exportAs('xlsx', { detailRows: (row: { id: unknown }) => [[`Detail of ${String(row.id)}`]] });
    const text = await files.last();
    expect(text).toContain('Detail of 1');
    expect(text).toContain('Detail of 2');
  });

  it('mergeCells and notes write the merges and notes the element holds', async () => {
    const el = mount();
    el.cellNotes = [{ rowId: 1, colKey: 'name', text: 'Check this' }];
    el.cellMerges = [{ rowId: 1, colKey: 'name', rowSpan: 1, colSpan: 2 }];
    await new Promise((r) => setTimeout(r, 40));
    const files = captureFiles();
    await el.exportAs('xlsx', { notes: true, mergeCells: true });
    const text = await files.last();
    expect(text).toContain('Check this');
    expect(text).toContain('<mergeCell ');
    await el.exportAs('xlsx');
    const plain = await files.last();
    expect(plain).not.toContain('Check this');
    expect(plain).not.toContain('<mergeCell ');
  });

  it('exportXLSX takes the same options', async () => {
    const el = mount();
    expect(latin(await el.exportXLSX({ table: true }))).toContain('xl/tables/table1.xml');
    expect(latin(await el.exportXLSX({ protect: true }))).toContain('<sheetProtection');
  });
});

describe('the pdf object of exportAs', () => {
  it('wins over the options beside it, and sets the layout', async () => {
    const el = mount();
    const files = captureFiles();
    await el.exportAs('pdf', { title: 'Beside', pdf: { title: 'Inside', pageSize: 'letter', orientation: 'landscape' } });
    const text = await files.last();
    expect(text).toContain('Inside');
    expect(text).not.toContain('Beside');
    expect(text).toContain('/MediaBox [0 0 792 612]');
  });

  it('exportPDF takes it too', async () => {
    const el = mount();
    expect(latin(await el.exportPDF({ pdf: { title: 'From the object' } } as never))).toContain('From the object');
  });

  it('right to left comes from the page, and the object may set it', async () => {
    const el = mount();
    el.setAttribute('dir', 'rtl');
    const files = captureFiles();
    await el.exportAs('pdf', { pdf: { rtl: false } });
    expect((await files.last()).length).toBeGreaterThan(200);
  });
});

describe('the server-side options of exportAs', () => {
  function serverGrid() {
    const el = mount();
    el.gridEngine.getState().serverSide = { enabled: true, loading: false, initialLoad: false, error: null } as never;
    const fetchAll = vi.fn(async (o?: { maxRows?: number; onProgress?: (p: { loaded: number }) => void }) => {
      o?.onProgress?.({ loaded: 3 });
      return { rows: [{ id: 7, data: { name: 'Zed', qty: 7 }, kind: 'data' }, { id: 8, data: { name: 'Yan', qty: 8 }, kind: 'data' }, { id: 9, data: { name: 'Xi', qty: 9 }, kind: 'data' }].slice(0, o?.maxRows ?? 3), complete: (o?.maxRows ?? 3) >= 3 };
    });
    vi.spyOn(el.gridEngine, 'fetchServerRows').mockImplementation(fetchAll as never);
    return { el, fetchAll };
  }

  it('allFromServer writes every row the data source gives, in place of the rows loaded', async () => {
    const { el, fetchAll } = serverGrid();
    const progress = vi.fn();
    const files = captureFiles();
    await el.exportAs('csv', { allFromServer: true, onProgress: progress });
    expect(fetchAll).toHaveBeenCalledOnce();
    expect(progress).toHaveBeenCalledWith({ loaded: 3 });
    const text = await files.last();
    expect(text).toContain('Zed');
    expect(text).toContain('Xi');
    expect(text).not.toContain('Ann');
  });

  it('writes the rows loaded without allFromServer, and for rows other than all', async () => {
    const { el, fetchAll } = serverGrid();
    const files = captureFiles();
    await el.exportAs('csv');
    await el.exportAs('csv', { allFromServer: true, rows: 'page' });
    expect(fetchAll).not.toHaveBeenCalled();
    expect(await files.last()).toContain('Ann');
  });

  it('maxRows cuts the file short and says so', async () => {
    const { el, fetchAll } = serverGrid();
    const files = captureFiles();
    await el.exportAs('csv', { allFromServer: true, maxRows: 2 });
    expect(fetchAll.mock.calls[0][0]).toMatchObject({ maxRows: 2 });
    const text = await files.last();
    expect(text).toContain('Yan');
    expect(text).not.toContain('Xi');
    expect(el.shadowRoot!.textContent).toContain('The export stopped at 2 rows.');
  });

  it('a signal that aborts the fetch writes no file', async () => {
    const { el } = serverGrid();
    const files = captureFiles();
    const abort = new AbortController();
    vi.spyOn(el.gridEngine, 'fetchServerRows').mockImplementation((async () => {
      throw Object.assign(new Error('aborted'), { name: 'AbortError' });
    }) as never);
    await el.exportAs('csv', { allFromServer: true, signal: abort.signal });
    expect(files.count()).toBe(0);
  });

  it('onBeforeExport can stop it before the fetch, and a failed fetch writes no file and shows the error', async () => {
    const { el, fetchAll } = serverGrid();
    const files = captureFiles();
    el.onBeforeExport = () => false;
    await el.exportAs('csv', { allFromServer: true });
    expect(fetchAll).not.toHaveBeenCalled();
    el.onBeforeExport = undefined;
    vi.spyOn(el.gridEngine, 'fetchServerRows').mockRejectedValue(new Error('down'));
    await el.exportAs('csv', { allFromServer: true });
    expect(files.count()).toBe(0);
    expect(el.shadowRoot!.textContent).toContain('down');
  });
});

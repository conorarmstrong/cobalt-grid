import { afterEach, describe, expect, it, vi } from 'vitest';
import { CobaltGridElement, defineCobaltGridElement } from '../index';
import { editingPart } from '../parts';

// Each test loads the parts again, which is slow while other test files run
vi.setConfig({ testTimeout: 30_000 });
/** A part downloads on its own schedule, which is slower while other tests run */
const until = <R>(fn: () => R | Promise<R>) => vi.waitFor(fn, { timeout: 8000 });

defineCobaltGridElement();
afterEach(() => {
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

type Row = Record<string, unknown>;

function mount(): CobaltGridElement<Row> {
  const el = document.createElement('cobalt-grid') as CobaltGridElement<Row>;
  document.body.appendChild(el);
  el.columns = [
    { key: 'name', title: 'Name' },
    { key: 'qty', title: 'Qty', dataType: 'number' },
    { key: 'note', title: 'Note' },
  ];
  el.rows = [
    { id: 1, name: 'Ann', qty: 1, note: 'a' },
    { id: 2, name: 'Bob', qty: 2, note: 'b' },
    { id: 3, name: 'Cy', qty: 3, note: 'c' },
  ];
  return el;
}

const latin = (bytes: Uint8Array) => new TextDecoder('latin1').decode(bytes);

/** Records what a download is given */
function captureDownloads(): Array<{ name: string; type: string }> {
  const seen: Array<{ name: string; type: string }> = [];
  const blobs: Blob[] = [];
  URL.createObjectURL = vi.fn((b: Blob) => (blobs.push(b), 'blob:x'));
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    seen.push({ name: this.download, type: blobs.at(-1)!.type });
  });
  return seen;
}

describe('which rows and columns an export holds', () => {
  it('writes the columns named, in that order, hidden ones included', async () => {
    const el = mount();
    el.columns = el.columns.map((c) => (c.key === 'note' ? { ...c, hidden: true } : c));
    expect(await el.exportJSONL({ columns: ['note', 'name'] })).toBe('{"note":"a","name":"Ann"}\n{"note":"b","name":"Bob"}\n{"note":"c","name":"Cy"}\n');
  });

  it('leaves out a column that is not exportable and a key that is not a column', async () => {
    const el = mount();
    el.columns = [...el.columns.slice(0, 2), { key: 'note', title: 'Note', exportable: false }];
    expect((await el.exportJSONL({ columns: ['name', 'note', 'nope'] })).split('\n')[0]).toBe('{"name":"Ann"}');
  });

  it('writes the ticked rows with rows: selected', async () => {
    const el = mount();
    el.selectedRowIds = [3, 1];
    const lines = (await el.exportJSONL({ rows: 'selected' })).trim().split('\n');
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain('Ann');
    expect(lines[1]).toContain('Cy');
  });

  it('writes the rows of the page with rows: page', async () => {
    const el = mount();
    el.setAttribute('pagination', '');
    el.setAttribute('page-size', '2');
    expect((await el.exportJSONL({ rows: 'page' })).trim().split('\n')).toHaveLength(2);
    expect((await el.exportJSONL()).trim().split('\n')).toHaveLength(3);
  });

  it('applies to CSV, JSON and XLSX as well', async () => {
    const el = mount();
    el.selectedRowIds = [2];
    expect(el.exportCSV({ rows: 'selected', columns: ['qty'] })).toBe('Qty\r\n2');
    expect(JSON.parse(el.exportJSON({ rows: 'selected', columns: ['name'] }))).toEqual([{ name: 'Bob' }]);
    expect(latin(await el.exportXLSX({ rows: 'selected' }))).not.toContain('Ann');
  });

  it('runs skipRow on the chosen rows', async () => {
    const el = mount();
    el.selectedRowIds = [1, 2];
    expect(await el.exportJSONL({ rows: 'selected', skipRow: ({ row }) => row.id === 1 })).toContain('Bob');
    expect(await el.exportJSONL({ rows: 'selected', skipRow: ({ row }) => row.id === 1 })).not.toContain('Ann');
  });
});

describe('more formats', () => {
  it('writes JSON Lines', async () => {
    const el = mount();
    const lines = (await el.exportJSONL()).trim().split('\n');
    expect(lines).toHaveLength(3);
    expect(JSON.parse(lines[1])).toEqual({ name: 'Bob', qty: 2, note: 'b' });
  });

  it('writes an Arrow file', async () => {
    const bytes = await mount().exportArrow();
    expect(latin(bytes.subarray(0, 6))).toBe('ARROW1');
    expect(latin(bytes)).toContain('name');
  });

  it('writes a Parquet file', async () => {
    const bytes = await mount().exportParquet();
    expect(latin(bytes.subarray(0, 4))).toBe('PAR1');
    expect(latin(bytes.subarray(-4))).toBe('PAR1');
  });

  it('writes Excel XML, with a sheet name', async () => {
    const el = mount();
    expect(await el.exportXML2003()).toContain('ss:Name="CobaltGrid"');
    expect(await el.exportXML2003({ sheetName: 'Mine' })).toContain('ss:Name="Mine"');
  });

  it('writes a file in the background', async () => {
    const result = await mount().exportInBackground({ format: 'csv', columns: ['name'] });
    expect(result.extension).toBe('csv');
    expect(new TextDecoder().decode(result.bytes)).toContain('Cy');
    expect(new TextDecoder().decode(result.bytes)).not.toContain('Qty');
  });
});

describe('exportAs and the hooks', () => {
  it('downloads the file with the name and type of the format', async () => {
    const downloads = captureDownloads();
    const el = mount();
    const seen: unknown[] = [];
    el.addEventListener('cobalt-export', (e) => seen.push((e as CustomEvent).detail));
    await el.exportAs('jsonl', { filename: 'people' });
    await el.exportAs('parquet');
    expect(downloads).toEqual([
      { name: 'people.jsonl', type: 'application/x-ndjson' },
      { name: 'cobalt-grid.parquet', type: 'application/vnd.apache.parquet' },
    ]);
    expect(seen[0]).toMatchObject({ format: 'jsonl' });
    expect(seen[1]).toMatchObject({ format: 'parquet' });
  });

  it('tells onBeforeExport and onAfterExport the format, name and counts', async () => {
    captureDownloads();
    const el = mount();
    const before = vi.fn();
    const after = vi.fn();
    el.onBeforeExport = before;
    el.onAfterExport = after;
    el.selectedRowIds = [1, 2];
    await el.exportAs('csv', { rows: 'selected', columns: ['name'], filename: 'two' });
    expect(before).toHaveBeenCalledWith(expect.objectContaining({ format: 'csv', filename: 'two', rowCount: 2, columnCount: 1 }));
    expect(after).toHaveBeenCalledOnce();
  });

  it('writes nothing when onBeforeExport returns false', async () => {
    const downloads = captureDownloads();
    const el = mount();
    const after = vi.fn();
    el.onBeforeExport = () => false;
    el.onAfterExport = after;
    await el.exportAs('csv');
    expect(downloads).toEqual([]);
    expect(after).not.toHaveBeenCalled();
  });

  it('runs the hooks for the export buttons', async () => {
    const downloads = captureDownloads();
    const el = mount();
    const before = vi.fn(() => false);
    el.onBeforeExport = before;
    const csv = [...el.shadowRoot!.querySelectorAll<HTMLButtonElement>('.toolbar .btn')].find((b) => b.textContent === 'CSV')!;
    csv.click();
    await new Promise((r) => setTimeout(r, 50));
    expect(before).toHaveBeenCalledWith(expect.objectContaining({ format: 'csv' }));
    expect(downloads).toEqual([]);
  });
});

describe('print', () => {
  it('puts the table in a hidden frame, and removes it afterwards', async () => {
    const el = mount();
    const after = vi.fn();
    el.onAfterExport = after;
    await el.print({ title: 'People', columns: ['name'] });
    const frame = document.querySelector('iframe')!;
    expect(frame.getAttribute('aria-hidden')).toBe('true');
    expect(frame.srcdoc).toContain('<h1>People</h1>');
    expect(frame.srcdoc).toContain('Ann');
    expect(frame.srcdoc).not.toContain('Qty');
    expect(after).toHaveBeenCalledWith(expect.objectContaining({ format: 'print' }));
  });

  it('does nothing when onBeforeExport returns false', async () => {
    const el = mount();
    el.onBeforeExport = () => false;
    await el.print();
    expect(document.querySelector('iframe')).toBeNull();
  });
});

describe('importFile', () => {
  const csv = (text: string, name = 'in.csv') => new File([text], name, { type: 'text/csv' });

  it('adds the rows of a CSV, matching columns by title, and raises cobalt-import', async () => {
    const el = mount();
    const seen: CustomEvent[] = [];
    el.addEventListener('cobalt-import', (e) => seen.push(e as CustomEvent));
    const result = await el.importFile(csv('Name,Qty\nDee,4\nEd,5'));
    expect(result.imported).toBe(2);
    expect(el.rows).toHaveLength(5);
    expect(el.rows.at(-1)!.data).toMatchObject({ name: 'Ed', qty: 5 });
    expect(seen).toHaveLength(1);
    expect(seen[0].detail).toMatchObject({ imported: 2, fileName: 'in.csv' });
  });

  it('is one undo step', async () => {
    const el = mount();
    el.setAttribute('editable', '');
    // The editing code loads just after the grid is drawn, and only it records steps
    await editingPart.load();
    await new Promise((r) => setTimeout(r, 50));
    await el.importFile(csv('Name,Qty\nDee,4\nEd,5'));
    expect(el.canUndo).toBe(true);
    el.undo();
    expect(el.rows).toHaveLength(3);
  });

  it('replaces the rows with mode: replace', async () => {
    const el = mount();
    await el.importFile(csv('Name\nDee'), { mode: 'replace' });
    expect(el.rows.map((r) => (r.data as Row).name)).toEqual(['Dee']);
  });

  it('reads JSON', async () => {
    const el = mount();
    await el.importFile(new File([JSON.stringify([{ name: 'Fay', qty: 9 }])], 'in.json'));
    expect(el.rows.at(-1)!.data).toMatchObject({ name: 'Fay', qty: 9 });
  });

  it('reads an XLSX written by exportXLSX', async () => {
    const source = mount();
    const bytes = await source.exportXLSX({ columns: ['name', 'qty'] });
    const el = mount();
    await el.importFile(new File([bytes as BlobPart], 'in.xlsx'), { mode: 'replace' });
    expect(el.rows.map((r) => (r.data as Row).name)).toEqual(['Ann', 'Bob', 'Cy']);
  });

  it('refuses a read-only grid and a file that matches no column', async () => {
    const el = mount();
    await expect(el.importFile(csv('Nope\n1'))).rejects.toThrow('No column');
    el.gridEngine.setReadOnly(true);
    await expect(el.importFile(csv('Name\nZed'))).rejects.toThrow('read only');
  });

  it('can stop an import with onBeforeImport', async () => {
    const el = mount();
    const result = await el.importFile(csv('Name\nDee'), { onBeforeImport: () => false });
    expect(result.cancelled).toBe(true);
    expect(el.rows).toHaveLength(3);
  });

  it('uses the options of fileImport as defaults', async () => {
    const el = mount();
    el.fileImport = { mode: 'replace' };
    await el.importFile(csv('Name\nDee'));
    expect(el.rows).toHaveLength(1);
  });
});

describe('fileImport', () => {
  function drop(el: HTMLElement, file: File): Event {
    const event = new Event('drop', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'dataTransfer', { value: { types: ['Files'], files: [file] } });
    el.dispatchEvent(event);
    return event;
  }

  it('imports a dropped file and announces it', async () => {
    const el = mount();
    el.fileImport = true;
    // The drop is taken once the part has loaded and listens, so it is sent again until it is
    await until(() => expect(drop(el, new File(['Name\nDee'], 'in.csv')).defaultPrevented).toBe(true));
    await until(() => expect(el.rows).toHaveLength(4));
    await until(() => expect(el.shadowRoot!.textContent).toContain('Imported 1 rows.'));
  });

  it('says so when the file cannot be read', async () => {
    const el = mount();
    el.fileImport = true;
    await until(() => expect(drop(el, new File(['Nope\n1'], 'in.csv')).defaultPrevented).toBe(true));
    await until(() => expect(el.shadowRoot!.textContent).toContain('Could not import the file'));
  });

  it('ignores drops when it is off or turned off again', async () => {
    const el = mount();
    drop(el, new File(['Name\nDee'], 'in.csv'));
    el.fileImport = true;
    await new Promise((r) => setTimeout(r, 30));
    el.fileImport = false;
    await new Promise((r) => setTimeout(r, 30));
    const event = drop(el, new File(['Name\nDee'], 'in.csv'));
    expect(event.defaultPrevented).toBe(false);
    expect(el.rows).toHaveLength(3);
  });

  it('marks the element while a file is over it', async () => {
    const el = mount();
    el.fileImport = true;
    await new Promise((r) => setTimeout(r, 30));
    const over = new Event('dragover', { cancelable: true });
    Object.defineProperty(over, 'dataTransfer', { value: { types: ['Files'] } });
    el.dispatchEvent(over);
    expect(el.classList.contains('cg-file-over')).toBe(true);
    drop(el, new File(['Name\nDee'], 'in.csv'));
    expect(el.classList.contains('cg-file-over')).toBe(false);
  });
});

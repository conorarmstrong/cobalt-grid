/* eslint-disable @typescript-eslint/no-explicit-any -- the element is read through properties the test sets */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CobaltGridElement, defineCobaltGridElement } from '../index';
import { S } from '../../../../e2e/element-selectors';

defineCobaltGridElement();

type Row = Record<string, unknown>;
type El = CobaltGridElement<Row> & Record<string, any>;

function mount(attrs: Record<string, string> = {}): El {
  const el = document.createElement('cobalt-grid') as El;
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  document.body.appendChild(el);
  el.columns = [
    { key: 'name', title: 'Name', width: 120, editable: true },
    { key: 'price', title: 'Price', dataType: 'number', width: 100, editable: true },
    { key: 'qty', title: 'Qty', dataType: 'number', width: 100, editable: true },
  ];
  el.rows = [
    { id: 1, name: 'Anvil', price: 10, qty: 1 },
    { id: 2, name: 'Bolt', price: 50, qty: 2 },
    { id: 3, name: 'Cog', price: 90, qty: 3 },
  ];
  return el;
}

function mountWith(props: Record<string, unknown>, attrs: Record<string, string> = {}): El {
  const el = mount({ editable: '', ...attrs });
  Object.assign(el, props);
  return el;
}

const q = (el: Element, sel: string) => el.shadowRoot!.querySelector(sel) as HTMLElement;
const qa = (el: Element, sel: string) => Array.from(el.shadowRoot!.querySelectorAll<HTMLElement>(sel));
const cell = (el: Element, ri: number, ci: number) => q(el, `${S.body} ${S.row}[data-ri="${ri}"] ${S.cell}[data-ci="${ci}"]`);
const range = (r0: number, c0: number, r1 = r0, c1 = c0) => ({ start: { rowIndex: r0, colIndex: c0 }, end: { rowIndex: r1, colIndex: c1 } });
/** The editing code has loaded */
const ready = (el: El) => vi.waitFor(() => expect(el.edit).toBeTruthy()).then(() => new Promise<void>((r) => setTimeout(r, 60)));
/** The part has loaded and read what was set */
const settled = () => new Promise<void>((r) => setTimeout(r, 60));
const select = (el: El, r: ReturnType<typeof range>) => {
  el.gridEngine.setActiveCell(r.start);
  el.gridEngine.setSelectionRanges([r]);
};
const paste = (el: El, text: string) => {
  const e = new Event('paste', { bubbles: true, cancelable: true }) as Event & { clipboardData: unknown };
  e.clipboardData = { getData: () => text };
  q(el, '.grid, .cg-viewport').dispatchEvent(e);
};
const rows = (el: El) => el.gridEngine.getState().rawRows.map((r) => r.data as Row);

afterEach(() => document.body.replaceChildren());

describe('range highlights', () => {
  it('draws a property, follows a row by key and leaves out a row that is gone', async () => {
    const el = mount();
    el.rangeHighlights = [{ id: 'a', range: { start: { rowIndex: 0, colIndex: 0, rowId: 2 }, end: { rowIndex: 0, colIndex: 1, rowId: 2 } }, color: '#e11d48', label: 'Late' }];
    await vi.waitFor(() => expect(qa(el, '.cg-mark-h').length).toBe(2));
    expect(cell(el, 1, 0).querySelector('.cg-mark-h')).toBeTruthy();
    expect(cell(el, 0, 0).querySelector('.cg-mark-h')).toBeNull();
    expect(cell(el, 1, 0).querySelector('.cg-mark-h')!.getAttribute('style')).toContain('#e11d48');
    expect(cell(el, 1, 0).querySelector('.cg-sr-only')?.textContent).toBe('Late');
    el.gridEngine.setColumnFilter({ colKey: 'name', type: 'text', operator: 'contains', value: 'Anvil' } as never);
    await vi.waitFor(() => expect(qa(el, '.cg-mark-h').length).toBe(0));
  });

  it('adds, replaces, removes and clears highlights through the methods', async () => {
    const el = mount();
    await el.addRangeHighlight({ id: 'x', range: range(0, 0), color: 'red' });
    await vi.waitFor(() => expect(qa(el, '.cg-mark-h').length).toBe(1));
    await el.addRangeHighlight({ id: 'x', range: range(0, 0, 1, 0), color: 'red' });
    await vi.waitFor(() => expect(qa(el, '.cg-mark-h').length).toBe(2));
    await el.addRangeHighlight({ id: 'y', range: range(2, 2), color: 'blue' });
    await vi.waitFor(() => expect(qa(el, '.cg-mark-h').length).toBe(3));
    await el.removeRangeHighlight('x');
    await vi.waitFor(() => expect(qa(el, '.cg-mark-h').length).toBe(1));
    await el.clearRangeHighlights();
    await vi.waitFor(() => expect(qa(el, '.cg-mark-h').length).toBe(0));
  });

  it('drops a colour that could load a file', async () => {
    const el = mount();
    await el.addRangeHighlight({ id: 'x', range: range(0, 0), color: 'url(http://x/y.png)' });
    await vi.waitFor(() => expect(qa(el, '.cg-mark-h').length).toBe(1));
    expect(qa(el, '.cg-mark-h')[0].getAttribute('style') ?? '').not.toContain('url');
  });
});

describe('range handle', () => {
  it('draws the handle of the range kind, and the fill handle without it', async () => {
    const el = mount({ editable: '' });
    select(el, range(0, 0));
    await vi.waitFor(() => expect(qa(el, '.cg-fill-handle').length).toBe(1));
    expect(qa(el, '.cg-range-handle').length).toBe(0);
    el.rangeHandle = true;
    await vi.waitFor(() => expect(qa(el, '.cg-range-handle').length).toBe(1));
    el.rangeHandle = false;
    await vi.waitFor(() => expect(qa(el, '.cg-range-handle').length).toBe(0));
  });

  it('works through the attribute, and in a read-only grid', async () => {
    const el = mountWith({ rangeHandle: true }, { 'read-only': '' });
    select(el, range(0, 0));
    await vi.waitFor(() => expect(qa(el, '.cg-range-handle').length).toBe(1));
  });
});

describe('copy outline', () => {
  it('draws round the copied cells, and goes on Escape', async () => {
    const el = mountWith({ copyOutline: true });
    await ready(el);
    select(el, range(0, 0, 1, 1));
    cell(el, 0, 0).focus();
    const copy = new Event('copy', { bubbles: true, cancelable: true }) as Event & { clipboardData: unknown };
    const sets: Record<string, string> = {};
    copy.clipboardData = { setData: (k: string, v: string) => (sets[k] = v) };
    cell(el, 0, 0).dispatchEvent(copy);
    expect(sets['text/plain']).toBe('Anvil\t10\nBolt\t50');
    await vi.waitFor(() => expect(qa(el, '.cg-mark-c').length).toBe(4));
    cell(el, 0, 0).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true }));
    await vi.waitFor(() => expect(qa(el, '.cg-mark-c').length).toBe(0));
  });

  it('goes when the rows change', async () => {
    const el = mountWith({ copyOutline: true });
    await ready(el);
    select(el, range(0, 0));
    const copy = new Event('copy', { bubbles: true, cancelable: true }) as Event & { clipboardData: unknown };
    copy.clipboardData = { setData: () => undefined };
    cell(el, 0, 0).dispatchEvent(copy);
    await vi.waitFor(() => expect(qa(el, '.cg-mark-c').length).toBe(1));
    el.rows = [{ id: 9, name: 'New', price: 1, qty: 1 }];
    await vi.waitFor(() => expect(qa(el, '.cg-mark-c').length).toBe(0));
  });
});

describe('clipboardJson', () => {
  it('copies records as JSON, and pastes records into the columns whose keys they have', async () => {
    const el = mountWith({ clipboardJson: true });
    await ready(el);
    select(el, range(0, 0, 1, 1));
    const copy = new Event('copy', { bubbles: true, cancelable: true }) as Event & { clipboardData: unknown };
    const sets: Record<string, string> = {};
    copy.clipboardData = { setData: (k: string, v: string) => (sets[k] = v) };
    cell(el, 0, 0).dispatchEvent(copy);
    expect(JSON.parse(sets['text/plain'])).toEqual([{ name: 'Anvil', price: 10 }, { name: 'Bolt', price: 50 }]);
    expect(sets['text/html']).toContain('<table>');
    select(el, range(2, 1));
    paste(el, JSON.stringify([{ price: 7, qty: 8 }]));
    await vi.waitFor(() => expect(rows(el)[2]).toMatchObject({ name: 'Cog', price: 7, qty: 8 }));
  });

  it('pastes text that is not JSON as a table', async () => {
    const el = mountWith({ clipboardJson: true });
    await ready(el);
    select(el, range(0, 0));
    paste(el, 'Zed\t5');
    await vi.waitFor(() => expect(rows(el)[0]).toMatchObject({ name: 'Zed', price: 5 }));
  });

  it('leaves the copy as tab-separated text when off', async () => {
    const el = mount({ editable: '' });
    await ready(el);
    select(el, range(0, 0, 0, 1));
    const copy = new Event('copy', { bubbles: true, cancelable: true }) as Event & { clipboardData: unknown };
    const sets: Record<string, string> = {};
    copy.clipboardData = { setData: (k: string, v: string) => (sets[k] = v) };
    cell(el, 0, 0).dispatchEvent(copy);
    expect(sets['text/plain']).toBe('Anvil\t10');
  });
});

describe('paste modes', () => {
  it('update puts each pasted row on the row with the same key', async () => {
    const el = mount({ editable: '' });
    await ready(el);
    el.pasteMode = 'update';
    await settled();
    select(el, range(0, 0));
    paste(el, 'Cog\t900\t9\nAnvil\t100\t1\nNobody\t1\t1');
    await vi.waitFor(() => expect(rows(el)[2]).toMatchObject({ name: 'Cog', price: 900, qty: 9 }));
    expect(rows(el)[0]).toMatchObject({ name: 'Anvil', price: 100 });
    expect(rows(el)).toHaveLength(3);
  });

  it('update can match on another column with pasteKey', async () => {
    const el = mount({ editable: '' });
    await ready(el);
    el.pasteMode = 'update';
    el.pasteKey = 'qty';
    await settled();
    select(el, range(0, 1));
    paste(el, '5\t2\n6\t3');
    await vi.waitFor(() => expect(rows(el)[1].price).toBe(5));
    expect(rows(el)[0].price).toBe(10);
  });

  it('insert adds the pasted rows as new rows', async () => {
    const el = mountWith({ pasteMode: 'insert' });
    await ready(el);
    select(el, range(0, 0));
    paste(el, 'Dowel\t4\t4\nEye\t5\t5');
    await vi.waitFor(() => expect(rows(el)).toHaveLength(5));
    expect(rows(el)[3]).toMatchObject({ name: 'Dowel', price: 4 });
    expect(rows(el)[0].name).toBe('Anvil');
  });

  it('skipBlanks leaves a cell under a blank pasted cell', async () => {
    const el = mountWith({ pasteMode: 'overwrite', pasteSkipBlanks: true });
    await ready(el);
    select(el, range(0, 0));
    paste(el, 'Zed\t\t7');
    await vi.waitFor(() => expect(rows(el)[0].name).toBe('Zed'));
    expect(rows(el)[0]).toMatchObject({ price: 10, qty: 7 });
  });

  it('a plain paste is untouched when no tool is on', async () => {
    const el = mount({ editable: '' });
    await ready(el);
    select(el, range(0, 0));
    paste(el, 'Zed\t');
    await vi.waitFor(() => expect(rows(el)[0].name).toBe('Zed'));
  });
});

describe('previewChanges', () => {
  it('holds a paste in a list, marks the cells and writes on Enter', async () => {
    const el = mountWith({ previewChanges: true });
    await ready(el);
    select(el, range(0, 1));
    paste(el, '11\n22');
    await vi.waitFor(() => expect(q(el, '.cg-preview')).toBeTruthy());
    expect(rows(el)[0].price).toBe(10);
    expect(qa(el, '.cg-preview-table tbody tr').length).toBe(2);
    await vi.waitFor(() => expect(qa(el, '.cg-mark-p').length).toBe(2));
    q(el, '.cg-preview').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await vi.waitFor(() => expect(rows(el)[0].price).toBe(11));
    expect(rows(el)[1].price).toBe(22);
    expect(q(el, '.cg-preview')).toBeNull();
    expect(qa(el, '.cg-mark-p').length).toBe(0);
  });

  it('writes nothing on Escape', async () => {
    const el = mountWith({ previewChanges: true });
    await ready(el);
    select(el, range(0, 1));
    paste(el, '11');
    await vi.waitFor(() => expect(q(el, '.cg-preview')).toBeTruthy());
    q(el, '.cg-preview').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await vi.waitFor(() => expect(q(el, '.cg-preview')).toBeNull());
    expect(rows(el)[0].price).toBe(10);
  });

  it('does not ask when the paste would change nothing', async () => {
    const el = mountWith({ previewChanges: true });
    await ready(el);
    select(el, range(0, 1));
    paste(el, '10');
    await new Promise((r) => setTimeout(r, 30));
    expect(q(el, '.cg-preview')).toBeNull();
  });

  it('holds a fill too', async () => {
    const el = mountWith({ previewChanges: true });
    await ready(el);
    el.edit.smartFill(range(0, 1), range(0, 1, 2, 1));
    await vi.waitFor(() => expect(q(el, '.cg-preview')).toBeTruthy());
    expect(rows(el)[1].price).toBe(50);
    qa(el, '.cg-preview-actions button')[0].click();
    await vi.waitFor(() => expect(rows(el)[1].price).not.toBe(50));
  });
});

describe('bulk actions', () => {
  it('shows a bar for the selected rows, with the buttons, and takes them off', async () => {
    const el = mount({ editable: '', 'row-selection': '' });
    const seen = vi.fn();
    el.bulkActions = ['delete', { key: 'mine', label: 'Mine', onSelect: seen }];
    await ready(el);
    el.gridEngine.setSelectedRowIds([1, 3]);
    await vi.waitFor(() => expect(q(el, '.cg-bulk-bar')).toBeTruthy());
    expect(q(el, '.cg-bulk-count').textContent).toBe('2 selected');
    const labels = qa(el, '.cg-bulk-bar button').map((b) => b.textContent);
    expect(labels).toEqual(['Delete', 'Mine', 'Clear selection']);
    qa(el, '.cg-bulk-bar button')[1].click();
    expect(seen).toHaveBeenCalledOnce();
    expect(seen.mock.calls[0][0].rowIds).toEqual([1, 3]);
    expect(seen.mock.calls[0][0].rows.map((r: { id: unknown }) => r.id)).toEqual([1, 3]);
    qa(el, '.cg-bulk-bar button')[0].click();
    await vi.waitFor(() => expect(rows(el)).toHaveLength(1));
    el.gridEngine.setSelectedRowIds([]);
    await vi.waitFor(() => expect(q(el, '.cg-bulk-bar')).toBeNull());
  });

  it('true gives Export and Delete, and a read-only grid has no Delete', async () => {
    const el = mountWith({ bulkActions: true }, { 'row-selection': '' });
    await ready(el);
    el.gridEngine.setSelectedRowIds([2]);
    await vi.waitFor(() => expect(q(el, '.cg-bulk-bar')).toBeTruthy());
    expect(qa(el, '.cg-bulk-bar button').map((b) => b.textContent)).toEqual(['Export', 'Delete', 'Clear selection']);
    el.gridEngine.setReadOnly?.(true);
    el.setAttribute('read-only', '');
    el.gridEngine.setSelectedRowIds([2, 3]);
    await vi.waitFor(() => expect(qa(el, '.cg-bulk-bar button').map((b) => b.textContent)).toEqual(['Export', 'Clear selection']));
  });

  it('Clear selection clears the selection', async () => {
    const el = mountWith({ bulkActions: true }, { 'row-selection': '' });
    await ready(el);
    el.gridEngine.setSelectedRowIds([2]);
    await vi.waitFor(() => expect(q(el, '.cg-bulk-bar')).toBeTruthy());
    qa(el, '.cg-bulk-bar button').at(-1)!.click();
    expect(el.gridEngine.getState().selectedRowIds.size).toBe(0);
  });
});

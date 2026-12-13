import { describe, expect, it } from 'vitest';
import type { ColumnDef } from '@cobalt-grid/core';
import { buildModels, fakeEngine, normalise, writeDom, writeHtml } from '../testing/index.js';
import { remoteCursors } from '../features/remote-cursors.js';
import { cellButtons } from '../features/cell-buttons.js';

type Rec = Record<string, unknown>;
const COLS: ColumnDef<Rec>[] = [
  { key: 'name', title: 'Name', width: 100, copyButton: true } as ColumnDef<Rec>,
  { key: 'qty', title: 'Qty', width: 100, dataType: 'number' },
];
const ROWS: Rec[] = [{ id: 1, name: 'a', qty: 1 }, { id: 2, name: 'b', qty: 2 }];
const sam = { id: 'Sam', name: 'Sam', color: '#e11d48', cell: { rowId: '2', colKey: 'qty' } };
const rows = (cursors = [sam], features: unknown[] = [remoteCursors]) => buildModels(fakeEngine(ROWS, COLS), features as never, { remoteCursors: cursors, cellButtons: { copy: () => undefined, read: () => undefined } } as never);

describe('remoteCursors', () => {
  it('is needed only with cursors', () => {
    const state = fakeEngine(ROWS, COLS).getState() as never;
    expect(remoteCursors.needed({} as never, state)).toBe(false);
    expect(remoteCursors.needed({ remoteCursors: [] } as never, state)).toBe(false);
    expect(remoteCursors.needed({ remoteCursors: [sam] } as never, state)).toBe(true);
  });

  it('outlines the cell the user is on, matching the row id as text', () => {
    const [r1, r2] = rows();
    expect(r2.cells[1].cls).toContain('cg-cell-remote');
    expect(r2.cells[1].after).toHaveLength(1);
    expect(r1.cells[1].cls).not.toContain('cg-cell-remote');
    expect(r2.cells[0].cls).not.toContain('cg-cell-remote');
  });

  it('labels the cell with the name and colour, hides the label from screen readers and says it in text', () => {
    const [, r2] = rows();
    const mark = r2.cells[1].after[0];
    expect(mark.style).toEqual({ '--cg-remote-color': '#e11d48' });
    expect(mark.attrs).toEqual({ 'data-remote-cursor': '' });
    const [labels, sr] = mark.children!;
    expect(labels.attrs).toEqual({ 'aria-hidden': 'true' });
    expect(labels.children![0]).toMatchObject({ cls: 'cg-remote-cursor-label', text: 'Sam' });
    expect(sr.text).toBe('remoteCursorOn');
  });

  it('shows one user once when two tabs are on the same cell, and two users twice', () => {
    const [, r2] = rows([sam, { ...sam }, { ...sam, id: 'Kim', name: 'Kim', color: 'blue' }]);
    expect(r2.cells[1].after[0].children![0].children!.map((c) => c.text)).toEqual(['Sam', 'Kim']);
  });

  it('drops a colour that could load a file', () => {
    const [, r2] = rows([{ ...sam, color: 'url(https://example.com/x)' }]);
    expect(r2.cells[1].after[0].style).toEqual({ '--cg-remote-color': undefined });
  });

  it('puts the mark after the copy button', () => {
    const e = [{ ...sam, cell: { rowId: '1', colKey: 'name' } }];
    const [r1] = rows(e, [cellButtons, remoteCursors]);
    expect(r1.cells[0].after.map((n) => n.cls)).toEqual(['cg-copy-btn', 'cg-remote-cursor']);
  });

  it('gives a cell with another user another key', () => {
    expect(rows()[1].cells[1].key).not.toBe(rows([{ ...sam, name: 'Kim' }])[1].cells[1].key);
    expect(rows()[1].cells[1].key).not.toBe(rows([])[1].cells[1].key);
  });

  it('writes the same markup in the DOM and in HTML', () => {
    const m = rows()[1];
    const holder = document.createElement('div');
    holder.innerHTML = writeHtml(m);
    expect(normalise(writeDom(m))).toBe(normalise(holder.firstElementChild!));
  });
});

import { describe, expect, it, vi } from 'vitest';
import type { ColumnDef } from '@cobalt-grid/core';
import { buildModels, defaultViewOptions, fakeEngine, fakeView, writeDom, writeHtml } from '../testing/index.js';
import { cellButtons } from '../features/cell-buttons.js';

type Rec = Record<string, unknown>;
const COLS: ColumnDef<Rec>[] = [
  { key: 'a', title: 'A', copyButton: true } as ColumnDef<Rec>,
  { key: 'b', title: 'B', longText: true } as ColumnDef<Rec>,
  { key: 'c', title: 'C', copyButton: true, longText: true } as ColumnDef<Rec>,
  { key: 'd', title: 'D', dataType: 'button', copyButton: true } as ColumnDef<Rec>,
  { key: 'e', title: 'E' },
];
const buttons = { copy: vi.fn(), read: vi.fn() };
const engine = () => fakeEngine([{ id: 1, a: 'x', b: 'y', c: 'z', d: 'w', e: 'v' }], COLS);
const models = (e = engine()) => buildModels(e, [cellButtons as never], { cellButtons: buttons } as never);
const classes = (cellKey: string, e = engine()) => models(e)[0].cells.find((c) => c.colKey === cellKey)!.after.map((n) => n.cls);

describe('cellButtons', () => {
  it('is needed only with a handler and a column that asks for a button', () => {
    const state = engine().getState() as never;
    expect(cellButtons.needed({ cellButtons: buttons } as never, state)).toBe(true);
    expect(cellButtons.needed({} as never, state)).toBe(false);
    expect(cellButtons.needed({ cellButtons: buttons } as never, fakeEngine([{ id: 1, e: 1 }], [{ key: 'e', title: 'E' }]).getState() as never)).toBe(false);
  });

  it('draws the copy button, the read-more button, or both, after the content', () => {
    expect(classes('a')).toEqual(['cg-copy-btn']);
    expect(classes('b')).toEqual(['cg-readmore-btn']);
    expect(classes('c')).toEqual(['cg-copy-btn', 'cg-readmore-btn']);
    expect(classes('e')).toEqual([]);
  });

  it('draws no copy button in a button column', () => {
    expect(classes('d')).toEqual([]);
  });

  it('labels the buttons with the column and marks them for the dispatcher', () => {
    const [copy] = models()[0].cells.find((c) => c.colKey === 'a')!.after;
    expect(copy.attrs).toMatchObject({ 'aria-label': 'copyCell: A', 'data-cg-part': 'copyButton', 'data-cg-action': 'copy-cell', type: 'button' });
  });

  it('draws no button in a cell that is being edited', () => {
    const e = engine();
    e.setEditingCell({ rowIndex: 0, colIndex: 0 });
    expect(classes('a', e)).toEqual([]);
  });

  it('gives a cell with buttons another key than the same cell without', () => {
    const withButtons = models()[0].cells[0].key;
    const without = buildModels(engine(), [], {})[0].cells[0].key;
    expect(withButtons).not.toBe(without);
  });

  it('writes the same markup in the DOM and in HTML', () => {
    const m = models()[0];
    const holder = document.createElement('div');
    holder.innerHTML = writeHtml(m);
    expect(writeDom(m).querySelectorAll('button').length).toBe(holder.querySelectorAll('button').length);
    expect(holder.querySelectorAll('button').length).toBe(4);
  });

  it('runs the copy and read-more handlers with the cell the button is in', () => {
    const e = engine();
    const view = fakeView(e, { rowHeight: 36, widths: [100, 100, 100, 100, 100], width: 600, height: 200 });
    const hooks = cellButtons.install({ engine: e, view, options: () => defaultViewOptions({ cellButtons: buttons }) as never, invalidate: () => undefined, anchor: { capture: () => ({ rowId: 0, offset: 0 }), restore: () => undefined }, keepAlive: () => () => undefined, layout: () => undefined as never, t: (k) => k } as never);
    const button = document.createElement('button');
    button.className = 'cg-readmore-btn';
    const hit = { ri: 0, ci: 1 } as never;
    hooks.actions!['copy-cell'](hit, new Event('click'));
    expect(buttons.copy).toHaveBeenCalledWith(0, 1);
    document.body.append(button);
    const click = new Event('click', { bubbles: true });
    button.dispatchEvent(click);
    Object.defineProperty(click, 'target', { value: button });
    hooks.actions!['read-more'](hit, click);
    expect(buttons.read).toHaveBeenCalledWith(0, 1, button);
    button.remove();
  });
});

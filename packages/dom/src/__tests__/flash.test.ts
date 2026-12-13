import { describe, expect, it } from 'vitest';
import type { ColumnDef } from '@cobalt-grid/core';
import { buildModels, fakeEngine, modelEnv, normalise, writeDom, writeHtml } from '../testing/index.js';
import { buildRowModel } from '../model/row-model.js';
import { createModelEnv } from '../model/cell-model.js';
import { flash } from '../features/flash.js';

type Rec = Record<string, unknown>;
const COLS: ColumnDef<Rec>[] = [
  { key: 'a', title: 'A', width: 100, dataType: 'number', flashOnChange: true },
  { key: 'b', title: 'B', width: 100 },
];
const ROWS: Rec[] = [{ id: 1, a: 10, b: 'x' }, { id: 2, a: 20, b: 'y' }];
const engine = () => fakeEngine(ROWS, COLS);
const before = (m: { cells: Array<{ colKey: string | null; before: Array<{ cls?: string }> }> }, key: string) => m.cells.find((c) => c.colKey === key)!.before.map((n) => n.cls);

describe('flash', () => {
  it('is needed for flashes asked for, or a column that flashes on change', () => {
    const plain = fakeEngine(ROWS, [COLS[1]]).getState() as never;
    expect(flash.needed({} as never, plain)).toBe(false);
    expect(flash.needed({ flash: new Map() } as never, plain)).toBe(false);
    expect(flash.needed({ flash: new Map([[1, new Map()]]) } as never, plain)).toBe(true);
    expect(flash.needed({} as never, engine().getState() as never)).toBe(true);
  });

  it('draws a flash asked for, with its tone and duration, on that cell only', () => {
    const map = new Map([[2, new Map([['b', { seq: 1, duration: 500, tone: 'up' as const }]])]]);
    const [r1, r2] = buildModels(engine(), [flash as never], { flash: map } as never);
    expect(before(r1, 'b')).toEqual([]);
    expect(before(r2, 'b')).toEqual(['cg-flash cg-flash-up']);
    const node = r2.cells[1].before[0];
    expect(node.style).toEqual({ 'animation-duration': '500ms' });
    expect(node.attrs).toEqual({ 'aria-hidden': 'true' });
  });

  it('starts a flash again with a new seq, so the node is new', () => {
    const at = (seq: number) => buildModels(engine(), [flash as never], { flash: new Map([[1, new Map([['b', { seq, duration: 300, tone: 'neutral' as const }]])]]) } as never)[0].cells[1];
    expect(at(1).before[0].key).not.toBe(at(2).before[0].key);
    expect(at(1).key).not.toBe(at(2).key);
  });

  it('flashes a cell of a column with flashOnChange when its value goes up or down, and not before', () => {
    const e = engine();
    const env = modelEnv(e, [flash as never], {});
    const draw = () => buildRowModel(createModelEnv({ engine: e, options: env.options, layout: env.layout, scale: env.scale, colStart: env.colStart, colEnd: env.colEnd, hooks: env.hooks }), e.getState().visibleRows[0], 0);
    expect(before(draw(), 'a')).toEqual([]);
    e.updateCell(1, 'a', 15);
    expect(before(draw(), 'a')).toEqual(['cg-flash cg-flash-up']);
    // The flash stays until the value changes again, as the node of the last change
    expect(before(draw(), 'a')).toEqual(['cg-flash cg-flash-up']);
    e.updateCell(1, 'a', 5);
    expect(before(draw(), 'a')).toEqual(['cg-flash cg-flash-down']);
  });

  it('does not flash the first time it sees a row, nor a row whose value did not change', () => {
    const rows = buildModels(engine(), [flash as never], {});
    expect(before(rows[0], 'a')).toEqual([]);
    expect(before(rows[1], 'a')).toEqual([]);
  });

  it('writes the same markup in the DOM and in HTML', () => {
    const map = new Map([[2, new Map([['b', { seq: 1, duration: 500, tone: 'down' as const }]])]]);
    const m = buildModels(engine(), [flash as never], { flash: map } as never)[1];
    const holder = document.createElement('div');
    holder.innerHTML = writeHtml(m);
    expect(normalise(writeDom(m))).toBe(normalise(holder.firstElementChild!));
  });
});

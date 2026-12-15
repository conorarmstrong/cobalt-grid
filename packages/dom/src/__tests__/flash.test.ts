import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ColumnDef } from '@cobalt-grid/core';
import { buildModels, fakeEngine, modelEnv, normalise, writeDom, writeHtml } from '../testing/index.js';
import { buildRowModel } from '../model/row-model.js';
import { createModelEnv } from '../model/cell-model.js';
import { flash, FLASH_BURST, FLASH_MIN_GAP, FLASH_WINDOW } from '../features/flash.js';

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
    // A change after the minimum gap flashes again, the other way
    vi.useFakeTimers();
    vi.setSystemTime(Date.now() + 1000);
    e.updateCell(1, 'a', 5);
    expect(before(draw(), 'a')).toEqual(['cg-flash cg-flash-down']);
    vi.useRealTimers();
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

describe('flash limits (WCAG 2.3.1)', () => {
  afterEach(() => vi.useRealTimers());

  const setup = (rows: Rec[]) => {
    const e = fakeEngine(rows, COLS);
    const env = modelEnv(e, [flash as never], {});
    const mk = () => createModelEnv({ engine: e, options: env.options, layout: env.layout, scale: env.scale, colStart: env.colStart, colEnd: env.colEnd, hooks: env.hooks });
    const draw = (i = 0) => buildRowModel(mk(), e.getState().visibleRows[i], i);
    return { e, draw };
  };
  const nodeOf = (m: ReturnType<ReturnType<typeof setup>['draw']>) => m.cells.find((c) => c.colKey === 'a')!.before[0];

  it('starts no more than three flashes on a cell in any second', () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    const { e, draw } = setup(ROWS);
    draw();
    const starts: number[] = [];
    let last: string | undefined;
    // A value that changes every 50 ms for three seconds
    for (let t = 0; t <= 3000; t += 50) {
      vi.setSystemTime(t);
      e.updateCell(1, 'a', 100 + t);
      const n = nodeOf(draw());
      if (n && n.key !== last) {
        starts.push(t);
        last = n.key;
      }
    }
    expect(starts.length).toBeGreaterThan(0);
    for (const t of starts) expect(starts.filter((u) => u >= t && u < t + 1000).length).toBeLessThanOrEqual(3);
    for (let i = 1; i < starts.length; i++) expect(starts[i] - starts[i - 1]).toBeGreaterThanOrEqual(FLASH_MIN_GAP);
  });

  it('joins a change inside the gap to the flash showing, without restarting it', () => {
    vi.useFakeTimers();
    vi.setSystemTime(1000);
    const { e, draw } = setup(ROWS);
    draw();
    e.updateCell(1, 'a', 15);
    const first = nodeOf(draw());
    vi.setSystemTime(1000 + FLASH_MIN_GAP - 1);
    e.updateCell(1, 'a', 16);
    expect(nodeOf(draw()).key).toBe(first.key);
    vi.setSystemTime(1000 + FLASH_MIN_GAP);
    e.updateCell(1, 'a', 17);
    expect(nodeOf(draw()).key).not.toBe(first.key);
  });

  it('dims the flashes that follow a burst of cells, and goes back to full once the window has passed', () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    const rows = Array.from({ length: FLASH_BURST + 6 }, (_, i) => ({ id: i + 1, a: 1, b: 'x' }));
    const { e, draw } = setup(rows);
    for (let i = 0; i < rows.length; i++) draw(i);
    for (let i = 0; i < rows.length; i++) e.updateCell(i + 1, 'a', 2);
    const styles = rows.map((_, i) => nodeOf(draw(i)).style);
    expect(styles.slice(0, FLASH_BURST).every((s) => !s)).toBe(true);
    expect(styles.slice(FLASH_BURST).every((s) => s && s.filter === 'opacity(0.35)')).toBe(true);
    vi.setSystemTime(FLASH_WINDOW + 1);
    e.updateCell(1, 'a', 3);
    expect(nodeOf(draw(0)).style).toBeUndefined();
  });

  it('limits a flash asked for the same way: a repeat inside the gap joins the one showing, a burst is dimmed', () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    const ask = (seq: number, rows: number[] = [1]) => new Map(rows.map((r) => [r, new Map([['b', { seq, duration: 500, tone: 'up' as const }]])]));
    const e = engine();
    const env = modelEnv(e, [flash as never], {});
    const draw = (seq: number, rows?: number[], i = 0) => {
      env.options.flash = ask(seq, rows) as never;
      const mk = createModelEnv({ engine: e, options: env.options, layout: env.layout, scale: env.scale, colStart: env.colStart, colEnd: env.colEnd, hooks: env.hooks });
      return buildRowModel(mk, e.getState().visibleRows[i], i).cells[1].before[0];
    };
    const first = draw(1);
    vi.setSystemTime(FLASH_MIN_GAP - 1);
    expect(draw(2).key).toBe(first.key);
    vi.setSystemTime(FLASH_MIN_GAP);
    expect(draw(3).key).toBe('m3');
    expect(first.style).toEqual({ 'animation-duration': '500ms' });
  });

  it('dims the flashes asked for beyond a burst of cells', () => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    const rows = Array.from({ length: FLASH_BURST + 2 }, (_, i) => ({ id: i + 1, a: 1, b: 'x' }));
    const e = fakeEngine(rows, COLS);
    const map = new Map(rows.map((r) => [r.id, new Map([['b', { seq: 1, duration: 500, tone: 'up' as const }]])]));
    const models = buildModels(e, [flash as never], { flash: map } as never);
    const styles = models.map((m) => m.cells[1].before[0].style as Record<string, string>);
    expect(styles.slice(0, FLASH_BURST).every((s) => s.filter === undefined)).toBe(true);
    expect(styles.slice(FLASH_BURST).every((s) => s.filter === 'opacity(0.35)')).toBe(true);
  });
});

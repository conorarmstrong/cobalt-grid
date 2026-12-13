import { afterEach, describe, expect, it } from 'vitest';
import type { ColumnDef } from '@cobalt-grid/core';
import { createGridView } from '../view.js';
import { Dirty, type ViewOptions } from '../contracts/view.js';
import type { RenderFeature } from '../contracts/feature.js';
import { defaultViewOptions, fakeEngine, normalise, testEnv } from '../testing/index.js';

type Rec = Record<string, unknown>;

// A feature with a hook sends every row through the model. A grid without one draws plain text cells directly.
// Both must write the same DOM.
const hooked: RenderFeature<Rec> = { id: 'noop', part: 'noop', cssParts: [], needed: () => true, deps: Dirty.DATA, install: () => ({ cellModel: () => '' }) };

const COLS: ColumnDef<Rec>[] = [
  { key: 'a', title: 'A', width: 80, pinned: 'left' },
  { key: 'b', title: 'B', width: 90, dataType: 'number' },
  { key: 'c', title: 'C', width: 100 },
  { key: 'd', title: 'D', width: 70, dataType: 'boolean' },
  { key: 'e', title: 'E', width: 100, dataType: 'percent' },
  { key: 'f', title: 'F', width: 60, pinned: 'right' },
];
const ROWS: Rec[] = Array.from({ length: 60 }, (_, i) => ({ id: i + 1, a: `a${i}`, b: i * 3, c: `c${i}`, d: i % 2 === 0, e: i / 100, f: `f${i}` }));

const live: Array<() => void> = [];
afterEach(() => {
  for (const f of live.splice(0)) f();
  document.body.innerHTML = '';
});

function mount(engine: ReturnType<typeof fakeEngine<Rec>>, features: RenderFeature<Rec>[], options: Partial<ViewOptions<Rec>> = {}) {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const env = testEnv();
  const view = createGridView<Rec>(host, {
    engine,
    options: defaultViewOptions<Rec>({ initialSize: { width: 300, height: 144 }, ...options }),
    listen: true,
    callbacks: { editDeps: () => ({}) as never, clipboard: () => ({}) as never },
    features,
    editors: [],
    gestures: [],
    keyHandlers: [],
    adoptCss: () => undefined,
    env,
  });
  live.push(() => view.destroy());
  return { host, view, env };
}

/** The drawn rows, in row order, in the DOM contract's normal form */
const rows = (host: HTMLElement): string =>
  Array.from(host.querySelectorAll<HTMLElement>('.cg-body-rows > .cg-row'))
    .sort((x, y) => Number(x.dataset.ri) - Number(y.dataset.ri))
    .map((r) => normalise(r))
    .join('');

function both(options: Partial<ViewOptions<Rec>> = {}, setup: (e: ReturnType<typeof fakeEngine<Rec>>) => void = () => undefined) {
  const e1 = fakeEngine(ROWS, COLS);
  const e2 = fakeEngine(ROWS, COLS);
  setup(e1);
  setup(e2);
  const fast = mount(e1, [], options);
  const slow = mount(e2, [hooked], options);
  return { fast, slow, e1, e2 };
}

describe('the fast path of plain text cells', () => {
  it('writes the rows of the model path, with pinned columns on both sides', () => {
    const { fast, slow } = both();
    expect(rows(fast.host)).toBe(rows(slow.host));
    expect(fast.host.querySelectorAll('.cg-cell-text').length).toBeGreaterThan(10);
  });

  it('writes the active cell, a range, and the selected rows', () => {
    const setup = (e: ReturnType<typeof fakeEngine<Rec>>) => {
      e.setActiveCell({ rowIndex: 1, colIndex: 2 });
      e.setSelectionRanges([{ start: { rowIndex: 1, colIndex: 1 }, end: { rowIndex: 2, colIndex: 4 } }]);
      e.setSelectedRowIds([2, 3]);
    };
    const { fast, slow } = both({ gridId: 'gid', rowSelect: true }, setup);
    expect(rows(fast.host)).toBe(rows(slow.host));
    expect(fast.host.querySelectorAll('#gid-active').length).toBe(1);
  });

  it('writes the same after the selection moves and an edit changes a value', () => {
    const { fast, slow, e1, e2 } = both({ gridId: 'gid', testIds: true, fillHandle: 'fill' });
    for (const e of [e1, e2]) {
      e.setActiveCell({ rowIndex: 0, colIndex: 1 });
      e.setSelectionRanges([{ start: { rowIndex: 0, colIndex: 1 }, end: { rowIndex: 1, colIndex: 1 } }]);
      e.updateCell(2, 'c', 'changed');
      e.setActiveCell({ rowIndex: 2, colIndex: 3 });
    }
    expect(rows(fast.host)).toBe(rows(slow.host));
    expect(fast.host.textContent).toContain('changed');
    expect(fast.host.querySelector('.cg-fill-handle')).not.toBeNull();
  });

  it('writes the same after scrolling both sideways and down, and back', () => {
    const { fast, slow } = both({ columnOverscan: 0 });
    for (const m of [fast, slow]) {
      m.host.scrollTop = 36 * 20;
      m.host.scrollLeft = 120;
      m.host.dispatchEvent(new Event('scroll'));
      m.env.tick();
    }
    expect(rows(fast.host)).toBe(rows(slow.host));
    for (const m of [fast, slow]) {
      m.host.scrollTop = 0;
      m.host.scrollLeft = 0;
      m.host.dispatchEvent(new Event('scroll'));
      m.env.tick();
    }
    expect(rows(fast.host)).toBe(rows(slow.host));
  });

  it('writes the same when the columns change', () => {
    const { fast, slow, e1, e2 } = both();
    for (const e of [e1, e2]) {
      e.setColumnWidth('c', 160);
      e.setColumnPinned('b', 'left');
    }
    expect(rows(fast.host)).toBe(rows(slow.host));
  });

  it('does not use a fast cell for a column the app draws, and still draws the others', () => {
    const e = fakeEngine(ROWS, COLS);
    const host = document.createElement('div');
    document.body.appendChild(host);
    const slotsLog: string[] = [];
    const view = createGridView<Rec>(host, {
      engine: e,
      options: defaultViewOptions<Rec>({ initialSize: { width: 500, height: 72 } }),
      listen: false,
      callbacks: { editDeps: () => ({}) as never, clipboard: () => ({}) as never },
      features: [],
      editors: [],
      gestures: [],
      keyHandlers: [],
      adoptCss: () => undefined,
      env: testEnv(),
      slots: {
        wantsCell: (_k, col) => col.key === 'c',
        wantsEditor: () => false,
        wantsRow: () => false,
        attachRow: (r) => void slotsLog.push(`attach ${r.id} ${[...r.cells.keys()].join(',')}`),
        updateRow: () => undefined,
        detachRow: () => undefined,
        flush: () => undefined,
      },
    });
    live.push(() => view.destroy());
    const row = host.querySelector('.cg-body-rows > .cg-row')!;
    expect(row.querySelectorAll('.cg-center > .cg-cell-text').length).toBe(0);
    expect(row.querySelector('.cg-center > .cg-cell[data-ci="1"] > .cg-cell-text')).not.toBeNull();
    expect(slotsLog[0]).toContain('c2');
  });

  it('keeps the quick path for the columns a feature says it does not touch, and writes the same DOM', () => {
    const seen = new Set<string>();
    const tag = (columns: boolean): RenderFeature<Rec> => ({
      id: 'tag',
      part: 'tag',
      cssParts: [],
      needed: () => true,
      deps: Dirty.DATA,
      install: () => ({
        ...(columns ? { columns: (col: ColumnDef<Rec>) => col.key === 'c' } : {}),
        cellModel: (m, p) => {
          if (columns) seen.add(p.column.key);
          if (p.column.key === 'c') m.cls.push('tagged');
          return p.column.key === 'c' ? 'tag' : '';
        },
      }),
    });
    const scoped = mount(fakeEngine(ROWS, COLS), [tag(true)]);
    const whole = mount(fakeEngine(ROWS, COLS), [tag(false)]);
    expect(rows(scoped.host)).toBe(rows(whole.host));
    expect(scoped.host.querySelectorAll('.tagged').length).toBeGreaterThan(10);
    // The boolean column always goes through the model
    expect([...seen].sort()).toEqual(['c', 'd']);
  });

  it('gives up the quick path for every column when a feature touches rows', () => {
    const seen = new Set<string>();
    const rowFeature: RenderFeature<Rec> = {
      id: 'rowy',
      part: 'rowy',
      cssParts: [],
      needed: () => true,
      deps: Dirty.DATA,
      install: () => ({ columns: () => false, rowModel: () => '', cellModel: (_m, p) => (seen.add(p.column.key), '') }),
    };
    mount(fakeEngine(ROWS, COLS), [rowFeature]);
    expect(seen.size).toBeGreaterThan(3);
  });
});

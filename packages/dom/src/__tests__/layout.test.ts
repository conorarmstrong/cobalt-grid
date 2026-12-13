import { describe, expect, it } from 'vitest';
import { GridEngine, type ColumnDef } from '@cobalt-grid/core';
import { MAX_CANVAS_HEIGHT, SCALE_REBASE_STEP, maxCanvasHeight } from '@cobalt-grid/core/internal';
import { computeColumnLayout, computeRowScale } from '../layout.js';
import { computeZoneLayout } from '../layout-zones.js';

type Rec = Record<string, unknown>;
const col = (key: string, extra: Partial<ColumnDef<Rec>> = {}): ColumnDef<Rec> => ({ key, title: key, ...extra });
const stateOf = (columns: ColumnDef<Rec>[]) => new GridEngine<Rec>({ columns, rows: [] }).getState();

describe('computeZoneLayout', () => {
  const columns = [
    col('a', { width: 100, pinned: 'left' }),
    col('b', { width: 120 }),
    col('c', { width: 80 }),
    col('d', { width: 60, pinned: 'right' }),
    col('e', { width: 40, pinned: 'right' }),
  ];

  it('lists each zone with its offset inside that zone', () => {
    const l = computeZoneLayout(stateOf(columns), 150);
    expect(l.cols.map((c) => [c.col.key, c.ci, c.width, c.pin, c.offset])).toEqual([
      ['a', 0, 100, 'left', 0],
      ['b', 1, 120, null, 0],
      ['c', 2, 80, null, 120],
      ['d', 3, 60, 'right', 0],
      ['e', 4, 40, 'right', 60],
    ]);
    expect(l.left.map((c) => c.col.key)).toEqual(['a']);
    expect(l.center.map((c) => c.col.key)).toEqual(['b', 'c']);
    expect(l.right.map((c) => c.col.key)).toEqual(['d', 'e']);
    expect([l.leftWidth, l.centerWidth, l.rightWidth, l.totalWidth]).toEqual([100, 200, 100, 400]);
  });

  it('uses the default width when a column has none, and dragged widths over a column width', () => {
    const engine = new GridEngine<Rec>({ columns: [col('a'), col('b', { width: 90 })], rows: [] });
    engine.setColumnWidth('b', 130);
    const l = computeZoneLayout(engine.getState(), 150);
    expect(l.cols.map((c) => c.width)).toEqual([150, 130]);
  });

  it('agrees with computeColumnLayout on widths, pins and zone offsets', () => {
    const state = stateOf(columns);
    const zones = computeZoneLayout(state, 150);
    const flat = computeColumnLayout(state, 150, false, false);
    expect(zones.cols.map((c) => c.width)).toEqual(flat.widths);
    expect(zones.cols.map((c) => c.pin)).toEqual(flat.pins);
    expect([zones.leftWidth, zones.centerWidth, zones.rightWidth]).toEqual([flat.leftWidth, flat.centerWidth, flat.rightWidth]);
    expect(zones.totalWidth).toBe(flat.totalWidth);
    for (const c of zones.left) expect(c.offset).toBe(flat.stickyLeft[c.ci]);
    for (const c of zones.center) expect(c.offset).toBe(flat.centerOffsets[c.ci]);
  });

  it('follows an explicit pin set on the grid over the column pin', () => {
    const engine = new GridEngine<Rec>({ columns, rows: [] });
    engine.setColumnPinned('b', 'left');
    const l = computeZoneLayout(engine.getState(), 150);
    expect(l.cols.find((c) => c.col.key === 'b')!.pin).toBe('left');
    expect(computeColumnLayout(engine.getState(), 150, false, false).pins[1]).toBe('left');
  });
});

/** The scale maths as the React grid wrote it inline before it moved here. */
function reference(total: number, body: number, top: number, zoom: number) {
  const maxCanvas = maxCanvasHeight(zoom);
  const scaled = total > maxCanvas;
  const canvasHeight = scaled ? maxCanvas : total;
  const maxScrollTop = Math.max(1, canvasHeight - body);
  const ratio = scaled ? (total - body) / maxScrollTop : 1;
  const virtualTop = scaled ? Math.min(top, maxScrollTop) * ratio : top;
  const rebase = scaled ? Math.floor(virtualTop / SCALE_REBASE_STEP) * SCALE_REBASE_STEP : 0;
  const shift = scaled ? rebase - virtualTop + Math.min(top, maxScrollTop) : 0;
  return { scaled, canvasHeight, virtualTop, rebase, shift, ratio };
}

describe('computeRowScale', () => {
  it('does not scale a grid that fits in a browser canvas', () => {
    expect(computeRowScale(36_000, 400, 1200)).toEqual({ scaled: false, canvasHeight: 36_000, virtualTop: 1200, rebase: 0, shift: 0, ratio: 1 });
  });

  it('scales a taller grid and rebases the drawn rows', () => {
    const total = MAX_CANVAS_HEIGHT * 4;
    const s = computeRowScale(total, 500, 1_000_000);
    expect(s.scaled).toBe(true);
    expect(s.canvasHeight).toBe(maxCanvasHeight(1));
    expect(s.ratio).toBeGreaterThan(1);
    expect(s.rebase % SCALE_REBASE_STEP).toBe(0);
  });

  it('matches the formula both callers used before, in and out of scale, at every zoom', () => {
    for (const zoom of [0.5, 1, 2]) {
      for (const total of [10_000, MAX_CANVAS_HEIGHT, MAX_CANVAS_HEIGHT * 3, MAX_CANVAS_HEIGHT * 50]) {
        for (const top of [0, 1, 4321, 9_999_999, MAX_CANVAS_HEIGHT * 10]) {
          expect(computeRowScale(total, 480, top, zoom)).toEqual(reference(total, 480, top, zoom));
        }
      }
    }
  });
});

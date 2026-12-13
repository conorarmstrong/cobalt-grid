import { describe, expect, it } from 'vitest';
import type { ColumnDef } from '@cobalt-grid/core';
import { fakeEngine, fakeView, recordingSlots, testEnv } from '../testing/index.js';

type Rec = Record<string, unknown>;
const COLS: ColumnDef<Rec>[] = ['a', 'b', 'c', 'd', 'e'].map((key) => ({ key, title: key, width: 100 }));
const ROWS: Rec[] = Array.from({ length: 50 }, (_, i) => ({ id: i + 1, a: i, b: i, c: i, d: i, e: i }));
const setup = (over = {}) => {
  const engine = fakeEngine(ROWS, COLS);
  return { engine, view: fakeView(engine, { rowHeight: 36, widths: [100, 100, 100, 100, 100], pinnedLeft: 1, width: 300, height: 200, ...over }) };
};

describe('fakeView hit testing', () => {
  it('finds the cell under a point, from the layout', () => {
    const { view } = setup();
    expect(view.pointToCell(150, 40)).toMatchObject({ ri: 1, ci: 1, rowId: 2, colKey: 'b', part: 'cell', zone: 'body' });
    expect(view.pointToCell(10, 0)).toMatchObject({ ri: 0, ci: 0 });
  });

  it('keeps pinned columns at the start edge while the centre scrolls', () => {
    const { view } = setup();
    view.scrollBy(150, 72);
    expect(view.pointToCell(50, 10)).toMatchObject({ ri: 2, ci: 0 });
    // The centre columns pass under the pinned one: at 150 the screen shows column 3, which starts at 100
    expect(view.pointToCell(150, 10)).toMatchObject({ ri: 2, ci: 3 });
    expect(view.cellRect(2, 0)).toMatchObject({ x: 0, y: 0 });
    expect(view.cellRect(2, 2)).toMatchObject({ x: 50, width: 100 });
  });

  it('returns null outside the body, and the nearest edge cell when it is asked to clamp', () => {
    const { view } = setup();
    expect(view.pointToCell(400, 10)).toBeNull();
    expect(view.pointToCell(-5, 10)).toBeNull();
    // The last cell the body shows: past the edge a drag scrolls, and the view clamps to what is drawn
    expect(view.pointToCell(400, 900, { clamp: true })).toMatchObject({ ci: 2, ri: 5 });
    expect(view.pointToCell(-50, -50, { clamp: true })).toMatchObject({ ci: 0, ri: 0 });
  });

  it('mirrors the x axis in right-to-left and scales by zoom', () => {
    const rtl = setup({ dir: 'rtl', pinnedLeft: 0 }).view;
    expect(rtl.pointToCell(290, 10)).toMatchObject({ ci: 0 });
    expect(rtl.pointToCell(10, 10)).toMatchObject({ ci: 2 });
    const zoomed = setup({ zoom: 0.5, pinnedLeft: 0, width: 300, height: 200 }).view;
    expect(zoomed.pointToCell(120, 20)).toMatchObject({ ci: 2 });
    expect(zoomed.cellRect(1, 1)).toMatchObject({ x: 50, width: 50, height: 18 });
  });

  it('reads cellAt from data attributes with the real walk', () => {
    const { view } = setup();
    const row = document.createElement('div');
    row.setAttribute('data-ri', '3');
    const cell = document.createElement('div');
    cell.setAttribute('data-ci', '2');
    const btn = document.createElement('button');
    btn.setAttribute('data-cg-part', 'expand');
    cell.append(btn);
    row.append(cell);
    document.body.append(row);
    expect(view.cellAt(cell)).toMatchObject({ ri: 3, ci: 2, rowId: 4, colKey: 'c', part: 'cell' });
    expect(view.cellAt(btn)?.part).toBe('expand');
    expect(view.cellAt(document.body)).toBeNull();
    const nested = document.createElement('div');
    nested.setAttribute('data-cg-nested', '');
    nested.append(row.cloneNode(true));
    document.body.append(nested);
    row.remove();
    nested.remove();
  });

  it('records what gestures and features ask of it', () => {
    const { view } = setup();
    view.scrollToCell(30, 4, 'start');
    expect(view.scroll.top).toBe(30 * 36);
    const release = view.keepAlive(3, 'editing');
    release();
    view.invalidate(2);
    expect(view.calls).toEqual(['scrollToCell(30,4,start)', 'keepAlive(3,editing)', 'release(3,editing)', 'invalidate(2)']);
  });
});

describe('the other test seams', () => {
  it('testEnv runs frames and resizes by hand', () => {
    const env = testEnv();
    const seen: string[] = [];
    env.raf(() => seen.push('frame'));
    env.observeSize(document.createElement('div'), (w, h) => seen.push(`${w}x${h}`));
    expect(seen).toEqual([]);
    env.resize(100, 50);
    env.tick();
    env.tick();
    expect(seen).toEqual(['100x50', 'frame']);
    env.advance(16);
    expect(env.now()).toBe(16);
  });

  it('recordingSlots logs what it is told', () => {
    const slots = recordingSlots<Rec>({ cell: (c) => c.key === 'a' });
    expect(slots.wantsCell('cell', COLS[0])).toBe(true);
    expect(slots.wantsCell('cell', COLS[1])).toBe(false);
    expect(slots.wantsEditor(COLS[0])).toBe(false);
    slots.flush();
    expect(slots.log).toEqual([['flush', '']]);
  });
});

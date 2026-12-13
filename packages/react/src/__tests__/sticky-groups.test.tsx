import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { GridRow } from '@cobalt-grid/core';
import { CobaltGrid, type CobaltGridProps } from '../components/CobaltGrid.js';
import { stickyGroups } from '../components/grid/rowExtras.js';

type Rec = { id: number; region: string; city: string; amount: number };

beforeAll(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

const live: Root[] = [];
afterEach(() => {
  for (const r of live.splice(0)) act(() => r.unmount());
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

// Two regions, each with two cities of 10 rows, totals at the foot of every group
const row = (id: string, depth: number, extra: Partial<GridRow<Rec>> = {}) => ({ id, data: {} as Rec, depth, ...extra }) as GridRow<Rec>;
function layout(): GridRow<Rec>[] {
  const out: GridRow<Rec>[] = [];
  for (const region of ['A', 'B']) {
    out.push(row(`group::${region}`, 0, { kind: 'group' }));
    for (const city of ['x', 'y']) {
      out.push(row(`group::${region}${city}`, 1, { kind: 'group' }));
      for (let i = 0; i < 10; i++) out.push(row(`${region}${city}${i}`, 2, { kind: 'data' }));
      out.push(row(`total::${region}${city}`, 2, { kind: 'group', total: 'group' }));
    }
    out.push(row(`total::${region}`, 1, { kind: 'group', total: 'group' }));
  }
  return out;
}
const SIZE = 20;
const virtualizer = { getRowHeight: () => SIZE, getRowOffset: (i: number) => i * SIZE, getRowIndexAtOffset: (o: number) => Math.floor(o / SIZE) } as never;
const call = (top: number, over: Partial<Parameters<typeof stickyGroups>[0]> = {}) =>
  stickyGroups({ rows: layout(), virtualizer, top, bodyHeight: 200, frozenHeight: 0, groups: true, totals: true, ...over });
const ids = (list: Array<{ index: number }>) => list.map((e) => layout()[e.index].id);

describe('stickyGroups', () => {
  it('holds the groups of the first row, outermost first, and stacks their offsets', () => {
    // Row 5 is a data row in A / x
    const r = call(5 * SIZE);
    expect(ids(r.top)).toEqual(['group::A', 'group::Ax']);
    expect(r.top.map((e) => e.offset)).toEqual([0, SIZE]);
    expect(r.topHeight).toBe(2 * SIZE);
  });

  it('finds each level under the levels above it, so a group row that is next in view is not held', () => {
    expect(ids(call(11 * SIZE).top)).toEqual(['group::A', 'group::Ax']);
    // Row 13 is the group row of A / y. It is the row under the one sticky row, so only A is held
    expect(ids(call(12 * SIZE).top)).toEqual(['group::A']);
    expect(ids(call(34 * SIZE).top)).toEqual(['group::B', 'group::Bx']);
  });

  it('holds nothing at the top of the grid, and nothing without groups', () => {
    expect(call(0).top).toEqual([]);
    expect(call(5 * SIZE, { groups: false }).top).toEqual([]);
    expect(call(5 * SIZE, { groups: false, totals: false })).toMatchObject({ topHeight: 0, bottomHeight: 0 });
  });

  it('holds the totals of the groups the last row is in, innermost first, until their own row is in view', () => {
    const r = call(0, { bodyHeight: 100 });
    expect(ids(r.bottom)).toEqual(['total::Ax', 'total::A']);
    expect(r.bottom.map((e) => e.offset)).toEqual([0, SIZE]);
    // The total of A / x is the last row in view, so it is not held
    expect(ids(call(150, { bodyHeight: 100 }).bottom)).toEqual(['total::Ax', 'total::A']);
    // The view has gone past it
    expect(ids(call(200, { bodyHeight: 100 }).bottom)).toEqual(['total::Ay', 'total::A']);
  });
});

function mount(props: Partial<CobaltGridProps<Rec>>) {
  const el = document.createElement('div');
  document.body.appendChild(el);
  const root = createRoot(el);
  live.push(root);
  const data: Rec[] = Array.from({ length: 120 }, (_, i) => ({ id: i, region: i < 60 ? 'North' : 'South', city: `c${Math.floor(i / 20)}`, amount: i }));
  act(() =>
    root.render(
      <CobaltGrid<Rec>
        rows={data}
        getRowId={(d) => d.id}
        rowHeight={30}
        columns={[{ key: 'region', title: 'Region' }, { key: 'city', title: 'City' }, { key: 'amount', title: 'Amount', dataType: 'number', aggFunc: 'sum' }]}
        grouping={{ columns: ['region', 'city'], expandedGroups: {}, defaultExpanded: true }}
        {...props}
      />
    )
  );
  return el;
}
const scrollTo = async (el: HTMLElement, top: number) => {
  const vp = el.querySelector('.cg-viewport') as HTMLElement;
  act(() => {
    vp.scrollTop = top;
    vp.dispatchEvent(new Event('scroll'));
  });
  await act(async () => void (await new Promise((r) => requestAnimationFrame(r))));
};

describe('sticky group rows in the grid', () => {
  it('draws copies of the groups above the view in their own block, hidden from assistive tech', async () => {
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(300);
    const el = mount({ stickyGroupRows: true });
    await scrollTo(el, 400);
    const block = el.querySelector('.cg-sticky-groups') as HTMLElement;
    expect(block).not.toBeNull();
    expect(block.getAttribute('aria-hidden')).toBe('true');
    const labels = Array.from(block.querySelectorAll('.cg-row-group')).map((r) => r.textContent);
    expect(labels).toHaveLength(2);
    expect(labels[0]).toContain('North');
    expect(labels[1]).toContain('c');
  });

  it('draws nothing when the prop is off', async () => {
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(300);
    const el = mount({});
    await scrollTo(el, 400);
    expect(el.querySelector('.cg-sticky-groups')).toBeNull();
    expect(el.querySelector('.cg-sticky-totals')).toBeNull();
  });

  it('draws the totals of the open groups at the foot with stickyGroupTotals', async () => {
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(300);
    const el = mount({ stickyGroupTotals: true, groupTotals: 'bottom' });
    await scrollTo(el, 300);
    const block = el.querySelector('.cg-sticky-totals') as HTMLElement;
    expect(block).not.toBeNull();
    expect(Array.from(block.querySelectorAll('.cg-row-total')).map((r) => r.textContent).join('|')).toContain('Total');
  });
});

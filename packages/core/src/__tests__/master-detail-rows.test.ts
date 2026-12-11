import { describe, expect, it } from 'vitest';
import { createEnterprisePipelineHook } from '../enterprise-engine.js';
import { GridEngine } from '../grid-engine.js';

type Rec = Record<string, unknown>;
const make = (md: Record<string, unknown> = {}) => {
  const e = new GridEngine<Rec>({
    columns: [{ key: 'n', title: 'N' }],
    rows: ['a', 'b', 'c'].map((id) => ({ id, n: id })),
    masterDetail: { enabled: true, ...md },
  });
  e.registerPipelineHook(createEnterprisePipelineHook<Rec>());
  return e;
};
const ids = (e: GridEngine<Rec>) => e.getState().visibleRows.map((r) => r.id).join(',');
const heightOf = (e: GridEngine<Rec>, id: string) => e.getState().visibleRows.find((r) => r.id === `detail::${id}`)?.height;

describe('detail rows', () => {
  it('open one at a time with singleOpen', () => {
    const e = make({ singleOpen: true });
    e.toggleMasterRowExpanded('a');
    e.toggleMasterRowExpanded('b');
    expect(ids(e)).toBe('a,b,detail::b,c');
    e.toggleMasterRowExpanded('b');
    expect(ids(e)).toBe('a,b,c');
  });

  it('open together without it, and setExpandedMasterRows replaces the set', () => {
    const e = make();
    e.toggleMasterRowExpanded('a');
    e.toggleMasterRowExpanded('b');
    expect(ids(e)).toBe('a,detail::a,b,detail::b,c');
    e.setExpandedMasterRows(['c']);
    expect(ids(e)).toBe('a,b,c,detail::c');
    const again = e.getState().visibleRows;
    e.setExpandedMasterRows(['c']);
    expect(e.getState().visibleRows).toBe(again);
    e.toggleMasterRowExpanded('c', true);
    expect(ids(e)).toBe('a,b,c,detail::c');
    e.toggleMasterRowExpanded('c', false);
    expect(ids(e)).toBe('a,b,c');
  });

  it('keeps one id from setExpandedMasterRows with singleOpen', () => {
    const e = make({ singleOpen: true });
    e.setExpandedMasterRows(['a', 'b']);
    expect(ids(e)).toBe('a,detail::a,b,c');
  });

  it('take a measured height over getDetailHeight and detailHeight', () => {
    const e = make({ detailHeight: 100, getDetailHeight: (r: { id: unknown }) => (r.id === 'b' ? 150 : undefined) });
    e.setExpandedMasterRows(['a', 'b']);
    expect(heightOf(e, 'a')).toBe(100);
    expect(heightOf(e, 'b')).toBe(150);
    e.setDetailHeight('b', 311.2);
    expect(heightOf(e, 'b')).toBe(312);
    expect(e.getVirtualizer().getRowHeight(3)).toBe(312);
    e.setDetailHeight('b', null);
    expect(heightOf(e, 'b')).toBe(150);
  });
});

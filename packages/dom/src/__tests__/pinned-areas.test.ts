import { describe, expect, it } from 'vitest';
import { GridEngine } from '@cobalt-grid/core';
import { computeColumnLayout } from '../layout.js';
import { nextPinnedArea, pinnedAreaCss, pinnedCap, pinnedOverflow, revealPinned } from '../pinned-areas.js';

type Rec = Record<string, unknown>;
const columns = [
  { key: 'a', title: 'A', width: 100, pinned: 'left' as const },
  { key: 'b', title: 'B', width: 100, pinned: 'left' as const },
  { key: 'c', title: 'C', width: 100 },
  { key: 'd', title: 'D', width: 100, pinned: 'right' as const },
  { key: 'e', title: 'E', width: 100, pinned: 'right' as const },
];
const make = () => new GridEngine<Rec>({ columns, rows: [{ id: 1, a: 1, b: 2, c: 3, d: 4, e: 5 }] });

describe('pinned areas', () => {
  it('measures how far an area reaches past its cap', () => {
    const state = make().getState();
    expect(pinnedOverflow(computeColumnLayout(state, 150, false, false))).toEqual({ left: 0, right: 0 });
    const capped = computeColumnLayout(state, 150, false, false, 0, false, undefined, undefined, { left: 120, right: 150 });
    expect(capped.leftWidth).toBe(120);
    expect(pinnedOverflow(capped)).toEqual({ left: 80, right: 50 });
  });

  it('writes rules only for an area that overflows, and mirrors them right to left', () => {
    const state = make().getState();
    const plain = computeColumnLayout(state, 150, false, false);
    expect(pinnedAreaCss('s', plain, false)).toBe('');
    const capped = computeColumnLayout(state, 150, false, false, 0, false, undefined, undefined, { left: 120 });
    const css = pinnedAreaCss('s', capped, false);
    expect(css).toContain('[data-cg-pin="s"] .cg-pinned-left[data-ci="1"]');
    expect(css).toContain('--cg-pin-l');
    expect(css).not.toContain('--cg-pin-r');
    expect(css).toContain('.cg-center{margin-inline-start:-80px');
    expect(pinnedAreaCss('s', capped, true)).toContain('translateX(calc(var(--cg-pin-l,0)*1px))');
  });

  it('holds an area to the width the user set, then collapse, then the prop', () => {
    const engine = make();
    expect(pinnedCap(engine, 'left', 150)).toBe(150);
    expect(pinnedCap(engine, 'left', { right: 90 })).toBeUndefined();
    expect(pinnedCap(engine, 'right', { right: 90 })).toBe(90);
    expect(nextPinnedArea(engine, 'left', { width: 60 })).toEqual({ width: 60, collapsed: false });
    expect(pinnedCap(engine, 'left', 150)).toBe(60);
    nextPinnedArea(engine, 'left', { collapsed: true });
    expect(pinnedCap(engine, 'left', 150)).toBe(0);
    expect(engine.getPinnedAreas().left).toEqual({ width: 60, collapsed: true });
    expect(engine.serializeState().pinnedAreas?.left?.collapsed).toBe(true);
  });

  it('says where to scroll an area to show a column, or null', () => {
    const layout = computeColumnLayout(make().getState(), 150, false, false, 0, false, undefined, undefined, { left: 120, right: 120 });
    expect(revealPinned(layout, 0, { l: 0, r: 0 })).toBeNull();
    expect(revealPinned(layout, 1, { l: 0, r: 0 })).toEqual({ side: 'l', to: 80 });
    expect(revealPinned(layout, 0, { l: 80, r: 0 })).toEqual({ side: 'l', to: 0 });
    expect(revealPinned(layout, 2, { l: 0, r: 0 })).toBeNull();
    expect(revealPinned(layout, 3, { l: 0, r: 0 })?.side).toBe('r');
  });
});

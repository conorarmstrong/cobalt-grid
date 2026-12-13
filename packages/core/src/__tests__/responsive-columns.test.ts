import { describe, expect, it } from 'vitest';
import { GridEngine, responsiveColumns, type ColumnDef } from '../index.js';

const cols: ColumnDef[] = [
  { key: 'a', title: 'A' },
  { key: 'b', title: 'B', responsive: { minWidth: 600 } },
  { key: 'c', title: 'C', responsive: { priority: 1, hide: true } },
  { key: 'd', title: 'D', responsive: { priority: 2 } },
  { key: 'e', title: 'E', responsive: { priority: 2 } },
];
const w = () => 100;

describe('responsiveColumns', () => {
  it('leaves a column out below its minWidth, and keeps it at or above', () => {
    expect([...responsiveColumns(cols, 599, 10000, w).left]).toEqual(['b']);
    expect(responsiveColumns(cols, 600, 10000, w).left.size).toBe(0);
  });
  it('drops by priority, highest first and the later column first on a tie, until the rest fit', () => {
    expect([...responsiveColumns(cols, 1000, 450, w).left]).toEqual(['e']);
    expect([...responsiveColumns(cols, 1000, 350, w).left]).toEqual(['e', 'd']);
    expect([...responsiveColumns(cols, 1000, 250, w).left]).toEqual(['e', 'd', 'c']);
    expect(responsiveColumns(cols, 1000, 50, w).left.has('a')).toBe(false);
  });
  it('counts a column left out by minWidth as freed room', () => {
    expect([...responsiveColumns(cols, 500, 400, w).left]).toEqual(['b']);
  });
  it('collapses what is not marked hide, and skips columns the user hid', () => {
    const r = responsiveColumns(cols, 500, 250, w);
    expect(r.collapsed).toEqual(['b', 'd', 'e']);
    expect(responsiveColumns(cols, 500, 10000, w, new Set(['b'])).left.size).toBe(0);
  });
});

describe('setResponsiveHidden', () => {
  it('leaves columns out of visibleColumns without touching hiddenColumns or saved state', () => {
    const e = new GridEngine({ rows: [{ id: 1 }], columns: cols, getRowId: (r) => r.id as number });
    e.setResponsiveHidden(['b', 'c']);
    expect(e.getState().visibleColumns.map((c) => c.key)).toEqual(['a', 'd', 'e']);
    expect(e.getState().hiddenColumns.size).toBe(0);
    expect(e.serializeState().hiddenColumns).toEqual([]);
    const same = e.getResponsiveHidden();
    e.setResponsiveHidden(['c', 'b']);
    expect(e.getResponsiveHidden()).toBe(same);
    e.setResponsiveHidden([]);
    expect(e.getState().visibleColumns).toHaveLength(5);
  });
});

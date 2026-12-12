import { describe, expect, it, vi } from 'vitest';
import { GridEngine, type ColumnDef } from '../index.js';

interface Item {
  id: string;
  name: string;
  group: string;
  score: number;
}

const COLUMNS: ColumnDef<Item>[] = [
  { key: 'name', title: 'Name' },
  { key: 'group', title: 'Group' },
  { key: 'score', title: 'Score', dataType: 'number' },
];

const ROWS: Item[] = [
  { id: 'r1', name: 'Alpha', group: 'A', score: 30 },
  { id: 'r2', name: 'Beta', group: 'A', score: 10 },
  { id: 'r3', name: 'Gamma', group: 'B', score: 50 },
  { id: 'r4', name: 'Delta', group: 'B', score: 20 },
  { id: 'r5', name: 'Epsilon', group: 'A', score: 40 },
];

const make = (options: Partial<ConstructorParameters<typeof GridEngine<Item>>[0]> = {}) =>
  new GridEngine<Item>({
    rows: ROWS,
    columns: COLUMNS,
    getRowId: (r) => r.id,
    ...options,
  });

const visibleIds = (e: GridEngine<Item>) => e.getState().visibleRows.map((r) => r.id);

describe('hiddenRowIds (7.219)', () => {
  it('initializes from GridOptions.hiddenRowIds without touching filters', () => {
    const e = make({ hiddenRowIds: ['r2', 'r4'] });
    const s = e.getState();

    expect(visibleIds(e)).toEqual(['r1', 'r3', 'r5']);
    expect(s.totalRowCount).toBe(5);
    expect(s.filteredRowCount).toBe(3);
    expect(s.filters).toEqual([]);
    expect(s.compoundFilter).toBeNull();
    expect(s.quickSearch).toBe('');
    expect(e.isRowHidden('r2')).toBe(true);
    expect(e.isRowHidden('r1')).toBe(false);
    expect(Array.from(e.getHiddenRowIds())).toEqual(['r2', 'r4']);
  });

  it('supports Set and Iterable inputs and returns a defensive copy from getHiddenRowIds', () => {
    const e = make({ hiddenRowIds: new Set(['r1', 'r5']) });
    expect(visibleIds(e)).toEqual(['r2', 'r3', 'r4']);

    const copy = e.getHiddenRowIds();
    copy.add('r2');
    expect(e.isRowHidden('r2')).toBe(false);
    expect(visibleIds(e)).toEqual(['r2', 'r3', 'r4']);
  });

  it('supports hideRows, showRows(ids), showRows() (all), and setHiddenRowIds', () => {
    const e = make();
    expect(visibleIds(e)).toEqual(['r1', 'r2', 'r3', 'r4', 'r5']);

    e.hideRows(['r2', 'r3']);
    expect(visibleIds(e)).toEqual(['r1', 'r4', 'r5']);

    e.hideRows(['r5']);
    expect(visibleIds(e)).toEqual(['r1', 'r4']);

    e.showRows(['r3']);
    expect(visibleIds(e)).toEqual(['r1', 'r3', 'r4']);

    e.setHiddenRowIds(['r1']);
    expect(visibleIds(e)).toEqual(['r2', 'r3', 'r4', 'r5']);

    e.showRows();
    expect(visibleIds(e)).toEqual(['r1', 'r2', 'r3', 'r4', 'r5']);
    expect(e.getState().hiddenRowIds.size).toBe(0);
  });

  it('does not emit or bump version on no-op hidden row calls', () => {
    const e = make({ hiddenRowIds: ['r2'] });
    const listener = vi.fn();
    e.subscribe(listener);
    const v0 = e.getState().version;

    e.setHiddenRowIds(['r2']);
    e.hideRows(['r2']);
    e.showRows(['r1']);

    expect(listener).not.toHaveBeenCalled();
    expect(e.getState().version).toBe(v0);
  });

  it('composes cleanly with filters, clearFilters, sorting, and pagination', () => {
    const e = make({
      hiddenRowIds: ['r2'],
      sortModel: [{ colKey: 'score', direction: 'asc' }],
      pagination: { enabled: true, pageSize: 2, pageIndex: 0 },
    });

    // Non-hidden sorted by score asc: r4 (20), r1 (30), r5 (40), r3 (50)
    expect(e.getState().filteredRowCount).toBe(4);
    expect(e.getState().pageCount).toBe(2);
    expect(visibleIds(e)).toEqual(['r4', 'r1']);

    // Add a filter for group A -> remaining non-hidden: r1 (30), r5 (40)
    e.setColumnFilter({ colKey: 'group', operator: 'equals', value: 'A' });
    expect(e.getState().filters).toHaveLength(1);
    expect(e.getState().filteredRowCount).toBe(2);
    expect(e.getState().pageCount).toBe(1);
    expect(visibleIds(e)).toEqual(['r1', 'r5']);

    // Clearing filters keeps hiddenRowIds intact
    e.clearFilters();
    expect(e.getState().filters).toEqual([]);
    expect(e.isRowHidden('r2')).toBe(true);
    expect(e.getState().filteredRowCount).toBe(4);
    expect(visibleIds(e)).toEqual(['r4', 'r1']);

    // Navigate to page 1, then hide enough rows to clamp pageIndex back to 0
    e.setPageIndex(1);
    expect(visibleIds(e)).toEqual(['r5', 'r3']);
    e.hideRows(['r3', 'r5']);
    expect(e.getState().pageCount).toBe(1);
    expect(e.getState().pagination.pageIndex).toBe(0);
    expect(visibleIds(e)).toEqual(['r4', 'r1']);
  });

  it('excludes hidden rows from selectAllRows across filtered, page, and all scopes', () => {
    for (const selectAllScope of ['filtered', 'page', 'all'] as const) {
      const e = make({
        hiddenRowIds: ['r2', 'r4'],
        selectAllScope,
        pagination: { enabled: true, pageSize: 2, pageIndex: 0 },
      });
      e.selectAllRows(true);
      const selected = e.getState().selectedRowIds;
      expect(selected.has('r2')).toBe(false);
      expect(selected.has('r4')).toBe(false);
      if (selectAllScope === 'page') {
        expect(Array.from(selected)).toEqual(['r1', 'r3']);
      } else {
        expect(Array.from(selected)).toEqual(['r1', 'r3', 'r5']);
      }
    }
  });

  it('excludes hidden rows from getFilterFacets', () => {
    const e = make({ hiddenRowIds: ['r2', 'r5'] });
    const facets = e.getFilterFacets('group');
    expect(facets.counts.get('A')).toBe(1); // only r1
    expect(facets.counts.get('B')).toBe(2); // r3, r4

    e.showRows(['r2']);
    expect(e.getFilterFacets('group').counts.get('A')).toBe(2);
  });

  it('applies immediately when deferReordering is active', () => {
    const e = make({
      deferReordering: true,
      sortModel: [{ colKey: 'score', direction: 'asc' }],
    });
    e.updateCell('r3', 'score', 1); // starts order hold
    expect(e.getState().reorderHeld).toBe(true);

    e.hideRows(['r3']);
    expect(e.getState().visibleRows.some((r) => r.id === 'r3')).toBe(false);
  });

  it('round-trips hiddenRowIds through serializeState and restoreState', () => {
    const e = make({ hiddenRowIds: ['r2', 'r4'] });
    const snap = e.serializeState();
    expect(snap.hiddenRowIds).toEqual(['r2', 'r4']);

    const target = make();
    expect(target.restoreState(JSON.parse(JSON.stringify(snap)))).toEqual({ dropped: [] });
    expect(Array.from(target.getHiddenRowIds())).toEqual(['r2', 'r4']);
    expect(visibleIds(target)).toEqual(['r1', 'r3', 'r5']);

    // Restoring a full snapshot without hiddenRowIds clears hidden rows
    const cleanSnap = make().serializeState();
    expect(cleanSnap.hiddenRowIds).toBeUndefined();
    expect(target.restoreState(cleanSnap)).toEqual({ dropped: [] });
    expect(target.getHiddenRowIds().size).toBe(0);
    expect(visibleIds(target)).toEqual(['r1', 'r2', 'r3', 'r4', 'r5']);
  });
});

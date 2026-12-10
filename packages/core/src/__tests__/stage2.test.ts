import { describe, it, expect, vi } from 'vitest';
import {
  AxisVirtualizer,
  GridVirtualizer,
  GridEngine,
  createGridRowsFromRecords,
  formatCellValue,
  type ColumnDef,
} from '../index';

interface Employee {
  id: string;
  name: string;
  dept: string;
  salary: number;
  active: boolean;
  meta?: { city: string };
}

const sampleColumns: ColumnDef<Employee>[] = [
  { key: 'id', title: 'ID', width: 80, pinned: 'left' },
  { key: 'name', title: 'Name', width: 180, sortable: true, filterable: true },
  { key: 'dept', title: 'Department', width: 150, sortable: true, filterable: true },
  { key: 'salary', title: 'Salary', dataType: 'currency', width: 140, sortable: true },
  { key: 'active', title: 'Active', dataType: 'boolean', width: 90 },
  { key: 'city', title: 'City', field: 'meta.city' as keyof Employee & string, width: 120, pinned: 'right' },
];

const sampleEmployees: Employee[] = [
  { id: '1', name: 'Alice Vance', dept: 'Engineering', salary: 165000, active: true, meta: { city: 'Dublin' } },
  { id: '2', name: 'Bob Chen', dept: 'Design', salary: 132000, active: true, meta: { city: 'London' } },
  { id: '3', name: 'Clara Novak', dept: 'Engineering', salary: 185000, active: false, meta: { city: 'Berlin' } },
  { id: '4', name: 'David Park', dept: 'Sales', salary: 115000, active: true, meta: { city: 'New York' } },
  { id: '5', name: 'Eva Morales', dept: 'Engineering', salary: 150000, active: true, meta: { city: 'Madrid' } },
];

describe('Stage 2 — Virtualizer', () => {
  it('handles 1,000,000 uniform rows in O(1) time', () => {
    const virt = new AxisVirtualizer({ count: 1_000_000, defaultSize: 36, overscan: 5 });
    expect(virt.getTotalSize()).toBe(36_000_000);
    const range = virt.getRange(18_000_000, 720);
    expect(range.startIndex).toBe(499_995);
    expect(range.endIndex).toBe(500_025);
    expect(range.items.length).toBe(31);
  });

  it('handles variable row heights accurately via binary search', () => {
    const heights = [20, 40, 60, 80, 100];
    const virt = new AxisVirtualizer({
      count: heights.length,
      defaultSize: 36,
      getItemSize: (i) => heights[i],
      overscan: 0,
    });
    expect(virt.getTotalSize()).toBe(300);
    expect(virt.findIndexAtOffset(0)).toBe(0);
    expect(virt.findIndexAtOffset(25)).toBe(1);
    expect(virt.findIndexAtOffset(65)).toBe(2);
    expect(virt.findIndexAtOffset(125)).toBe(3);
    expect(virt.findIndexAtOffset(250)).toBe(4);
  });

  it('partitions pinned left, center scrollable, and pinned right columns', () => {
    const gVirt = new GridVirtualizer({
      rowCount: 100,
      defaultRowHeight: 36,
      columns: sampleColumns,
      columnWidths: {},
      pinnedColumns: { id: 'left', city: 'right' },
      defaultColumnWidth: 150,
    });

    const metrics = gVirt.computeViewport(0, 0, 360, 500);
    expect(metrics.leftPinnedCols).toHaveLength(1);
    expect(metrics.leftPinnedWidth).toBe(80);
    expect(metrics.rightPinnedCols).toHaveLength(1);
    expect(metrics.rightPinnedWidth).toBe(120);
    expect(metrics.centerTotalWidth).toBe(180 + 150 + 140 + 90);
  });
});

describe('Stage 2 — GridEngine Data Pipeline & State', () => {
  it('normalizes records and supports dot-path field access & currency formatting', () => {
    const rows = createGridRowsFromRecords(sampleEmployees);
    const engine = new GridEngine({ rows, columns: sampleColumns });
    const first = engine.getState().visibleRows[0];
    expect(engine.getCellValue(first, 'city')).toBe('Dublin');
    expect(formatCellValue(165000, first, sampleColumns[3])).toBe('$165,000.00');
  });

  it('supports multi-column sorting', () => {
    const engine = new GridEngine({ rows: sampleEmployees, columns: sampleColumns });
    engine.setSortModel([
      { colKey: 'dept', direction: 'asc' },
      { colKey: 'salary', direction: 'desc' },
    ]);
    const names = engine.getState().visibleRows.map((r) => r.data.name);
    expect(names).toEqual(['Bob Chen', 'Clara Novak', 'Alice Vance', 'Eva Morales', 'David Park']);
  });

  it('supports column filters, compound AND/OR filters, and global quickSearch', () => {
    const engine = new GridEngine({ rows: sampleEmployees, columns: sampleColumns });

    engine.setColumnFilter({ colKey: 'salary', operator: 'gte', value: 150000 });
    expect(engine.getState().filteredRowCount).toBe(3);

    engine.setQuickSearch('dublin');
    expect(engine.getState().filteredRowCount).toBe(1);
    expect(engine.getState().visibleRows[0].data.name).toBe('Alice Vance');

    engine.clearFilters();
    engine.setCompoundFilter({
      logic: 'OR',
      conditions: [
        { colKey: 'dept', operator: 'equals', value: 'Design' },
        { colKey: 'salary', operator: 'gt', value: 180000 },
      ],
    });
    expect(engine.getState().visibleRows.map((r) => r.data.name)).toEqual([
      'Bob Chen',
      'Clara Novak',
    ]);
  });

  it('supports pagination, column resizing/reordering/hiding, and state persistence', () => {
    const engine = new GridEngine({
      rows: sampleEmployees,
      columns: sampleColumns,
      pagination: { enabled: true, pageSize: 2 },
    });

    expect(engine.getState().pageCount).toBe(3);
    expect(engine.getState().visibleRows).toHaveLength(2);
    engine.setPageIndex(2);
    expect(engine.getState().visibleRows).toHaveLength(1);

    engine.setColumnWidth('name', 260);
    engine.setColumnHidden('active', true);
    engine.moveColumn('salary', 'name');

    const snapshot = engine.serializeState();
    const restored = new GridEngine({ rows: sampleEmployees, columns: sampleColumns });
    restored.restoreState(snapshot);

    expect(restored.getState().columnWidths.name).toBe(260);
    expect(restored.getState().hiddenColumns.has('active')).toBe(true);
    expect(restored.getState().columnOrder.indexOf('salary')).toBeLessThan(
      restored.getState().columnOrder.indexOf('name')
    );
    expect(restored.getState().pagination.pageIndex).toBe(2);
  });

  it('notifies subscribers on cell updates and row mutations', () => {
    const engine = new GridEngine({ rows: sampleEmployees, columns: sampleColumns });
    const listener = vi.fn();
    const unsub = engine.subscribe(listener);

    engine.updateCell('1', 'salary', 199000);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(engine.getState().rawRows[0].data.salary).toBe(199000);

    engine.removeRows(['2', '3']);
    expect(engine.getState().totalRowCount).toBe(3);

    engine.moveRow('5', '1');
    expect(engine.getState().rawRows[0].id).toBe('5');

    unsub();
    engine.addRow({ id: '6', name: 'Frank', dept: 'Ops', salary: 120000, active: true });
    expect(listener).toHaveBeenCalledTimes(3);
  });
});

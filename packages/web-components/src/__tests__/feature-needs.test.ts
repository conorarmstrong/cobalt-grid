import { describe, expect, it } from 'vitest';
import { createEnterprisePipelineHook, preload, type ColumnDef, type GridEngine } from '@cobalt-grid/core';
import { GridEngine as Engine } from '@cobalt-grid/core';
import { cellFeatures } from '../cell-features';
import { rowFeatures } from '@cobalt-grid/dom/row-features';
import { cellsNeeded, rowsNeeded } from '../feature-needs';

type Row = Record<string, unknown>;
const engine = (columns: ColumnDef<Row>[]): GridEngine<Row> => {
  const e = new Engine<Row>({ columns, rows: [{ id: 1, a: 1 }] });
  e.registerPipelineHook(createEnterprisePipelineHook());
  return e;
};
const base: ColumnDef<Row> = { key: 'a', title: 'A' };

// The grid asks these before it loads a part, so a feature that wants to draw must never be left out
describe('which features a grid loads', () => {
  const columns: Array<[string, ColumnDef<Row>]> = [
    ['plain', base],
    ['badge', { ...base, dataType: 'badge' }],
    ['tags', { ...base, dataType: 'tags' }],
    ['avatar', { ...base, dataType: 'avatar' }],
    ['select', { ...base, dataType: 'select' }],
    ['sparkline', { ...base, dataType: 'sparkline' }],
    ['link', { ...base, dataType: 'link' }],
    ['button', { ...base, dataType: 'button' }],
    ['actions', { ...base, dataType: 'actions' }],
    ['markdown', { ...base, dataType: 'markdown' }],
    ['cellClass', { ...base, cellClass: 'x' }],
    ['cellStyle', { ...base, cellStyle: () => ({}) }],
    ['tooltip', { ...base, tooltip: () => 't' }],
    ['flash', { ...base, flashOnChange: true }],
    ['colSpan', { ...base, colSpan: () => 2 }],
    ['rowSpan', { ...base, rowSpan: () => 2 }],
    ['wrap', { ...base, wrapText: true } as ColumnDef<Row>],
  ];

  it('loads the cell features for every column a cell feature wants to draw', () => {
    for (const [name, col] of columns) {
      const state = engine([col]).getState();
      const wanted = cellFeatures.some((f) => f.needed({} as never, state as never)) || state.visibleColumns.some((c) => c.colSpan || c.rowSpan);
      if (wanted) expect(cellsNeeded(state, false), name).toBe(true);
    }
    expect(cellsNeeded(engine([base]).getState(), false)).toBe(false);
    expect(cellsNeeded(engine([base]).getState(), true)).toBe(true);
  });

  it('loads the row features whenever a row feature wants to draw', async () => {
    await preload('enterprise');
    const setups: Array<[string, (e: GridEngine<Row>) => void]> = [
      ['plain', () => undefined],
      ['group', (e) => e.setGrouping({ columns: ['a'] })],
      ['totals', (e) => e.setTotals({ grandTotal: true })],
      ['tree', (e) => e.setTreeData({ enabled: true, getPath: (r: Row) => [String(r.id)] } as never)],
      ['detail', (e) => e.setMasterDetail({ enabled: true })],
    ];
    for (const [name, set] of setups) {
      const e = engine([base]);
      set(e);
      const state = e.getState();
      const wanted = rowFeatures<Row>().some((f) => f.needed({} as never, state as never));
      expect(rowsNeeded(state), name).toBe(wanted);
    }
  });
});

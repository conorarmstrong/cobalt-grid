import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { GridEngine } from '@cobalt-grid/core';
import { CobaltGrid, type CobaltGridApi, type CobaltGridProps } from '../components/CobaltGrid.js';
import type { CobaltGridColumn } from '../components/grid/GridRow.js';

type Rec = Record<string, unknown>;
type Props = CobaltGridProps<Rec>;

beforeAll(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

const live: Array<{ root: Root; container: HTMLDivElement }> = [];
afterEach(() => {
  for (const { root, container } of live.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
});

const COLUMNS: CobaltGridColumn<Rec>[] = [
  { key: 'team', title: 'Team', width: 100 },
  { key: 'qty', title: 'Qty', dataType: 'number', width: 100 },
];
const ROWS: Rec[] = [
  { id: 1, team: 'blue', qty: 1 },
  { id: 2, team: 'red', qty: 2 },
  { id: 3, team: 'red', qty: 3 },
  { id: 4, team: 'green', qty: 4 },
];

function mount(props: Partial<Props>) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  let api: CobaltGridApi<Rec> | null = null;
  let current = props;
  const render = () =>
    root.render(
      <CobaltGrid<Rec>
        rows={ROWS}
        columns={COLUMNS}
        getRowId={(d) => d.id as number}
        {...current}
        onGridReady={(a) => {
          api = a;
        }}
      />
    );
  act(render);
  live.push({ root, container });
  return {
    get engine(): GridEngine<Rec> {
      return (api as CobaltGridApi<Rec>).engine;
    },
    rerender: (next: Partial<Props>) => {
      current = { ...current, ...next };
      act(render);
    },
  };
}

const groupLabels = (e: GridEngine<Rec>) => e.getState().processedRows.filter((r) => r.kind === 'group').map((r) => String(r.groupValue));

describe('grouping prop fields after mount', () => {
  it('applies groupOrder, hideSingleRowGroups and groupFilter when they change', () => {
    const m = mount({ grouping: { columns: ['team'] } });
    expect(groupLabels(m.engine)).toEqual(['blue', 'red', 'green']);
    m.rerender({ grouping: { columns: ['team'], groupOrder: { team: ['red', 'green'] } } });
    expect(groupLabels(m.engine)).toEqual(['red', 'green', 'blue']);
    m.rerender({ grouping: { columns: ['team'], groupOrder: { team: ['red', 'green'] }, hideSingleRowGroups: true } });
    expect(groupLabels(m.engine)).toEqual(['red']);
    m.rerender({ grouping: { columns: ['team'], hideSingleRowGroups: false, groupOrder: undefined, groupFilter: [{ colKey: 'qty', operator: 'gt', value: 3, aggFunc: 'sum' }] } });
    expect(groupLabels(m.engine)).toEqual(['red', 'green']);
  });

  it('uses the latest groupComparator even when it is a new function each render', () => {
    const m = mount({ grouping: { columns: ['team'] } });
    m.rerender({ grouping: { columns: ['team'], groupComparator: (a, b) => b.label.localeCompare(a.label) } });
    expect(groupLabels(m.engine)).toEqual(['red', 'green', 'blue']);
    // Swapping the function does not sort again. The engine calls the new one at the next sort.
    const fn = vi.fn((a: { label: string }, b: { label: string }) => a.label.localeCompare(b.label));
    m.rerender({ grouping: { columns: ['team'], groupComparator: fn } });
    act(() => m.engine.setGrouping({ groupOrder: { team: [] } }));
    expect(fn).toHaveBeenCalled();
    expect(groupLabels(m.engine)).toEqual(['blue', 'green', 'red']);
  });

  it('applies allowUnbalancedGroups when it changes', () => {
    const rows: Rec[] = [...ROWS, { id: 5, team: null, qty: 5 }];
    const m = mount({ rows, grouping: { columns: ['team'] } });
    expect(groupLabels(m.engine)).toContain('(Blank)');
    m.rerender({ grouping: { columns: ['team'], allowUnbalancedGroups: true } });
    expect(m.engine.getState().grouping.allowUnbalancedGroups).toBe(true);
    expect(groupLabels(m.engine)).not.toContain('(Blank)');
  });

  it('is fully controlled with onGroupingChange: an engine change to a field goes back to the prop', () => {
    const onGroupingChange = vi.fn();
    const m = mount({ grouping: { columns: ['team'], hideSingleRowGroups: true }, onGroupingChange });
    expect(groupLabels(m.engine)).toEqual(['red']);
    act(() => m.engine.setGrouping({ hideSingleRowGroups: false }));
    expect(m.engine.getState().grouping.hideSingleRowGroups).toBe(true);
    expect(groupLabels(m.engine)).toEqual(['red']);
    // The callback shape is unchanged, and a field it cannot show is not reported
    expect(onGroupingChange).not.toHaveBeenCalled();
    act(() => m.engine.setGrouping({ columns: [] }));
    expect(onGroupingChange).toHaveBeenCalledWith({ columns: [], defaultExpanded: true });
    expect(m.engine.getState().grouping.columns).toEqual(['team']);
  });

  it('applies treeData accordion, foldersFirst and guideLines when they change', () => {
    const rows: Rec[] = [
      { id: 1, parentId: null, team: 'a', qty: 1 },
      { id: 2, parentId: 1, team: 'b', qty: 2 },
    ];
    const m = mount({ rows, treeData: { enabled: true, parentIdField: 'parentId' } });
    m.rerender({ treeData: { enabled: true, parentIdField: 'parentId', accordion: true, foldersFirst: true, guideLines: true } });
    const td = m.engine.getState().treeData;
    expect([td.accordion, td.foldersFirst, td.guideLines]).toEqual([true, true, true]);
  });
});

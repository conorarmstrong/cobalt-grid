import { describe, expect, it } from 'vitest';
import { GridEngine, type ColumnDef, type GridRow } from '../index';
import { columnAreas, filterSummary, listPanels, moveColumnStep, orderedColumns, searchColumns, SIDE_BAR_AGGS } from '../internal/side-bar';

type Row = { region: string; qty: number };
const columns: ColumnDef<Row>[] = [
  { key: 'region', title: 'Region' },
  { key: 'qty', title: 'Quantity', dataType: 'number' },
];
const rows: GridRow<Row>[] = [{ id: '1', data: { region: 'EMEA', qty: 3 }, kind: 'data' }];
const make = () => new GridEngine<Row>({ columns, rows });

describe('the side bar logic both hosts share', () => {
  it('orders columns by the column order and puts the rest last', () => {
    expect(orderedColumns(columns, ['qty']).map((c) => c.key)).toEqual(['qty', 'region']);
    expect(orderedColumns(columns, ['nope', 'region']).map((c) => c.key)).toEqual(['region', 'qty']);
  });

  it('searches titles without case or edge space', () => {
    expect(searchColumns(columns, '  QUAN ').map((c) => c.key)).toEqual(['qty']);
    expect(searchColumns(columns, '')).toBe(columns);
  });

  it('moves a column one place', () => {
    const engine = make();
    moveColumnStep(engine, ['region', 'qty'], 'qty', -1);
    expect(engine.getState().columnOrder.slice(0, 2)).toEqual(['qty', 'region']);
  });

  it('does nothing for a key that is not in the list', () => {
    const engine = make();
    const before = engine.getState().columnOrder.slice();
    moveColumnStep(engine, ['qty'], 'region', 1);
    moveColumnStep(engine, ['qty'], 'region', -1);
    expect(engine.getState().columnOrder).toEqual(before);
  });

  it('keeps a custom panel with the key chat from getting a second one', () => {
    const custom = { key: 'chat' };
    expect(listPanels(['columns', custom], [], () => true, { chat: true })).toEqual(['columns', custom]);
  });

  it('groups, and in pivot mode adds values with a default function and labels', () => {
    const engine = make();
    columnAreas(engine, engine.getState()).addGroup('region');
    expect(engine.getState().grouping.columns).toEqual(['region']);
    engine.setPivot({ enabled: true });
    const a = columnAreas(engine, engine.getState());
    expect(a.pivotOn).toBe(true);
    a.addValue('qty');
    columnAreas(engine, engine.getState()).addValue('region');
    expect(engine.getState().pivot.valueColumns).toEqual([
      { colKey: 'qty', aggFunc: 'sum' },
      { colKey: 'region', aggFunc: 'count' },
    ]);
    columnAreas(engine, engine.getState()).setAgg('qty', 'max');
    expect(engine.getState().pivot.valueColumns[0].aggFunc).toBe('max');
    columnAreas(engine, engine.getState()).addLabel('region');
    expect(engine.getState().pivot.pivotColumns).toEqual(['region']);
    columnAreas(engine, engine.getState()).removeLabel('region');
    expect(engine.getState().pivot.pivotColumns).toEqual([]);
    expect(SIDE_BAR_AGGS.map(([n]) => n)).toContain('distinctCount');
  });

  it('lists the panels asked for, leaving out names the host lacks', () => {
    const has = (n: string) => ['columns', 'filters', 'groups', 'chat'].includes(n);
    expect(listPanels(undefined, ['columns', 'filters'], has)).toEqual(['columns', 'filters']);
    expect(listPanels(['columns', 'nope'], [], has)).toEqual(['columns']);
    expect(listPanels(['columns'], [], has, { chat: true })).toEqual(['columns', 'chat']);
    expect(listPanels(['columns', 'chat'], [], has)).toEqual(['columns']);
    expect(listPanels(['columns'], [], has, { groupPanel: 'onlyWhenGrouping', grouped: false })).toEqual(['columns']);
    expect(listPanels(['columns'], [], has, { groupPanel: 'onlyWhenGrouping', grouped: true })).toEqual(['columns', 'groups']);
    expect(listPanels(['columns', 'groups'], [], has, { groupPanel: 'never' })).toEqual(['columns']);
  });

  it('says in one line what a column filter does', () => {
    expect(filterSummary([{ colKey: 'region', operator: 'in', value: ['a', 'b'] }], columns[0])).toBe('2');
    expect(filterSummary([{ colKey: 'region', operator: 'notIn', value: ['a'] }], columns[0])).toBe('≠ 1');
    expect(filterSummary([{ colKey: 'region', operator: 'contains', value: 'EM' }], columns[0])).toContain('EM');
  });
});

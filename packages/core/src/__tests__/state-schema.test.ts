import { describe, it, expect } from 'vitest';
import { GridEngine, generateStateSchema, type ColumnDef } from '../index';

interface Row { id: string; name: string; qty: number }
const columns: ColumnDef<Row>[] = [
  { key: 'name', title: 'Name', dataType: 'text' },
  { key: 'qty', title: 'Quantity', dataType: 'number', filterOperators: [{ key: 'isEven', label: 'Even', test: () => true }] },
];

describe('generateStateSchema', () => {
  const schema = generateStateSchema(columns);
  const props = schema.properties as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

  it('limits column keys to the grid columns, with titles', () => {
    const keys = props.sortModel.items.properties.colKey.oneOf;
    expect(keys.map((k: { const: string }) => k.const)).toEqual(['name', 'qty']);
    expect(keys[1].description).toBe('Quantity (number)');
  });

  it('lists built-in and custom filter operators', () => {
    const ops = props.filters.items.properties.operator.enum;
    expect(ops).toContain('between');
    expect(ops).toContain('isEven');
  });

  it('is plain JSON', () => {
    expect(JSON.parse(JSON.stringify(schema))).toEqual(schema);
  });

  it('describes a state that restoreState accepts without dropping anything', () => {
    const engine = new GridEngine<Row>({ columns, rows: [{ id: '1', name: 'a', qty: 1 }] } as never);
    const report = engine.restoreState({
      sortModel: [{ colKey: 'qty', direction: 'desc' }],
      filters: [{ colKey: 'qty', operator: 'gt', value: 0 }],
      quickSearch: 'a',
      hiddenColumns: ['name'],
      grouping: { columns: ['name'] } as never,
      pagination: { enabled: true, pageIndex: 0, pageSize: 10 },
    });
    expect(report.dropped).toEqual([]);
  });
});

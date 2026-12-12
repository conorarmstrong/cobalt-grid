import { describe, it, expect } from 'vitest';
import { builtInColumnType, GridEngine, inferColumnsFromRows, inferColumnType, type ColumnDef, type GridRow } from '../index';

const col = (extra: Partial<ColumnDef> = {}): ColumnDef => ({ key: 'v', title: 'V', ...extra });
const rows = (...vs: unknown[]) => vs.map((v) => ({ v }));

describe('inferColumnType', () => {
  it('reads numbers, booleans, bigints, dates and tags', () => {
    expect(inferColumnType(col(), rows(1, 2.5, null, ''))).toEqual({ dataType: 'number' });
    expect(inferColumnType(col(), rows(true, false))).toEqual({ dataType: 'boolean' });
    expect(inferColumnType(col(), rows(1n, 2n))).toEqual({ dataType: 'bigint' });
    expect(inferColumnType(col(), rows('2024-01-02', '2024-02-03'))).toEqual({ dataType: 'date' });
    expect(inferColumnType(col(), rows('2024-01-02', '2024-02-03T10:30'))).toEqual({ dataType: 'datetime' });
    expect(inferColumnType(col(), rows(new Date(Date.UTC(2024, 0, 2)), new Date(Date.UTC(2024, 0, 3))))).toEqual({ dataType: 'date' });
    expect(inferColumnType(col(), rows(['a'], ['b', 'c'], []))).toEqual({ dataType: 'tags' });
    expect(inferColumnType(col(), rows({ a: 1 }, [1, 2]))).toEqual({ dataType: 'object' });
  });
  it('leaves mixed, text, empty and typed columns alone', () => {
    expect(inferColumnType(col(), rows(1, 'a'))).toBeUndefined();
    expect(inferColumnType(col(), rows('a', 'b'))).toBeUndefined();
    expect(inferColumnType(col(), rows('10', '20'))).toBeUndefined();
    expect(inferColumnType(col(), rows(null, ''))).toBeUndefined();
    expect(inferColumnType(col({ dataType: 'text' }), rows(1, 2))).toBeUndefined();
    expect(inferColumnType(col(), rows('=A1+1', '=B2'))).toBeUndefined();
    expect(builtInColumnType([])).toBeUndefined();
  });
  it('reads only the sample', () => {
    const many = [...rows(1, 2), ...rows('x')];
    expect(inferColumnType(col(), many, { sample: 2 })).toEqual({ dataType: 'number' });
    expect(inferColumnType(col(), many)).toBeUndefined();
  });
  it('reads wrapped rows and field paths', () => {
    const c = col({ key: 'k', field: 'a.b' as never });
    expect(inferColumnType(c, [{ id: 1, data: { a: { b: 3 } } }])).toEqual({ dataType: 'number' });
  });
  it('lets your own rule go first, and survives it throwing', () => {
    const own = inferColumnType(col(), rows('a@b.c', 'd@e.f'), { infer: (vs) => (vs.every((v) => String(v).includes('@')) ? { type: 'email' } : undefined) });
    expect(own).toEqual({ type: 'email' });
    expect(inferColumnType(col(), rows(1), { infer: () => 'currency' })).toEqual({ dataType: 'currency' });
    expect(
      inferColumnType(col(), rows(1), {
        infer: () => {
          throw new Error('x');
        },
      })
    ).toEqual({ dataType: 'number' });
  });
});

describe('inferColumnsFromRows', () => {
  it('generates typed columns with humanized titles from plain objects', () => {
    const data = [
      { id: 1, firstName: 'Ada', created_at: '2024-01-02', active: true, tags: ['a', 'b'], HTTPStatus: 200 },
      { id: 2, firstName: 'Bob', created_at: '2024-02-03', active: false, tags: ['c'], HTTPStatus: 404 },
    ];
    const cols = inferColumnsFromRows(data);
    expect(cols).toEqual([
      { key: 'id', title: 'Id', dataType: 'number' },
      { key: 'firstName', title: 'First Name' },
      { key: 'created_at', title: 'Created At', dataType: 'date' },
      { key: 'active', title: 'Active', dataType: 'boolean' },
      { key: 'tags', title: 'Tags', dataType: 'tags' },
      { key: 'HTTPStatus', title: 'HTTP Status', dataType: 'number' },
    ]);
  });

  it('discovers optional keys across sampled rows in first-seen order', () => {
    const data = [{ a: 1 }, { a: 2, b: 'hello', c: true }];
    const cols = inferColumnsFromRows(data);
    expect(cols.map((c) => [c.key, c.dataType])).toEqual([
      ['a', 'number'],
      ['b', undefined],
      ['c', 'boolean'],
    ]);
  });

  it('handles wrapped GridRow items and skips group/detail rows', () => {
    const data: GridRow<Record<string, unknown>>[] = [
      { id: 'g1', kind: 'group', data: { __group: 'x' } },
      { id: 'r1', data: { name: 'Ada', score: 99 } },
      { id: 'd1', kind: 'detail', data: { detailOnly: 1 } },
    ];
    const cols = inferColumnsFromRows(data);
    expect(cols).toEqual([
      { key: 'name', title: 'Name' },
      { key: 'score', title: 'Score', dataType: 'number' },
    ]);
  });

  it('returns an empty array for empty rows and applies defaults and custom infer', () => {
    expect(inferColumnsFromRows([])).toEqual([]);
    const cols = inferColumnsFromRows([{ price: 10, label: 'x' }], {
      defaults: { editable: true, sortable: true },
      infer: (_vs, c) => (c.key === 'price' ? 'currency' : undefined),
    });
    expect(cols).toEqual([
      { key: 'price', title: 'Price', editable: true, sortable: true, dataType: 'currency' },
      { key: 'label', title: 'Label', editable: true, sortable: true },
    ]);
  });
});

describe('GridEngine auto columns', () => {
  it('infers typed columns when columns option is omitted', () => {
    const engine = new GridEngine({
      rows: [
        { id: 1, name: 'Ada', age: 36, active: true },
        { id: 2, name: 'Grace', age: 85, active: false },
      ],
    });
    const cols = engine.getState().columns;
    expect(cols.map((c) => [c.key, c.title, c.dataType])).toEqual([
      ['id', 'Id', 'number'],
      ['name', 'Name', undefined],
      ['age', 'Age', 'number'],
      ['active', 'Active', 'boolean'],
    ]);
    expect(engine.getState().visibleColumns.length).toBe(4);
  });

  it('starts empty when rows are empty and infers columns when rows arrive', () => {
    const engine = new GridEngine({});
    expect(engine.getState().columns).toEqual([]);

    // Format changes before rows arrive must not disable auto-columns
    engine.setFormat({ locale: 'en-US' });
    engine.setRows([{ city: 'Paris', population: 2_161_000 }]);
    expect(engine.getState().columns.map((c) => [c.key, c.dataType])).toEqual([
      ['city', undefined],
      ['population', 'number'],
    ]);

    // Clearing rows keeps existing inferred columns
    engine.setRows([]);
    expect(engine.getState().columns.map((c) => c.key)).toEqual(['city', 'population']);

    // New schema rebuilds auto-inferred columns
    engine.setRows([{ sku: 'A1', inStock: true }]);
    expect(engine.getState().columns.map((c) => [c.key, c.dataType])).toEqual([
      ['sku', undefined],
      ['inStock', 'boolean'],
    ]);
  });

  it('infers columns on addRow and applyTransaction when initially empty', () => {
    const a = new GridEngine({ rows: [], columns: [] });
    a.addRow({ item: 'Book', count: 3 });
    expect(a.getState().columns.map((c) => [c.key, c.dataType])).toEqual([
      ['item', undefined],
      ['count', 'number'],
    ]);

    const b = new GridEngine({});
    b.applyTransaction({ add: [{ flag: true, when: '2025-05-01' }] });
    expect(b.getState().columns.map((c) => [c.key, c.dataType])).toEqual([
      ['flag', 'boolean'],
      ['when', 'date'],
    ]);
  });

  it('stops auto-inferring once setColumns is called explicitly', () => {
    const engine = new GridEngine({ rows: [{ a: 1, b: 'x' }] });
    expect(engine.getState().columns.map((c) => c.key)).toEqual(['a', 'b']);

    engine.setColumns([{ key: 'a', title: 'Only A' }]);
    engine.setRows([{ c: 3, d: 4 }] as never);
    expect(engine.getState().columns.map((c) => c.key)).toEqual(['a']);
  });
});

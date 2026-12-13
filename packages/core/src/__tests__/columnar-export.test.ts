import { describe, it, expect } from 'vitest';
import { exportToArrowBytes, exportToParquetBytes, exportToJSONL, exportToJSON, type ColumnDef, type GridRow } from '../index';
import { readArrow, readParquet } from './helpers/columnar-readers';

interface R {
  name: string | null;
  n: number | null;
  big: bigint;
  ok: boolean;
  d: Date;
  mix: unknown;
}
const cols: ColumnDef<R>[] = ['name', 'n', 'big', 'ok', 'd', 'mix'].map((key) => ({ key, title: key.toUpperCase() }) as ColumnDef<R>);
const mk = (count: number): GridRow<R>[] =>
  Array.from({ length: count }, (_, i) => ({
    id: String(i),
    kind: 'data' as const,
    data: { name: i % 4 === 0 ? null : `row é ${i}`, n: i % 3 === 0 ? null : i * 1.5, big: BigInt(i) * 10_000_000_000n, ok: i % 2 === 0, d: new Date(Date.UTC(2024, 0, 1 + i)), mix: i % 2 ? 1 : 'x' },
  }));

const expectName = (i: number) => (i % 4 === 0 ? null : `row é ${i}`);

describe('Parquet export with a very long name', () => {
  it('writes a column name of 300000 characters', () => {
    const long = 'x'.repeat(300_000);
    const file = exportToParquetBytes([{ id: '1', kind: 'data' as const, data: { [long]: 1 } }] as GridRow<Record<string, unknown>>[], [{ key: long, title: long }]);
    expect(file.length).toBeGreaterThan(300_000);
  });
});

describe('JSON Lines export', () => {
  it('writes one object per line with a line feed after each', () => {
    const out = exportToJSONL(mk(3), cols);
    const lines = out.split('\n');
    expect(lines).toHaveLength(4);
    expect(lines[3]).toBe('');
    expect(JSON.parse(lines[1])).toMatchObject({ name: 'row é 1', n: 1.5, big: '10000000000', ok: false, d: '2024-01-02T00:00:00.000Z' });
  });
  it('matches the objects of exportToJSON and writes nothing for no rows', () => {
    const rows = mk(5);
    expect(exportToJSONL(rows, cols).trim().split('\n').map((l) => JSON.parse(l))).toEqual(JSON.parse(exportToJSON(rows, cols)));
    expect(exportToJSONL([], cols)).toBe('');
  });
  it('leaves out detail rows and keeps a key such as __proto__ as data', () => {
    const rows: GridRow<Record<string, unknown>>[] = [
      { id: '1', data: Object.fromEntries([['__proto__', 1]]), kind: 'data' },
      { id: '2', data: {}, kind: 'detail' },
    ];
    const out = exportToJSONL(rows, [{ key: '__proto__', title: 'p' } as ColumnDef<Record<string, unknown>>]);
    expect(out.trim().split('\n')).toHaveLength(1);
    expect(Object.keys(JSON.parse(out.trim()))).toEqual(['__proto__']);
  });
});

describe('Arrow export', () => {
  it('writes typed columns, nulls and batches that read back', () => {
    const file = exportToArrowBytes(mk(250), cols, { batchSize: 100 });
    const t = readArrow(file);
    expect(t.rows).toBe(250);
    expect(t.batches).toBe(3);
    expect(t.columns.map((c) => [c.name, c.type])).toEqual([
      ['name', 'utf8'],
      ['n', 'float64'],
      ['big', 'int64'],
      ['ok', 'bool'],
      ['d', 'timestamp[ms,UTC]'],
      ['mix', 'utf8'],
    ]);
    const [name, n, big, ok, d, mix] = t.columns.map((c) => c.values);
    for (const i of [0, 1, 2, 3, 99, 100, 101, 249]) {
      expect(name[i]).toBe(expectName(i));
      expect(n[i]).toBe(i % 3 === 0 ? null : i * 1.5);
      expect(big[i]).toBe(BigInt(i) * 10_000_000_000n);
      expect(ok[i]).toBe(i % 2 === 0);
      expect(d[i]).toBe(Date.UTC(2024, 0, 1 + i));
      expect(mix[i]).toBe(i % 2 ? '1' : 'x');
    }
  });
  it('writes a file with no rows that has its schema', () => {
    const t = readArrow(exportToArrowBytes([], cols));
    expect(t.rows).toBe(0);
    expect(t.columns.map((c) => c.name)).toEqual(['name', 'n', 'big', 'ok', 'd', 'mix']);
  });
  it('leaves out group rows and reports progress', () => {
    const rows = [...mk(4), { id: 'g', kind: 'group' as const, data: {} as R }];
    const seen: number[][] = [];
    const t = readArrow(exportToArrowBytes(rows, cols, { batchSize: 2, onProgress: (a, b) => seen.push([a, b]) }));
    expect(t.rows).toBe(4);
    expect(seen).toEqual([[2, 4], [4, 4]]);
  });
  it('rejects a bad option object', () => {
    expect(() => exportToArrowBytes([], cols, 5 as never)).toThrow();
  });
});

describe('Parquet export', () => {
  it('writes typed columns, nulls and row groups that read back', () => {
    const file = exportToParquetBytes(mk(250), cols, { rowGroupSize: 100 });
    const t = readParquet(file);
    expect(t.rows).toBe(250);
    expect(t.groups).toBe(3);
    expect(t.createdBy).toBe('Cobalt Grid');
    expect(t.columns.map((c) => [c.name, c.type, c.nullable])).toEqual([
      ['name', 'string', true],
      ['n', 'double', true],
      ['big', 'int64', false],
      ['ok', 'boolean', false],
      ['d', 'timestamp-millis-utc', false],
      ['mix', 'string', false],
    ]);
    const [name, n, big, ok, d, mix] = t.columns.map((c) => c.values);
    expect(name).toHaveLength(250);
    for (let i = 0; i < 250; i++) {
      expect(name[i]).toBe(expectName(i));
      expect(n[i]).toBe(i % 3 === 0 ? null : i * 1.5);
      expect(big[i]).toBe(BigInt(i) * 10_000_000_000n);
      expect(ok[i]).toBe(i % 2 === 0);
      expect(d[i]).toBe(Date.UTC(2024, 0, 1 + i));
      expect(mix[i]).toBe(i % 2 ? '1' : 'x');
    }
  });
  it('writes a file with no rows', () => {
    const t = readParquet(exportToParquetBytes([], cols));
    expect(t.rows).toBe(0);
    expect(t.groups).toBe(0);
    expect(t.columns).toHaveLength(6);
  });
  it('writes a column of one big integer type and a column that is all null', () => {
    const rows: GridRow<Record<string, unknown>>[] = [1n, 2n ** 62n].map((b, i) => ({ id: String(i), data: { a: b, z: null }, kind: 'data' as const }));
    const c = ['a', 'z'].map((key) => ({ key, title: key }) as ColumnDef<Record<string, unknown>>);
    const t = readParquet(exportToParquetBytes(rows, c));
    expect(t.columns[0].values).toEqual([1n, 2n ** 62n]);
    expect(t.columns[1].values).toEqual([null, null]);
    const a = readArrow(exportToArrowBytes(rows, c));
    expect(a.columns[0].values).toEqual([1n, 2n ** 62n]);
    expect(a.columns[1].values).toEqual([null, null]);
  });
  it('never writes a masked value', () => {
    const c = [{ key: 's', title: 's', dataType: 'masked' } as ColumnDef<Record<string, unknown>>];
    const rows: GridRow<Record<string, unknown>>[] = [{ id: '1', data: { s: 'secret-1234' }, kind: 'data' }];
    const t = readParquet(exportToParquetBytes(rows, c));
    expect(String(t.columns[0].values[0])).not.toContain('secret');
  });
});

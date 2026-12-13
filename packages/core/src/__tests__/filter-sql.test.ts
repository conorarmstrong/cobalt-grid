import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { filterRows } from '../data-pipeline.js';
import {
  FILTER_MODEL_VERSION,
  FILTER_SQL_OPERATORS,
  FilterModelError,
  createFilterModel,
  filterAstToSql,
  filterModelToAst,
  filterModelToSql,
  type FilterSqlColumn,
} from '../filter-sql.js';
import type { ColumnDef, ColumnFilter, CompoundFilter, GridRow } from '../types.js';

const columns: Record<string, FilterSqlColumn> = {
  name: { type: 'text', searchable: true },
  city: { type: 'text', searchable: true, name: 'orders.city' },
  qty: { type: 'number' },
  ok: { type: 'boolean' },
  day: { type: 'date' },
};

describe('filter model', () => {
  it('writes a versioned model and leaves empty parts out', () => {
    expect(createFilterModel({ filters: [], compoundFilter: { logic: 'AND', conditions: [] }, quickSearch: '' })).toEqual({
      version: FILTER_MODEL_VERSION,
      filters: [],
    });
    const m = createFilterModel({ filters: [{ colKey: 'qty', operator: 'gt', value: 1 }], quickSearch: 'a' });
    expect(JSON.parse(JSON.stringify(m))).toEqual(m);
  });

  it('keeps the operator table in step with the protocol table', () => {
    const tables = JSON.parse(readFileSync(path.join(process.cwd(), 'tools/protocol-conformance/protocol-tables.json'), 'utf8'));
    expect(FILTER_SQL_OPERATORS).toEqual(tables.operators);
  });

  it('refuses an unknown version', () => {
    expect(() => filterModelToAst({ version: 2, filters: [] }, { columns })).toThrow(/version 2/);
    expect(filterModelToAst({ filters: [] }, { columns })).toBeNull();
  });

  it('gives an AST with AND and OR groups', () => {
    const ast = filterModelToAst(
      {
        version: 1,
        filters: [{ colKey: 'qty', operator: 'gt', value: '5', extraConditions: [{ operator: 'lt', value: 9 }], extraLogic: 'OR' }],
        quickSearch: 'a b',
      },
      { columns }
    );
    expect(ast).toMatchObject({
      kind: 'and',
      nodes: [
        { kind: 'or', nodes: [{ kind: 'condition', colKey: 'qty', operator: 'gt', value: 5 }, { operator: 'lt', value: 9 }] },
        { kind: 'search', words: ['a', 'b'], match: 'all', columns: ['name', 'orders.city'] },
      ],
    });
  });
});

describe('filterModelToSql', () => {
  const sql = (filters: ColumnFilter[], dialect: 'postgres' | 'mysql' | 'sqlite' | 'mssql' = 'postgres', extra: Record<string, unknown> = {}) =>
    filterModelToSql({ version: 1, filters, ...extra }, { dialect, columns });

  it('binds values and numbers the placeholders per dialect', () => {
    const f: ColumnFilter[] = [
      { colKey: 'qty', operator: 'between', value: 9, valueTo: 3 },
      { colKey: 'name', operator: 'equals', value: 'Bob' },
    ];
    expect(sql(f)).toEqual({
      sql: `(("qty" IS NOT NULL AND "qty" BETWEEN $1 AND $2) AND (("name" IS NOT NULL AND "name" <> '') AND LOWER("name") = LOWER($3)))`,
      params: [3, 9, 'Bob'],
    });
    expect(sql(f, 'mssql').sql).toContain('@p1 AND @p2');
    expect(sql(f, 'mysql').sql).toContain('BETWEEN ? AND ?');
    expect(sql(f, 'mysql').sql).toContain('`qty`');
    expect(sql(f, 'mssql').sql).toContain('[qty]');
    expect(filterModelToSql({ filters: [f[0]] }, { dialect: 'postgres', columns, paramOffset: 4 }).sql).toContain('$5 AND $6');
  });

  it('filters nothing as 1 = 1', () => {
    expect(sql([])).toEqual({ sql: '1 = 1', params: [] });
    expect(filterAstToSql(null, { dialect: 'sqlite' }).sql).toBe('1 = 1');
  });

  it('escapes LIKE wildcards in the value', () => {
    const r = sql([{ colKey: 'name', operator: 'contains', value: '50%_off!' }]);
    expect(r.params).toEqual(['%50!%!_off!!%']);
    expect(r.sql).toContain("ESCAPE '!'");
    expect(sql([{ colKey: 'name', operator: 'contains', value: 'a[b' }], 'mssql').params).toEqual(['%a![b%']);
  });

  it('uses OR for conditions on one column and in a compound filter', () => {
    const compound: CompoundFilter = {
      logic: 'OR',
      conditions: [
        { colKey: 'qty', operator: 'lt', value: 1 },
        { logic: 'AND', conditions: [{ colKey: 'ok', operator: 'equals', value: true }, { colKey: 'qty', operator: 'gt', value: 5 }] },
      ],
    };
    const r = filterModelToSql({ version: 1, filters: [], compoundFilter: compound }, { dialect: 'sqlite', columns });
    expect(r.sql).toContain(' OR ');
    expect(r.params).toEqual([1, 1, 5]);
  });

  it('turns quick search into one group of LIKEs per word', () => {
    const r = sql([], 'postgres', { quickSearch: 'ann  100%' });
    expect(r.params).toEqual(['%ann%', '%ann%', '%100!%%', '%100!%%']);
    expect(r.sql).toBe(
      `((LOWER("name") LIKE LOWER($1) ESCAPE '!' OR LOWER("orders"."city") LIKE LOWER($2) ESCAPE '!') AND (LOWER("name") LIKE LOWER($3) ESCAPE '!' OR LOWER("orders"."city") LIKE LOWER($4) ESCAPE '!'))`
    );
    const any = filterModelToSql({ quickSearch: 'a b' }, { dialect: 'postgres', columns, search: { match: 'any' } });
    expect(any.sql).toContain(') OR (');
  });

  it('turns relative into between', () => {
    const r = filterModelToSql(
      { filters: [{ colKey: 'day', operator: 'relative', value: 'today' }] },
      { dialect: 'postgres', columns, now: new Date(2026, 2, 5) }
    );
    expect(r.params).toEqual(['2026-03-05', '2026-03-05']);
  });

  it('handles in, notIn and null members', () => {
    expect(sql([{ colKey: 'qty', operator: 'in', value: [] }]).sql).toBe('1 = 0');
    expect(sql([{ colKey: 'qty', operator: 'notIn', value: [] }]).sql).toBe('1 = 1');
    expect(sql([{ colKey: 'qty', operator: 'in', value: [1, null] }])).toEqual({ sql: '("qty" IN ($1) OR "qty" IS NULL)', params: [1] });
    expect(sql([{ colKey: 'qty', operator: 'notIn', value: [1, null] }]).sql).toBe('("qty" IS NOT NULL AND "qty" NOT IN ($1))');
  });

  it('allows regex only when asked, on postgres and mysql', () => {
    const f: ColumnFilter[] = [{ colKey: 'name', operator: 'regex', value: '^a' }];
    expect(() => sql(f)).toThrow(FilterModelError);
    const on = (dialect: 'postgres' | 'mysql' | 'sqlite') => filterModelToSql({ filters: f }, { dialect, columns, allowRegex: true });
    expect(on('postgres').sql).toContain('~*');
    expect(on('mysql').sql).toContain('REGEXP_LIKE');
    expect(() => on('sqlite')).toThrow(/regex/);
  });

  it('refuses what it cannot trust', () => {
    const bad = (filters: unknown[], pattern: RegExp) => expect(() => sql(filters as ColumnFilter[])).toThrow(pattern);
    bad([{ colKey: 'secret', operator: 'equals', value: 1 }], /unknown column/);
    bad([{ colKey: 'toString', operator: 'equals', value: 1 }], /unknown column/);
    bad([{ colKey: '__proto__', operator: 'equals', value: 1 }], /unknown column/);
    bad([{ colKey: 'qty', operator: 'contains', value: '1' }], /not allowed/);
    bad([{ colKey: 'name', operator: 'between', value: 'a', valueTo: 'b' }], /not allowed/);
    bad([{ colKey: 'name', operator: 'constructor', value: 'a' }], /not allowed/);
    bad([{ colKey: 'qty', operator: 'custom', value: 1 }], /not allowed/);
    bad([{ colKey: 'qty', operator: 'gt', value: 'x' }], /number/);
    bad([{ colKey: 'qty', operator: 'gt', value: { $ne: 1 } }], /number/);
    bad([{ colKey: 'qty', operator: 'gt', value: Infinity }], /number/);
    bad([{ colKey: 'day', operator: 'gt', value: '2020-01-01; DROP TABLE x' }], /day/);
    bad([{ colKey: 'ok', operator: 'equals', value: 'yes' }], /true or false/);
    bad([{ colKey: 'name', operator: 'contains', value: 5 }], /text/);
    bad([{ colKey: 'qty', operator: 'in', value: 'a' }], /list/);
    bad([{ colKey: 'name', operator: 'equals', value: 'a', caseSensitive: 'yes' }], /caseSensitive/);
    bad([null], /object/);
    expect(() => filterModelToSql('x', { dialect: 'postgres', columns })).toThrow(/object/);
    expect(() => filterModelToSql({ filters: 'x' }, { dialect: 'postgres', columns })).toThrow(/list/);
    expect(() => filterModelToSql({ filters: [] }, { dialect: 'oracle' as never, columns })).toThrow(/dialect/);
    expect(() => filterModelToSql({ filters: [] }, { dialect: 'postgres', columns: { x: { type: 'text', name: 'a"; DROP TABLE t; --' } }, quickSearch: 'a' } as never)).not.toThrow();
  });

  it('refuses names that are not plain identifiers', () => {
    const evil = { 'a b': { type: 'number', name: 'qty; DROP TABLE t' } } as Record<string, FilterSqlColumn>;
    expect(() => filterModelToSql({ filters: [{ colKey: 'a b', operator: 'gt', value: 1 }] }, { dialect: 'postgres', columns: evil })).toThrow(/plain name/);
    const evilSearch = { a: { type: 'text', searchable: true, name: 'x" OR "1"="1' } } as Record<string, FilterSqlColumn>;
    expect(() => filterModelToSql({ quickSearch: 'z' }, { dialect: 'postgres', columns: evilSearch })).toThrow(/plain name/);
  });

  it('keeps hostile values out of the SQL text', () => {
    const attack = `'; DROP TABLE orders; --`;
    for (const dialect of ['postgres', 'mysql', 'sqlite', 'mssql'] as const) {
      const r = filterModelToSql(
        {
          filters: [
            { colKey: 'name', operator: 'contains', value: attack },
            { colKey: 'name', operator: 'equals', value: attack, caseSensitive: true },
            { colKey: 'name', operator: 'in', value: [attack, 'x'] },
            { colKey: 'name', operator: 'startsWith', value: attack, caseSensitive: true },
          ],
          quickSearch: attack,
        },
        { dialect, columns }
      );
      expect(r.sql).not.toContain('DROP');
      expect(r.sql).not.toContain(';');
      expect(r.params.filter((p) => typeof p === 'string' && p.includes('DROP')).length).toBeGreaterThan(4);
    }
  });

  it('refuses a model that binds too many values in all', () => {
    const list = (n: number) => ({ colKey: 'qty', operator: 'in', value: Array.from({ length: n }, (_, i) => i) });
    expect(filterModelToSql({ filters: [list(1000), list(1000)] }, { dialect: 'postgres', columns }).params).toHaveLength(2000);
    expect(() => filterModelToSql({ filters: [list(1000), list(1000), list(1)] }, { dialect: 'postgres', columns })).toThrow(/too many values/);
  });

  it('refuses a model that is too big or too deep', () => {
    const many = Array.from({ length: 6 }, () => ({ colKey: 'qty', operator: 'gt', value: 1 }));
    expect(() => filterModelToSql({ filters: many }, { dialect: 'postgres', columns, maxConditions: 5 })).toThrow(/too many/);
    let deep: unknown = { logic: 'AND', conditions: [{ colKey: 'qty', operator: 'gt', value: 1 }] };
    for (let i = 0; i < 40; i++) deep = { logic: 'OR', conditions: [deep] };
    expect(() => filterModelToSql({ compoundFilter: deep }, { dialect: 'postgres', columns })).toThrow(/deep/);
    expect(() => filterModelToSql({ compoundFilter: { logic: 'XOR', conditions: [] } }, { dialect: 'postgres', columns })).toThrow(/logic/);
  });
});

// The same filters run by the engine and by SQLite must pick the same rows
describe('SQL agrees with the engine', async () => {
  let DatabaseSync: (new (path: string) => { exec(s: string): void; prepare(s: string): { all(...p: unknown[]): Array<Record<string, unknown>>; run(...p: unknown[]): void } }) | undefined;
  try {
    DatabaseSync = (process.getBuiltinModule('node:sqlite') as { DatabaseSync: typeof DatabaseSync } | undefined)?.DatabaseSync;
  } catch {
    DatabaseSync = undefined;
  }
  const it2 = DatabaseSync ? it : it.skip;

  const names = ['Ann', 'bob', 'Carol', 'dave', '', null, 'Anna Lee', '100% real', 'a_b'];
  const data = names.flatMap((n, i) =>
    [0, 1, 2].map((k) => ({
      id: i * 3 + k,
      name: n,
      city: k === 0 ? 'Cork' : k === 1 ? 'oslo' : null,
      qty: k === 2 && i % 2 ? null : i * 10 + k,
      ok: i % 3 === 0 ? true : i % 3 === 1 ? false : null,
      day: `2024-0${(i % 9) + 1}-1${k}`,
    }))
  );
  const defs: ColumnDef<Record<string, unknown>>[] = [
    { key: 'name', title: 'Name' },
    { key: 'city', title: 'City' },
    { key: 'qty', title: 'Qty', dataType: 'number' },
    { key: 'ok', title: 'Ok', dataType: 'boolean' },
    { key: 'day', title: 'Day', dataType: 'date' },
  ];
  const rows: GridRow<Record<string, unknown>>[] = data.map((d) => ({ id: d.id, data: d }));
  const sqlColumns: Record<string, FilterSqlColumn> = {
    name: { type: 'text', searchable: true },
    city: { type: 'text', searchable: true },
    qty: { type: 'number' },
    ok: { type: 'boolean' },
    day: { type: 'date' },
  };
  const cases: Array<[string, ColumnFilter[], CompoundFilter?, string?]> = [
    ['contains', [{ colKey: 'name', operator: 'contains', value: 'an' }]],
    ['notContains', [{ colKey: 'name', operator: 'notContains', value: 'an' }]],
    ['startsWith', [{ colKey: 'name', operator: 'startsWith', value: 'a' }]],
    ['endsWith', [{ colKey: 'name', operator: 'endsWith', value: 'E' }]],
    ['percent', [{ colKey: 'name', operator: 'contains', value: '%' }]],
    ['underscore', [{ colKey: 'name', operator: 'contains', value: '_' }]],
    ['equals text', [{ colKey: 'name', operator: 'equals', value: 'ANN' }]],
    ['equals text cs', [{ colKey: 'name', operator: 'equals', value: 'Ann', caseSensitive: true }]],
    ['contains cs', [{ colKey: 'name', operator: 'contains', value: 'an', caseSensitive: true }]],
    ['notEquals', [{ colKey: 'name', operator: 'notEquals', value: 'bob' }]],
    ['gt text', [{ colKey: 'name', operator: 'gt', value: 'b' }]],
    ['gte num', [{ colKey: 'qty', operator: 'gte', value: 20 }]],
    ['lt num', [{ colKey: 'qty', operator: 'lt', value: 30 }]],
    ['notEquals num', [{ colKey: 'qty', operator: 'notEquals', value: 20 }]],
    ['between', [{ colKey: 'qty', operator: 'between', value: 10, valueTo: 40 }]],
    ['between date', [{ colKey: 'day', operator: 'between', value: '2024-02-10', valueTo: '2024-05-11' }]],
    ['in', [{ colKey: 'city', operator: 'in', value: ['Cork', null] }]],
    ['in text', [{ colKey: 'city', operator: 'in', value: ['Cork'] }]],
    ['notIn', [{ colKey: 'city', operator: 'notIn', value: ['Cork'] }]],
    ['notIn null', [{ colKey: 'city', operator: 'notIn', value: ['Cork', null] }]],
    ['isEmpty', [{ colKey: 'name', operator: 'isEmpty' }]],
    ['isNotEmpty', [{ colKey: 'city', operator: 'isNotEmpty' }]],
    ['bool', [{ colKey: 'ok', operator: 'equals', value: true }]],
    ['two columns', [{ colKey: 'qty', operator: 'gt', value: 10 }, { colKey: 'city', operator: 'equals', value: 'cork' }]],
    ['extra OR', [{ colKey: 'qty', operator: 'lt', value: 10, extraConditions: [{ operator: 'gt', value: 60 }], extraLogic: 'OR' }]],
    ['compound', [], { logic: 'OR', conditions: [{ colKey: 'qty', operator: 'gt', value: 70 }, { logic: 'AND', conditions: [{ colKey: 'ok', operator: 'equals', value: false }, { colKey: 'city', operator: 'startsWith', value: 'o' }] }] }],
    ['search', [], undefined, 'an'],
    ['search two words', [], undefined, 'ann cork'],
  ];
  for (const [label, filters, compound, quick] of cases) {
    it2(label, () => {
      const db = new DatabaseSync!(':memory:');
      db.exec('CREATE TABLE t (id INTEGER, name TEXT, city TEXT, qty REAL, ok INTEGER, day TEXT)');
      const ins = db.prepare('INSERT INTO t VALUES (?, ?, ?, ?, ?, ?)');
      for (const d of data) ins.run(d.id, d.name, d.city, d.qty, d.ok === null ? null : d.ok ? 1 : 0, d.day);
      const q = filterModelToSql(
        createFilterModel({ filters, compoundFilter: compound ?? null, quickSearch: quick ?? '' }),
        { dialect: 'sqlite', columns: sqlColumns }
      );
      const got = db.prepare(`SELECT id FROM t WHERE ${q.sql} ORDER BY id`).all(...q.params).map((r) => r.id);
      const want = filterRows(rows, defs, { filters, compoundFilter: compound ?? null, quickSearch: quick ?? '' }).map((r) => r.id);
      expect(got).toEqual(want);
    });
  }
});

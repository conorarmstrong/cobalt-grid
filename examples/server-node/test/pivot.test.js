import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { start, set } from './helpers.js';
import { groupRows } from '../src/query.js';

let s;
before(async () => {
  s = await start();
});
after(() => s.close());
beforeEach(() => s.reset());

const STATUSES = ['open', 'closed', 'held'];
const seed = Array.from({ length: 50 }, (_, k) => {
  const i = k + 1;
  return { qty: i, amount: i * 2.5, active: i % 2 === 1, due: `2026-03-${String(((i - 1) % 28) + 1).padStart(2, '0')}`, status: i % 10 === 0 ? null : STATUSES[i % 3] };
});
const sum = (rows, k) => rows.reduce((a, r) => a + r[k], 0);

const pivot = (extra = {}, request = {}) =>
  s.block({ pivot: { rowColumns: ['status'], pivotColumns: ['active'], valueColumns: [{ colKey: 'qty', fn: 'sum' }], sortColumns: 'asc', ...extra }, ...request });
const cell = (row, col) => row[col.key];

describe('pivot', () => {
  test('tableInfo advertises it', async () => {
    assert.equal((await s.info()).features.pivot, true);
  });

  test('rows are the row column values, columns are the pivot column values', async () => {
    const r = await pivot();
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.rows, []);
    assert.equal(r.body.totalRows, 4);
    const cols = r.body.pivotColumns;
    assert.deepEqual(cols.map((c) => c.pivotValues), [[false], [true]]);
    assert.deepEqual(cols.map((c) => [c.valueColumn, c.fn, c.kind]), [['qty', 'sum', 'value'], ['qty', 'sum', 'value']]);
    assert.equal(new Set(cols.map((c) => c.key)).size, 2);
    assert.deepEqual(r.body.pivotRows.map((x) => x.status), ['closed', 'held', 'open', null]);
    for (const row of r.body.pivotRows) {
      const mine = seed.filter((x) => (x.status ?? null) === row.status);
      assert.equal(cell(row, cols[0]), sum(mine.filter((x) => !x.active), 'qty') || null);
      assert.equal(cell(row, cols[1]), sum(mine.filter((x) => x.active), 'qty') || null);
    }
  });

  test('row totals add a column for each value', async () => {
    const r = await pivot({ rowTotals: true, valueColumns: [{ colKey: 'qty', fn: 'sum' }, { colKey: 'amount', fn: 'avg' }] });
    const cols = r.body.pivotColumns;
    assert.deepEqual(cols.map((c) => c.kind), ['value', 'value', 'value', 'value', 'total', 'total']);
    assert.deepEqual(cols.slice(0, 4).map((c) => [c.pivotValues[0], c.valueColumn]), [[false, 'qty'], [false, 'amount'], [true, 'qty'], [true, 'amount']]);
    const totalQty = cols.find((c) => c.kind === 'total' && c.valueColumn === 'qty');
    const totalAvg = cols.find((c) => c.kind === 'total' && c.valueColumn === 'amount');
    const closed = seed.filter((x) => x.status === 'closed');
    const row = r.body.pivotRows[0];
    assert.equal(row[totalQty.key], sum(closed, 'qty'));
    assert.equal(row[totalAvg.key], sum(closed, 'amount') / closed.length);
  });

  test('no pivot columns makes one column for the whole', async () => {
    const r = await pivot({ pivotColumns: [] });
    assert.equal(r.body.pivotColumns.length, 1);
    assert.deepEqual(r.body.pivotColumns[0].pivotValues, []);
    assert.equal(r.body.pivotRows[0][r.body.pivotColumns[0].key], sum(seed.filter((x) => x.status === 'closed'), 'qty'));
  });

  test('no row columns makes one row', async () => {
    const r = await pivot({ rowColumns: [] });
    assert.equal(r.body.totalRows, 1);
    assert.equal(r.body.pivotRows.length, 1);
  });

  test('filters and quick search narrow the rows before they are pivoted', async () => {
    const r = await pivot({}, { filters: [{ colKey: 'qty', operator: 'lte', value: 10 }] });
    const cols = r.body.pivotColumns;
    const open = r.body.pivotRows.find((x) => x.status === 'open');
    assert.equal(cell(open, cols[1]), 3 + 9);
    const q = await pivot({}, { quickSearch: 'held' });
    assert.deepEqual(q.body.pivotRows.map((x) => x.status), ['held']);
  });

  test('sort by a row column, or a column the pivot made', async () => {
    const desc = await pivot({}, { sortModel: [{ colKey: 'status', direction: 'desc' }] });
    assert.deepEqual(desc.body.pivotRows.map((x) => x.status), ['open', 'held', 'closed', null]);
    const first = (await pivot()).body.pivotColumns[1];
    const byCell = await pivot({}, { sortModel: [{ colKey: first.key, direction: 'desc' }] });
    const values = byCell.body.pivotRows.map((x) => x[first.key]);
    assert.deepEqual(values, [...values].sort((a, b) => b - a));
  });

  test('sortColumns orders the pivot columns', async () => {
    const r = await pivot({ sortColumns: 'desc' });
    assert.deepEqual(r.body.pivotColumns.map((c) => c.pivotValues), [[true], [false]]);
  });

  test('rows are paged, and the columns come with every block', async () => {
    const r = await pivot({}, { startRow: 1, endRow: 3 });
    assert.deepEqual(r.body.pivotRows.map((x) => x.status), ['held', 'open']);
    assert.equal(r.body.totalRows, 4);
    const past = await pivot({}, { startRow: 10, endRow: 20 });
    assert.deepEqual(past.body.pivotRows, []);
    assert.equal(past.body.pivotColumns.length, 2);
  });

  test('seq is the table seq, and a change shows in the next pivot', async () => {
    const S = await s.reset();
    assert.equal((await pivot()).body.seq, S);
    await s.mutate([set('r001', 'qty', 1001, 1)]);
    const r = await pivot();
    assert.equal(r.body.seq, S + 1);
    const cols = r.body.pivotColumns;
    const closed = r.body.pivotRows.find((x) => x.status === 'closed');
    assert.equal(cell(closed, cols[1]), sum(seed.filter((x) => x.status === 'closed' && x.active), 'qty') - 1 + 1001);
  });

  test('a bad pivot is refused', async () => {
    const bad = [
      { rowColumns: ['nope'] },
      { pivotColumns: 'active' },
      { rowColumns: ['status', 'status'] },
      { valueColumns: [] },
      { valueColumns: [{ colKey: 'name', fn: 'sum' }] },
      { valueColumns: [{ colKey: 'qty', fn: 'median' }] },
      { valueColumns: [{ colKey: 'qty', fn: 'sum' }, { colKey: 'qty', fn: 'sum' }] },
      { sortColumns: 'up' },
      { rowTotals: 'yes' },
    ];
    for (const b of bad) assert.equal((await pivot(b)).status, 400, JSON.stringify(b));
    assert.equal((await pivot({}, { groupColumns: ['status'] })).status, 400);
    assert.equal((await pivot({}, { sortModel: [{ colKey: 'qty', direction: 'asc' }] })).status, 400);
    assert.equal((await s.block({ pivot: 'no' })).status, 400);
  });

  test('grandTotal gives the total row by column key, and a filter narrows it', async () => {
    const r = await pivot({ grandTotal: true, rowTotals: true });
    const [f, t] = r.body.pivotColumns;
    const total = r.body.pivotColumns.find((c) => c.kind === 'total');
    assert.equal(r.body.pivotGrandTotal[f.key], sum(seed.filter((x) => !x.active), 'qty'));
    assert.equal(r.body.pivotGrandTotal[t.key], sum(seed.filter((x) => x.active), 'qty'));
    assert.equal(r.body.pivotGrandTotal[total.key], sum(seed, 'qty'));
    assert.equal((await pivot()).body.pivotGrandTotal, undefined);
    const some = await pivot({ grandTotal: true, filters: [{ colKey: 'status', values: ['closed', '(Blank)'] }] });
    assert.deepEqual(some.body.pivotRows.map((x) => x.status), ['closed', null]);
    const kept = seed.filter((x) => x.status === 'closed' || x.status === null);
    assert.equal(some.body.pivotGrandTotal[some.body.pivotColumns[1].key], sum(kept.filter((x) => x.active), 'qty'));
    for (const bad of [{ grandTotal: 1 }, { filters: 'x' }, { filters: [{ colKey: 'qty', values: ['1'] }] }, { filters: [{ colKey: 'status', values: [1] }] }]) {
      assert.equal((await pivot(bad)).status, 400, JSON.stringify(bad));
    }
  });

  test('rowSubtotals adds a subtotal row for each group, above or below it', async () => {
    assert.equal((await s.info()).features.pivotSubtotals, true);
    const two = { rowColumns: ['status', 'active'], pivotColumns: [] };
    const top = await pivot({ ...two, rowSubtotals: 'top' });
    assert.equal(top.status, 200);
    assert.equal(top.body.totalRows, 11);
    const key = top.body.pivotColumns[0].key;
    const shape = (b) => b.pivotRows.map((r, i) => [b.pivotSubtotalLevels[i], r.status, r.active, r[key]]);
    const qty = (status, active) => sum(seed.filter((x) => x.status === status && (active === undefined || x.active === active)), 'qty');
    assert.deepEqual(shape(top.body), [
      [1, 'closed', null, qty('closed')], [0, 'closed', false, qty('closed', false)], [0, 'closed', true, qty('closed', true)],
      [1, 'held', null, qty('held')], [0, 'held', false, qty('held', false)], [0, 'held', true, qty('held', true)],
      [1, 'open', null, qty('open')], [0, 'open', false, qty('open', false)], [0, 'open', true, qty('open', true)],
      [1, null, null, qty(null)], [0, null, false, qty(null, false)],
    ]);
    const bottom = await pivot({ ...two, rowSubtotals: 'bottom' }, { startRow: 1, endRow: 4 });
    assert.deepEqual(shape(bottom.body), [[0, 'closed', true, qty('closed', true)], [1, 'closed', null, qty('closed')], [0, 'held', false, qty('held', false)]]);
    assert.equal(bottom.body.totalRows, 11);
    const sorted = await pivot({ ...two, rowSubtotals: 'top' }, { sortModel: [{ colKey: key, direction: 'desc' }] });
    assert.deepEqual(shape(sorted.body).slice(0, 3), [[1, 'open', null, qty('open')], [0, 'open', true, qty('open', true)], [0, 'open', false, qty('open', false)]]);
  });

  test('subtotals average over the rows, with pivot columns and row totals, and a bad value is refused', async () => {
    const r = await pivot({ rowColumns: ['status', 'active'], pivotColumns: ['active'], valueColumns: [{ colKey: 'qty', fn: 'avg' }], rowTotals: true, rowSubtotals: 'top' });
    const closed = r.body.pivotRows[0];
    const mine = seed.filter((x) => x.status === 'closed');
    const total = r.body.pivotColumns.find((c) => c.kind === 'total');
    assert.equal(r.body.pivotSubtotalLevels[0], 1);
    assert.equal(closed[total.key], sum(mine, 'qty') / mine.length);
    assert.equal((await pivot({ rowSubtotals: 'top' })).body.totalRows, 4);
    assert.deepEqual((await pivot({ rowSubtotals: 'top' })).body.pivotSubtotalLevels, [0, 0, 0, 0]);
    for (const bad of [{ rowSubtotals: 'up' }, { rowSubtotals: true }]) assert.equal((await pivot(bad)).status, 400);
  });

  test('a pivot with too many columns is refused as too large', async () => {
    const r = await pivot({ pivotColumns: ['code'], rowColumns: [] });
    assert.equal(r.status, 200);
    const many = await pivot({ pivotColumns: ['code', 'name'], rowColumns: [], valueColumns: [{ colKey: 'qty', fn: 'sum' }, { colKey: 'amount', fn: 'sum' }, { colKey: 'qty', fn: 'max' }, { colKey: 'qty', fn: 'min' }, { colKey: 'due', fn: 'count' }, { colKey: 'name', fn: 'count' }, { colKey: 'amount', fn: 'min' }, { colKey: 'amount', fn: 'max' }, { colKey: 'amount', fn: 'avg' }, { colKey: 'qty', fn: 'avg' }, { colKey: 'status', fn: 'count' }] });
    assert.equal(many.status, 413);
  });
});

describe('pivot row limit', () => {
  const withCap = async (maxPivotRows, fn) => {
    const old = s.app.store.limits;
    s.app.store.limits = { ...old, maxPivotRows };
    try {
      await fn();
    } finally {
      s.app.store.limits = old;
    }
  };
  test('a pivot with more row tuples than allowed is refused before the cells are read', async () => {
    await withCap(3, async () => {
      assert.equal((await pivot({ rowColumns: ['status'], pivotColumns: [] })).status, 413);
      assert.equal((await pivot({ rowColumns: ['status', 'code'], pivotColumns: [], rowSubtotals: 'top' })).status, 413);
      assert.equal((await pivot({ rowColumns: [], pivotColumns: ['status'] })).status, 200);
    });
    await withCap(4, async () => assert.equal((await pivot({ rowColumns: ['status'], pivotColumns: [] })).status, 200));
  });
});

describe('pivot under row and column rules', () => {
  const USERS = { alice: { id: 'alice' }, bob: { id: 'bob' } };
  let p;
  before(async () => {
    p = await start({
      authenticate: (req) => USERS[/^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1]] ?? null,
      authorise: {
        row: (user, table, values) => user.id !== 'bob' || values.status !== 'held',
        column: (user, table, column) => !(user.id === 'bob' && column === 'amount'),
      },
    });
  });
  after(() => p.close());
  const as = (who) => ({ Authorization: `Bearer ${who}` });
  const ask = (who, pivotExtra = {}) =>
    p.call('POST', `/tables/${T}/blocks`, { type: 'blockRequest', table: T, startRow: 0, endRow: 50, sortModel: [], filters: [], quickSearch: '', groupColumns: [], pivot: { rowColumns: ['status'], pivotColumns: [], valueColumns: [{ colKey: 'qty', fn: 'sum' }], sortColumns: 'asc', ...pivotExtra } }, as(who));
  const T = 'cg_conformance';

  test('the row limit applies under row rules too', async () => {
    await p.call('POST', '/conformance/reset', undefined, as('alice'));
    const old = p.app.store.limits;
    p.app.store.limits = { ...old, maxPivotRows: 2 };
    try {
      assert.equal((await ask('alice')).status, 413);
    } finally {
      p.app.store.limits = old;
    }
    assert.equal((await ask('alice')).status, 200);
  });

  test('a caller sees a pivot of the rows they may read', async () => {
    await p.call('POST', '/conformance/reset', undefined, as('alice'));
    const a = await ask('alice');
    const b = await ask('bob');
    assert.deepEqual(a.body.pivotRows.map((r) => r.status), ['closed', 'held', 'open', null]);
    assert.deepEqual(b.body.pivotRows.map((r) => r.status), ['closed', 'open', null]);
    const key = b.body.pivotColumns[0].key;
    assert.equal(b.body.pivotRows[0][key], a.body.pivotRows[0][key]);
  });

  test('the grand total and a filter use only the rows the caller may read', async () => {
    await p.call('POST', '/conformance/reset', undefined, as('alice'));
    const a = await ask('alice', { grandTotal: true });
    const b = await ask('bob', { grandTotal: true });
    const key = a.body.pivotColumns[0].key;
    const held = seed.filter((x) => x.status === 'held');
    assert.equal(a.body.pivotGrandTotal[key] - b.body.pivotGrandTotal[key], sum(held, 'qty'));
    const f = await ask('bob', { filters: [{ colKey: 'status', values: ['held', 'open'] }], grandTotal: true });
    assert.deepEqual(f.body.pivotRows.map((r) => r.status), ['open']);
  });

  test('subtotals use only the rows the caller may read', async () => {
    await p.call('POST', '/conformance/reset', undefined, as('alice'));
    const b = await ask('bob', { rowColumns: ['status', 'active'], rowSubtotals: 'top' });
    const key = b.body.pivotColumns[0].key;
    const subs = b.body.pivotRows.filter((_, i) => b.body.pivotSubtotalLevels[i] === 1);
    assert.deepEqual(subs.map((r) => r.status), ['closed', 'open', null]);
    assert.equal(subs[0][key], sum(seed.filter((x) => x.status === 'closed'), 'qty'));
  });

  test('a column the caller may not read cannot be pivoted', async () => {
    assert.equal((await ask('bob', { valueColumns: [{ colKey: 'amount', fn: 'sum' }] })).status, 400);
    assert.equal((await ask('alice', { valueColumns: [{ colKey: 'amount', fn: 'sum' }] })).status, 200);
  });

  test('a pivot with no row or pivot columns has no row and no grand total when no row passes', async () => {
    const none = await pivot({ rowColumns: [], pivotColumns: [], grandTotal: true, valueColumns: [{ colKey: 'qty', fn: 'count' }] }, { filters: [{ colKey: 'qty', operator: 'gt', value: 100000 }] });
    assert.equal(none.status, 200);
    assert.equal(none.body.totalRows, 0);
    assert.deepEqual(none.body.pivotRows, []);
    assert.equal(none.body.pivotGrandTotal, undefined);
    const some = await pivot({ rowColumns: [], pivotColumns: [], grandTotal: true, valueColumns: [{ colKey: 'qty', fn: 'count' }] });
    assert.equal(some.body.totalRows, 1);
    assert.ok(some.body.pivotGrandTotal);
  });

  test('text sorts by code point, so U+FFFF comes before a character above it', async () => {
    await s.mutate([set('r001', 'name', '\u{1F600}', 'Row 001'), set('r002', 'name', '\uFFFF', 'Row 002')].map((o) => o));
    const r = await pivot({ rowColumns: ['name'], pivotColumns: [] }, { filters: [{ colKey: 'qty', operator: 'lte', value: 2 }] });
    assert.deepEqual(r.body.pivotRows.map((x) => x.name), ['\uFFFF', '\u{1F600}']);
  });

  test('groupRows orders text by code point', () => {
    const rows = [{ name: '\u{1F600}' }, { name: '\uFFFF' }];
    const groups = groupRows(rows, { column: { key: 'name' }, aggregates: [] }, []);
    assert.deepEqual(groups.map((g) => g.key), ['\uFFFF', '\u{1F600}']);
  });
});

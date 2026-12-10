import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { start, set } from './helpers.js';

let s;
before(async () => {
  s = await start();
});
after(() => s.close());
beforeEach(() => s.reset());

const byStatus = { groupColumns: ['status'] };
const brief = (r) => r.body.groups.map((g) => [g.key, g.count]);

describe('grouped reads', () => {
  test('tableInfo advertises grouping', async () => {
    assert.equal((await s.info()).features.grouping, true);
  });

  test('a group level returns groups and no rows', async () => {
    const r = await s.block(byStatus);
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.rows, []);
    assert.equal(r.body.totalRows, 4);
    assert.deepEqual(brief(r), [['closed', 15], ['held', 15], ['open', 15], [null, 5]]);
  });

  test('sort on the group column orders the groups', async () => {
    const desc = await s.block({ ...byStatus, sortModel: [{ colKey: 'status', direction: 'desc' }] });
    assert.deepEqual(desc.body.groups.map((g) => g.key), ['open', 'held', 'closed', null]);
    const first = await s.block({ ...byStatus, sortModel: [{ colKey: 'status', direction: 'asc', nullsPosition: 'first' }] });
    assert.deepEqual(first.body.groups.map((g) => g.key), [null, 'closed', 'held', 'open']);
  });

  test('groups are paged', async () => {
    const r = await s.block({ ...byStatus, startRow: 1, endRow: 3 });
    assert.deepEqual(brief(r), [['held', 15], ['open', 15]]);
    assert.equal(r.body.totalRows, 4);
    assert.deepEqual((await s.block({ ...byStatus, startRow: 10, endRow: 20 })).body.groups, []);
  });

  test('a boolean column groups false before true', async () => {
    assert.deepEqual(brief(await s.block({ groupColumns: ['active'] })), [[false, 25], [true, 25]]);
  });

  test('the innermost level returns leaf rows in the requested sort', async () => {
    const r = await s.block({ ...byStatus, groupKeys: ['held'], sortModel: [{ colKey: 'qty', direction: 'desc' }], endRow: 3 });
    assert.equal(r.body.groups, undefined);
    assert.equal(r.body.totalRows, 15);
    assert.deepEqual(r.body.rows.map((x) => x.key), ['r047', 'r044', 'r041']);
  });

  test('the null key selects empty cells', async () => {
    const r = await s.block({ ...byStatus, groupKeys: [null] });
    assert.deepEqual(r.body.rows.map((x) => x.key), ['r010', 'r020', 'r030', 'r040', 'r050']);
  });

  test('two levels', async () => {
    const two = { groupColumns: ['status', 'active'] };
    assert.deepEqual(brief(await s.block({ ...two, groupKeys: ['open'] })), [[false, 7], [true, 8]]);
    const leaf = await s.block({ ...two, groupKeys: ['open', true] });
    assert.equal(leaf.body.totalRows, 8);
    assert.deepEqual((await s.block({ ...two, groupKeys: ['nonesuch'] })).body.groups, []);
  });

  test('filters and quick search apply to the counts', async () => {
    const f = await s.block({ ...byStatus, filters: [{ colKey: 'active', operator: 'equals', value: true }] });
    assert.deepEqual(brief(f), [['closed', 9], ['held', 8], ['open', 8]]);
    assert.deepEqual(brief(await s.block({ ...byStatus, quickSearch: 'held' })), [['held', 15]]);
  });

  test('text groups are exact', async () => {
    const r = await s.block({ groupColumns: ['name'] });
    assert.equal(r.body.totalRows, 50);
  });

  test('aggregates', async () => {
    const r = await s.block({
      ...byStatus,
      aggregates: [{ colKey: 'qty', fn: 'sum' }, { colKey: 'amount', fn: 'max' }, { colKey: 'due', fn: 'count' }],
    });
    assert.deepEqual(r.body.groups[0].aggregates, { qty: 375, amount: 122.5, due: 15 });
    assert.deepEqual(r.body.groups[3].aggregates, { qty: 150, amount: 125, due: 5 });
    const b = await s.block({ ...byStatus, aggregates: [{ colKey: 'qty', fn: 'avg' }, { colKey: 'due', fn: 'min' }] });
    assert.deepEqual(b.body.groups[0].aggregates, { qty: 25, due: '2026-03-01' });
  });

  test('counts follow set and remove', async () => {
    await s.mutate([set('r001', 'status', 'open', 'closed')]);
    assert.deepEqual(brief(await s.block(byStatus)), [['closed', 14], ['held', 15], ['open', 16], [null, 5]]);
    await s.mutate([{ op: 'remove', key: 'r003' }]);
    assert.deepEqual(brief(await s.block(byStatus)), [['closed', 14], ['held', 15], ['open', 15], [null, 5]]);
  });

  test('bad paths and aggregates are refused', async () => {
    const bad = [
      { ...byStatus, groupKeys: ['open', true] },
      { ...byStatus, groupKeys: 'open' },
      { ...byStatus, groupKeys: [5] },
      { ...byStatus, groupKeys: [''] },
      { groupKeys: ['open'] },
      { ...byStatus, aggregates: [{ colKey: 'qty', fn: 'median' }] },
      { ...byStatus, aggregates: [{ colKey: 'name', fn: 'sum' }] },
      { ...byStatus, aggregates: [{ colKey: 'qty', fn: 'sum' }, { colKey: 'qty', fn: 'max' }] },
      { ...byStatus, aggregates: 'qty' },
    ];
    for (const req of bad) assert.equal((await s.block(req)).status, 400, JSON.stringify(req));
  });

  test('request values are bound, never joined into SQL', async () => {
    const r = await s.block({ ...byStatus, groupKeys: ["x' OR '1'='1"] });
    assert.equal(r.body.totalRows, 0);
    assert.equal((await s.block({ groupColumns: ['status; DROP TABLE t_cg_conformance'] })).status, 400);
  });
});

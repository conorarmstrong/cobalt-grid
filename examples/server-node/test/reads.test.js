import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { T, start } from './helpers.js';

const p3 = (i) => String(i).padStart(3, '0');
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => `r${p3(a + i)}`);
const where = (pred) => range(1, 50).filter((k) => pred(Number(k.slice(1))));

let s;
before(async () => {
  s = await start();
});
after(() => s.close());
beforeEach(() => s.reset());

describe('discovery', () => {
  test('orders takes client keys and tickets takes server keys', async () => {
    assert.equal((await s.info('orders')).keyMode, 'client');
    assert.equal((await s.info('tickets')).keyMode, 'server');
  });

  test('tableInfo describes the fixture', async () => {
    const seq = await s.reset();
    const r = await s.call('GET', `/tables/${T}`);
    assert.equal(r.status, 200);
    assert.equal(r.body.protocol, 1);
    assert.equal(r.body.keyMode, 'both');
    assert.equal(r.body.seq, seq);
    assert.deepEqual(
      r.body.columns.map((c) => [c.key, c.type, c.editable, c.searchable]),
      [
        ['name', 'text', true, true],
        ['qty', 'number', true, false],
        ['amount', 'number', true, false],
        ['active', 'boolean', true, false],
        ['due', 'date', true, false],
        ['status', 'text', true, true],
        ['code', 'text', false, true],
      ],
    );
    assert.ok(r.body.limits.maxBlockSize >= 100 && r.body.limits.maxOperations >= 100 && r.body.limits.maxChanges >= 100);
    assert.ok(r.body.limits.maxWait >= 0 && r.body.limits.maxWait <= 30);
    assert.deepEqual(Object.keys(r.body.features).sort(), ['grouping', 'longPoll', 'pivot', 'pivotFilters', 'pivotGrandTotal', 'pivotSubtotals', 'presence', 'regex', 'sse', 'viewport', 'websocket']);
  });

  test('errors and headers', async () => {
    assert.equal((await s.call('GET', '/tables/no_such_table')).body.code, 'not_found');
    assert.equal((await s.call('GET', '/tables/no_such_table')).status, 404);
    const v = await s.call('GET', `/tables/${T}`, undefined, { 'Cobalt-Protocol': '2' });
    assert.equal(v.status, 400);
    assert.equal(v.body.code, 'unsupported_version');
    const noHeader = await fetch(`${s.base}/tables/${T}`);
    assert.equal(noHeader.status, 200);
    assert.equal(noHeader.headers.get('cache-control'), 'no-store');
    assert.match(noHeader.headers.get('content-type'), /^application\/json/);
    const text = await s.call('POST', `/tables/${T}/blocks`, '{}', { 'Content-Type': 'text/plain' });
    assert.equal(text.status, 415);
    assert.equal(text.body.code, 'bad_request');
    assert.equal(text.headers.get('cache-control'), 'no-store');
    const wrongMethod = await s.call('GET', `/tables/${T}/blocks`);
    assert.equal(wrongMethod.status, 405);
    assert.equal(wrongMethod.headers.get('allow'), 'POST');
  });
});

describe('blocks', () => {
  test('first block holds the seed rows', async () => {
    const seq = await s.reset();
    const r = await s.block({ startRow: 0, endRow: 10 });
    assert.equal(r.body.totalRows, 50);
    assert.equal(r.body.seq, seq);
    assert.deepEqual(r.body.rows.map((x) => x.key), range(1, 10));
    assert.ok(r.body.rows.every((x) => x.version === 1));
    assert.deepEqual(r.body.rows[9].values, {
      name: 'ROW 010',
      qty: 10,
      amount: 25,
      active: false,
      due: '2026-03-10',
      status: null,
      code: 'C-010',
    });
    assert.deepEqual(r.body.rows[0].values.name, 'Row 001');
    assert.equal(r.body.rows[0].values.active, true);
  });

  test('edges of the range', async () => {
    assert.deepEqual(await s.keys({ startRow: 45, endRow: 55 }), range(46, 50));
    const past = await s.block({ startRow: 60, endRow: 70 });
    assert.deepEqual(past.body.rows, []);
    assert.equal(past.body.totalRows, 50);
  });

  test('bad ranges and bodies', async () => {
    for (const req of [{ startRow: 5, endRow: 5 }, { startRow: -1, endRow: 5 }, { startRow: 0, endRow: 5.5 }, { type: 'nope' }, { table: 'other' }]) {
      const r = await s.block(req);
      assert.equal(r.status, 400, JSON.stringify(req));
      assert.equal(r.body.code, 'bad_request');
    }
    const { limits } = await s.info();
    const big = await s.block({ startRow: 0, endRow: limits.maxBlockSize + 1 });
    assert.equal(big.status, 413);
    assert.equal(big.body.code, 'too_large');
    assert.equal((await s.call('POST', `/tables/${T}/blocks`, '{not json')).status, 400);
  });
});

describe('sorting', () => {
  test('single and multiple keys', async () => {
    assert.deepEqual(await s.keys({ endRow: 3, sortModel: [{ colKey: 'qty', direction: 'desc' }] }), ['r050', 'r049', 'r048']);
    assert.deepEqual(await s.keys({ sortModel: [{ colKey: 'name', direction: 'asc' }] }), range(1, 50));
    const asc = await s.keys({ sortModel: [{ colKey: 'status', direction: 'asc' }] });
    assert.deepEqual(asc.slice(-5), ['r010', 'r020', 'r030', 'r040', 'r050']);
    const first = await s.keys({ sortModel: [{ colKey: 'status', direction: 'asc', nullsPosition: 'first' }] });
    assert.deepEqual(first.slice(0, 5), ['r010', 'r020', 'r030', 'r040', 'r050']);
    const desc = await s.keys({ sortModel: [{ colKey: 'status', direction: 'desc' }] });
    assert.deepEqual(desc.slice(0, 3), ['r003', 'r006', 'r009']);
    assert.deepEqual(desc.slice(-5), ['r010', 'r020', 'r030', 'r040', 'r050']);
    const two = await s.keys({
      sortModel: [
        { colKey: 'status', direction: 'asc' },
        { colKey: 'qty', direction: 'desc' },
      ],
    });
    assert.deepEqual(two.slice(0, 5), ['r049', 'r046', 'r043', 'r037', 'r034']);
  });

  test('blocks of a sorted read do not repeat or skip', async () => {
    const sortModel = [{ colKey: 'active', direction: 'asc' }];
    const whole = await s.keys({ sortModel });
    const a = await s.keys({ sortModel, startRow: 0, endRow: 25 });
    const b = await s.keys({ sortModel, startRow: 25, endRow: 50 });
    assert.deepEqual([...a, ...b], whole);
    assert.equal(new Set(whole).size, 50);
  });
});

describe('filters', () => {
  const cases = [
    ['name contains "row 01"', { colKey: 'name', operator: 'contains', value: 'row 01' }, range(10, 19)],
    ['name contains case sensitive', { colKey: 'name', operator: 'contains', value: 'ROW 01', caseSensitive: true }, ['r010', 'r015']],
    ['status notContains "o"', { colKey: 'status', operator: 'notContains', value: 'o' }, where((i) => i % 10 !== 0 && i % 3 === 2)],
    ['status equals OPEN', { colKey: 'status', operator: 'equals', value: 'OPEN' }, where((i) => i % 10 !== 0 && i % 3 === 0)],
    ['status equals OPEN case sensitive', { colKey: 'status', operator: 'equals', value: 'OPEN', caseSensitive: true }, []],
    ['status notEquals open', { colKey: 'status', operator: 'notEquals', value: 'open' }, where((i) => i % 10 !== 0 && i % 3 !== 0)],
    ['name startsWith', { colKey: 'name', operator: 'startsWith', value: 'row 00' }, range(1, 9)],
    ['name endsWith 5', { colKey: 'name', operator: 'endsWith', value: '5' }, ['r005', 'r015', 'r025', 'r035', 'r045']],
    ['qty gt 45', { colKey: 'qty', operator: 'gt', value: 45 }, range(46, 50)],
    ['qty gte 45', { colKey: 'qty', operator: 'gte', value: 45 }, range(45, 50)],
    ['qty lt 3', { colKey: 'qty', operator: 'lt', value: 3 }, ['r001', 'r002']],
    ['qty lte 3', { colKey: 'qty', operator: 'lte', value: 3 }, range(1, 3)],
    ['qty between', { colKey: 'qty', operator: 'between', value: 10, valueTo: 20 }, range(10, 20)],
    ['qty between reversed', { colKey: 'qty', operator: 'between', value: 20, valueTo: 10 }, range(10, 20)],
    ['due between', { colKey: 'due', operator: 'between', value: '2026-03-01', valueTo: '2026-03-03' }, ['r001', 'r002', 'r003', 'r029', 'r030', 'r031']],
    ['due gt', { colKey: 'due', operator: 'gt', value: '2026-03-27' }, ['r028']],
    ['name gt', { colKey: 'name', operator: 'gt', value: 'row 045' }, range(46, 50)],
    ['amount equals 25', { colKey: 'amount', operator: 'equals', value: 25 }, ['r010']],
    ['active equals true', { colKey: 'active', operator: 'equals', value: true }, where((i) => i % 2 === 1)],
    ['status in held and null', { colKey: 'status', operator: 'in', value: ['held', null] }, where((i) => i % 10 === 0 || i % 3 === 2)],
    ['status notIn held', { colKey: 'status', operator: 'notIn', value: ['held'] }, where((i) => i % 10 === 0 || i % 3 !== 2)],
    ['status in empty', { colKey: 'status', operator: 'in', value: [] }, []],
    ['status notIn empty', { colKey: 'status', operator: 'notIn', value: [] }, range(1, 50)],
    ['status notIn null', { colKey: 'status', operator: 'notIn', value: [null] }, where((i) => i % 10 !== 0)],
    ['status isEmpty', { colKey: 'status', operator: 'isEmpty' }, ['r010', 'r020', 'r030', 'r040', 'r050']],
    ['status isNotEmpty', { colKey: 'status', operator: 'isNotEmpty' }, where((i) => i % 10 !== 0)],
  ];
  for (const [name, filter, expected] of cases) {
    test(name, async () => {
      const r = await s.block({ filters: [filter] });
      assert.equal(r.status, 200);
      assert.deepEqual(r.body.rows.map((x) => x.key), expected);
      assert.equal(r.body.totalRows, expected.length);
    });
  }

  test('filters are ANDed', async () => {
    const keys = await s.keys({
      filters: [
        { colKey: 'status', operator: 'equals', value: 'held' },
        { colKey: 'qty', operator: 'lt', value: 20 },
      ],
    });
    assert.deepEqual(keys, ['r002', 'r005', 'r008', 'r011', 'r014', 'r017']);
  });

  test('values with LIKE characters match themselves only', async () => {
    const r = await s.mutate([{ op: 'add', key: 'p1', values: { name: '100%_done' } }, { op: 'add', key: 'p2', values: { name: '100 x done' } }]);
    assert.equal(r.status, 200);
    const keys = await s.keys({ filters: [{ colKey: 'name', operator: 'contains', value: '%_' }] });
    assert.deepEqual(keys, ['p1']);
  });

  test('bad filters are refused', async () => {
    const bad = [
      { colKey: 'nope', operator: 'equals', value: 1 },
      { colKey: 'qty', operator: 'nope', value: 1 },
      { colKey: 'qty', operator: 'contains', value: '1' },
      { colKey: 'name', operator: 'between', value: 'a', valueTo: 'b' },
      { colKey: 'qty', operator: 'equals', value: '10' },
      { colKey: 'name', operator: 'regex', value: '^row' },
      { colKey: 'due', operator: 'equals', value: '2026-02-30' },
      { colKey: 'qty', operator: 'in', value: 5 },
      { colKey: 'name', operator: 'equals', value: null },
      { colKey: 'name', operator: 'equals', value: 'x', caseSensitive: 'yes' },
    ];
    for (const filter of bad) {
      const r = await s.block({ filters: [filter] });
      assert.equal(r.status, 400, JSON.stringify(filter));
      assert.equal(r.body.code, 'bad_request');
    }
    assert.equal((await s.block({ sortModel: [{ colKey: 'nope', direction: 'asc' }] })).status, 400);
    assert.equal((await s.block({ sortModel: [{ colKey: 'qty', direction: 'up' }] })).status, 400);
  });

  test('a hostile column key never reaches SQL', async () => {
    const r = await s.block({ filters: [{ colKey: "name; DROP TABLE t_cg_conformance; --", operator: 'equals', value: 'x' }] });
    assert.equal(r.status, 400);
    assert.equal((await s.block({ filters: [{ colKey: 'name', operator: 'equals', value: "x'; DROP TABLE t_cg_conformance; --" }] })).body.totalRows, 0);
    assert.equal((await s.block({})).body.totalRows, 50);
  });
});

describe('quick search and groups', () => {
  test('quick search', async () => {
    assert.deepEqual(await s.keys({ quickSearch: 'row 01 held' }), ['r011', 'r014', 'r017']);
    assert.equal((await s.keys({ quickSearch: '  HELD  ' })).length, 15);
    assert.deepEqual(await s.keys({ quickSearch: 'c-04' }), range(40, 49));
    assert.equal((await s.keys({ quickSearch: '   ' })).length, 50);
    assert.deepEqual(await s.keys({ quickSearch: "%' OR 1=1 --" }), []);
  });

  test('groupColumns names must be known columns', async () => {
    assert.equal((await s.block({ groupColumns: ['nope'] })).status, 400);
  });
});

describe('demo page', () => {
  test('serves files from the public folder and refuses paths outside it', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'cg-public-'));
    writeFileSync(join(dir, 'index.html'), '<title>Two grids</title>');
    writeFileSync(join(dir, 'app.js'), 'export {};');
    const page = await start({ publicDir: dir });
    try {
      const home = await fetch(`${page.base}/`);
      assert.equal(home.status, 200);
      assert.match(await home.text(), /Two grids/);
      assert.equal((await fetch(`${page.base}/app.js`)).status, 200);
      assert.equal((await fetch(`${page.base}/..%2Fpackage.json`)).status, 404);
      assert.equal((await fetch(`${page.base}/missing.js`)).status, 404);
    } finally {
      await page.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('says so when the page has not been built', async () => {
    const page = await start({ publicDir: join(tmpdir(), 'cg-no-such-folder') });
    try {
      const home = await fetch(`${page.base}/`);
      assert.equal(home.status, 404);
      assert.match(await home.text(), /demo:build/);
    } finally {
      await page.close();
    }
  });
});

describe('demo table', () => {
  test('quick search reaches a number column', async () => {
    const r = await s.block({ endRow: 5, quickSearch: 'sensor' }, 'orders');
    assert.equal(r.status, 200);
    assert.ok(r.body.totalRows > 0);
    assert.ok(r.body.rows.every((x) => x.values.product === 'Sensor'));
    const byQty = await s.block({ filters: [{ colKey: 'qty', operator: 'equals', value: 8 }], quickSearch: '8' }, 'orders');
    assert.ok(byQty.body.totalRows > 0);
  });
});

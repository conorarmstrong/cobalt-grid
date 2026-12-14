// Conformance checklist from docs/PROTOCOL.md, "Checklist". One test per number.
// Only the baseline HTTP polling binding is used. Tests 84 to 92 are optional presence checks. Tests 93 to 102 are optional viewport checks. Tests 103 to 120 are optional pivot checks; 113 to 115 also need `features.pivotGrandTotal` and `features.pivotFilters`.

import { isDeepStrictEqual } from 'node:util';
import { TABLE, COLUMNS, COLUMN_KEYS, seedValues, range, where } from './fixture.mjs';

// ---------- assertions ----------

const show = (v) => JSON.stringify(v);

function fail(msg) {
  throw new Error(msg);
}

function ok(cond, label) {
  if (!cond) fail(label);
}

function eq(actual, expected, label) {
  if (!isDeepStrictEqual(actual, expected)) {
    fail(`${label}: expected ${show(expected)}, got ${show(actual)}`);
  }
}

/** Every key in `expected` must match in `actual`. Extra keys in `actual` are allowed. */
function subset(actual, expected, label) {
  if (actual === null || typeof actual !== 'object') fail(`${label}: expected an object, got ${show(actual)}`);
  for (const [k, v] of Object.entries(expected)) {
    if (!isDeepStrictEqual(actual[k], v)) {
      fail(`${label}.${k}: expected ${show(v)}, got ${show(actual[k])}`);
    }
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- context ----------

let clientCounter = 0;

function makeContext({ base, headers, log, timeoutMs }) {
  const ctx = {
    S: 0,
    clientId: '',
    nextMid: 0,
    newClient() {
      clientCounter += 1;
      ctx.clientId = `kit-${process.pid}-${Date.now().toString(36)}-${clientCounter}`;
      ctx.nextMid = 0;
    },
    mid() {
      ctx.nextMid += 1;
      return String(ctx.nextMid);
    },

    async http(method, path, opts = {}) {
      const h = { Accept: 'application/json', ...headers };
      if (opts.protocol !== null) h['Cobalt-Protocol'] = opts.protocol ?? '1';
      let body;
      if (opts.raw !== undefined) {
        body = opts.raw;
        h['Content-Type'] = opts.contentType ?? 'application/json';
      } else if (opts.json !== undefined) {
        body = JSON.stringify(opts.json);
        h['Content-Type'] = opts.contentType ?? 'application/json';
      }
      Object.assign(h, opts.headers);
      const res = await fetch(base + path, {
        method,
        headers: h,
        body,
        signal: AbortSignal.timeout(opts.timeoutMs ?? timeoutMs),
      });
      const text = await res.text();
      let json = null;
      try {
        json = JSON.parse(text);
      } catch {
        // leave json as null
      }
      const out = { status: res.status, headers: res.headers, text, json };
      log.push({ method, path, status: out.status, contentType: res.headers.get('content-type'), cacheControl: res.headers.get('cache-control') });
      return out;
    },

    async reset() {
      const res = await ctx.http('POST', '/conformance/reset');
      eq(res.status, 200, 'reset status');
      eq(res.json?.type, 'resetDone', 'reset type');
      ok(Number.isSafeInteger(res.json.seq), 'reset seq is an integer');
      return res.json.seq;
    },

    async info() {
      const res = await ctx.http('GET', `/tables/${TABLE}`);
      eq(res.status, 200, 'tableInfo status');
      eq(res.json?.type, 'tableInfo', 'tableInfo type');
      return res.json;
    },

    blockBody(startRow, endRow, extra = {}) {
      return {
        type: 'blockRequest',
        table: TABLE,
        startRow,
        endRow,
        sortModel: [],
        filters: [],
        quickSearch: '',
        groupColumns: [],
        ...extra,
      };
    },

    block(startRow, endRow, extra = {}) {
      return ctx.http('POST', `/tables/${TABLE}/blocks`, { json: ctx.blockBody(startRow, endRow, extra) });
    },

    async blockOk(startRow, endRow, extra = {}) {
      const res = await ctx.block(startRow, endRow, extra);
      eq(res.status, 200, `block ${startRow}-${endRow} status`);
      eq(res.json?.type, 'blockResponse', 'blockResponse type');
      ok(Array.isArray(res.json.rows), 'rows is an array');
      return res.json;
    },

    async keys(startRow, endRow, extra = {}) {
      const b = await ctx.blockOk(startRow, endRow, extra);
      return b.rows.map((r) => r.key);
    },

    mutationBody(operations, o = {}) {
      return {
        type: 'mutation',
        table: TABLE,
        clientId: o.clientId ?? ctx.clientId,
        mutationId: o.mutationId ?? ctx.mid(),
        operations,
      };
    },

    mutate(operations, o = {}) {
      return ctx.http('POST', `/tables/${TABLE}/mutations`, { json: ctx.mutationBody(operations, o) });
    },

    async mutateOk(operations, o = {}) {
      const res = await ctx.mutate(operations, o);
      eq(res.status, 200, 'mutation status');
      eq(res.json?.type, 'mutationResult', 'mutationResult type');
      ok(Array.isArray(res.json.results), 'results is an array');
      eq(res.json.results.length, operations.length, 'results length');
      res.json.results.forEach((r, i) => eq(r.index, i, `results[${i}].index`));
      return res.json;
    },

    changes(query) {
      return ctx.http('GET', `/tables/${TABLE}/changes?${query}`);
    },

    async changesOk(query) {
      const res = await ctx.changes(query);
      eq(res.status, 200, 'changes status');
      return res.json;
    },
  };
  return ctx;
}

function expectError(res, status, code, label) {
  eq(res.status, status, `${label} status`);
  eq(res.json?.type, 'error', `${label} body type`);
  eq(res.json?.code, code, `${label} code`);
  ok(typeof res.json.message === 'string', `${label} message is a string`);
}

function expectApplied(result, label) {
  if (result?.status !== 'applied') fail(`${label}: expected applied, got ${show(result)}`);
}

function expectRejected(result, code, label) {
  if (result?.status !== 'rejected' || result.error?.code !== code) {
    fail(`${label}: expected rejected with ${code}, got ${show(result)}`);
  }
}

// ---------- operation builders ----------

const set = (key, column, value, before, baseVersion = 1) => ({ op: 'set', key, column, value, before, baseVersion });
const add = (key, values = {}, extra = {}) => ({ op: 'add', key, values, ...extra });

const nameSetR001 = () => set('r001', 'name', 'Alpha', 'Row 001', 1);

// ---------- tests ----------

export const tests = [];
const test = (n, name, fn) => tests.push({ n, name, fn });

// Fixture and discovery

test(1, 'reset returns resetDone for cg_conformance with an integer seq', async (c) => {
  const res = await c.http('POST', '/conformance/reset');
  eq(res.status, 200, 'status');
  eq(res.json?.type, 'resetDone', 'type');
  eq(res.json?.table, TABLE, 'table');
  ok(Number.isSafeInteger(res.json?.seq), 'seq is an integer');
});

test(2, 'tableInfo has protocol 1, keyMode both, seq S and the fixture columns', async (c) => {
  const info = await c.info();
  eq(info.protocol, 1, 'protocol');
  eq(info.table, TABLE, 'table');
  eq(info.keyMode, 'both', 'keyMode');
  eq(info.seq, c.S, 'seq');
  ok(Array.isArray(info.columns), 'columns is an array');
  const flags = ['key', 'type', 'nullable', 'editable', 'sortable', 'filterable', 'searchable'];
  const got = info.columns.map((col) => Object.fromEntries(flags.map((f) => [f, col[f]])));
  eq(got, COLUMNS, 'columns');
});

test(3, 'limits are at least the minimums and features has five booleans, and grouping when present', async (c) => {
  const { limits, features } = await c.info();
  for (const k of ['maxBlockSize', 'maxOperations', 'maxChanges']) {
    ok(Number.isSafeInteger(limits?.[k]) && limits[k] >= 100, `limits.${k} must be an integer of at least 100, got ${show(limits?.[k])}`);
  }
  ok(Number.isSafeInteger(limits.maxWait) && limits.maxWait >= 0 && limits.maxWait <= 30, `limits.maxWait must be 0 to 30, got ${show(limits.maxWait)}`);
  for (const k of ['longPoll', 'sse', 'websocket', 'presence', 'regex']) {
    eq(typeof features?.[k], 'boolean', `features.${k} type`);
  }
  if (features.grouping !== undefined) eq(typeof features.grouping, 'boolean', 'features.grouping type');
});

test(4, 'unknown table returns 404 not_found', async (c) => {
  expectError(await c.http('GET', '/tables/no_such_table'), 404, 'not_found', 'GET');
});

test(5, 'Cobalt-Protocol: 2 returns 400 unsupported_version', async (c) => {
  expectError(await c.http('GET', `/tables/${TABLE}`, { protocol: '2' }), 400, 'unsupported_version', 'GET');
});

test(6, 'a request without Cobalt-Protocol succeeds as version 1', async (c) => {
  const res = await c.http('GET', `/tables/${TABLE}`, { protocol: null });
  eq(res.status, 200, 'status');
  eq(res.json?.type, 'tableInfo', 'type');
});

// Test 7 reads the reply log, so the runner evaluates it after every other test.
test(7, 'every reply has Content-Type application/json and Cache-Control no-store', async (c, run) => {
  ok(run.log.length > 0, 'no replies were recorded');
  const bad = run.log.filter(
    (e) => !/^application\/json(\s*;\s*charset=utf-8)?$/i.test(e.contentType ?? '') || !/(^|,)\s*no-store\s*(,|$)/i.test(e.cacheControl ?? ''),
  );
  if (bad.length) {
    const e = bad[0];
    fail(`${bad.length} of ${run.log.length} replies failed, first: ${e.method} ${e.path} -> ${e.status}, Content-Type ${show(e.contentType)}, Cache-Control ${show(e.cacheControl)}`);
  }
});

test(8, 'POST /blocks with Content-Type text/plain returns 415', async (c) => {
  const res = await c.http('POST', `/tables/${TABLE}/blocks`, { raw: JSON.stringify(c.blockBody(0, 1)), contentType: 'text/plain' });
  eq(res.status, 415, 'status');
  eq(res.json?.type, 'error', 'body type');
  eq(res.json?.code, 'bad_request', 'code');
});

// Reading

test(9, 'block 0-10 returns the seed rows exactly', async (c) => {
  const b = await c.blockOk(0, 10);
  eq(b.totalRows, 50, 'totalRows');
  eq(b.seq, c.S, 'seq');
  eq(b.rows.map((r) => r.key), range(1, 10), 'keys');
  b.rows.forEach((r, k) => {
    eq(r.version, 1, `${r.key} version`);
    eq(Object.keys(r.values).sort(), [...COLUMN_KEYS].sort(), `${r.key} value keys`);
    eq(r.values, seedValues(k + 1), `${r.key} values`);
  });
});

test(10, 'block 45-55 returns r046 to r050 and totalRows 50', async (c) => {
  const b = await c.blockOk(45, 55);
  eq(b.rows.map((r) => r.key), range(46, 50), 'keys');
  eq(b.totalRows, 50, 'totalRows');
});

test(11, 'block 60-70 returns no rows and totalRows 50', async (c) => {
  const b = await c.blockOk(60, 70);
  eq(b.rows, [], 'rows');
  eq(b.totalRows, 50, 'totalRows');
});

test(12, 'bad row ranges return 400 bad_request', async (c) => {
  for (const [s, e] of [[5, 5], [10, 5], [-1, 10], [0, 5.5], [0.5, 5], [0, '10']]) {
    expectError(await c.block(s, e), 400, 'bad_request', `block ${show(s)} to ${show(e)}`);
  }
});

test(13, 'block of maxBlockSize + 1 rows returns 413 too_large', async (c) => {
  const { limits } = await c.info();
  expectError(await c.block(0, limits.maxBlockSize + 1), 413, 'too_large', 'oversize block');
  const b = await c.blockOk(0, limits.maxBlockSize);
  eq(b.rows.length, 50, 'a block of exactly maxBlockSize is allowed');
});

test(14, 'block body with a different table, or a missing or wrong type, returns 400', async (c) => {
  const path = `/tables/${TABLE}/blocks`;
  const good = c.blockBody(0, 5);
  expectError(await c.http('POST', path, { json: { ...good, table: 'other_table' } }), 400, 'bad_request', 'table mismatch');
  const { type: _type, ...noType } = good;
  expectError(await c.http('POST', path, { json: noType }), 400, 'bad_request', 'missing type');
  expectError(await c.http('POST', path, { json: { ...good, type: 'mutation' } }), 400, 'bad_request', 'wrong type');
});

test(15, 'sort qty desc gives r050, r049, r048', async (c) => {
  eq(await c.keys(0, 3, { sortModel: [{ colKey: 'qty', direction: 'desc' }] }), ['r050', 'r049', 'r048'], 'keys');
});

test(16, 'sort name asc is case-insensitive and gives r001 to r050', async (c) => {
  eq(await c.keys(0, 50, { sortModel: [{ colKey: 'name', direction: 'asc' }] }), range(1, 50), 'keys');
});

const NULL_STATUS = ['r010', 'r020', 'r030', 'r040', 'r050'];

test(17, 'sort status asc puts empty cells last, in natural order', async (c) => {
  const keys = await c.keys(0, 50, { sortModel: [{ colKey: 'status', direction: 'asc' }] });
  eq(keys.length, 50, 'key count');
  eq(keys.slice(-5), NULL_STATUS, 'last five');
});

test(18, 'sort status asc with nullsPosition first puts empty cells first', async (c) => {
  const keys = await c.keys(0, 50, { sortModel: [{ colKey: 'status', direction: 'asc', nullsPosition: 'first' }] });
  eq(keys.slice(0, 5), NULL_STATUS, 'first five');
});

test(19, 'sort status desc starts r003, r006, r009 and still ends with empty cells', async (c) => {
  const keys = await c.keys(0, 50, { sortModel: [{ colKey: 'status', direction: 'desc' }] });
  eq(keys.slice(0, 3), ['r003', 'r006', 'r009'], 'first three');
  eq(keys.slice(-5), NULL_STATUS, 'last five');
});

test(20, 'sort status asc then qty desc starts r049, r046, r043, r037, r034', async (c) => {
  const keys = await c.keys(0, 50, {
    sortModel: [
      { colKey: 'status', direction: 'asc' },
      { colKey: 'qty', direction: 'desc' },
    ],
  });
  eq(keys.slice(0, 5), ['r049', 'r046', 'r043', 'r037', 'r034'], 'first five');
});

test(21, 'sorted pages 0-25 and 25-50 together equal block 0-50', async (c) => {
  const sortModel = [{ colKey: 'active', direction: 'asc' }];
  const whole = await c.keys(0, 50, { sortModel });
  const joined = [...(await c.keys(0, 25, { sortModel })), ...(await c.keys(25, 50, { sortModel }))];
  eq(new Set(joined).size, 50, 'distinct keys across pages');
  eq(joined, whole, 'paged order');
  eq(whole.slice(0, 25), where((i) => i % 2 === 0), 'false rows first, natural order');
});

const hasStatus = (s) => (i) => i % 10 !== 0 && ['open', 'closed', 'held'][i % 3] === s;
const f = (colKey, operator, extra = {}) => ({ colKey, operator, ...extra });

const FILTER_CASES = [
  ['name contains "row 01"', [f('name', 'contains', { value: 'row 01' })], range(10, 19)],
  ['name contains "ROW 01" case sensitive', [f('name', 'contains', { value: 'ROW 01', caseSensitive: true })], ['r010', 'r015']],
  ['status notContains "o"', [f('status', 'notContains', { value: 'o' })], where(hasStatus('held'))],
  ['status equals "OPEN"', [f('status', 'equals', { value: 'OPEN' })], where(hasStatus('open'))],
  ['status equals "OPEN" case sensitive', [f('status', 'equals', { value: 'OPEN', caseSensitive: true })], []],
  ['status notEquals "open"', [f('status', 'notEquals', { value: 'open' })], where((i) => hasStatus('closed')(i) || hasStatus('held')(i))],
  ['name startsWith "row 00"', [f('name', 'startsWith', { value: 'row 00' })], range(1, 9)],
  ['name endsWith "5"', [f('name', 'endsWith', { value: '5' })], ['r005', 'r015', 'r025', 'r035', 'r045']],
  ['qty gt 45', [f('qty', 'gt', { value: 45 })], range(46, 50)],
  ['qty gte 45', [f('qty', 'gte', { value: 45 })], range(45, 50)],
  ['qty lt 3', [f('qty', 'lt', { value: 3 })], ['r001', 'r002']],
  ['qty lte 3', [f('qty', 'lte', { value: 3 })], range(1, 3)],
  ['qty between 10 and 20', [f('qty', 'between', { value: 10, valueTo: 20 })], range(10, 20)],
  ['qty between 20 and 10', [f('qty', 'between', { value: 20, valueTo: 10 })], range(10, 20)],
  ['due between 2026-03-01 and 2026-03-03', [f('due', 'between', { value: '2026-03-01', valueTo: '2026-03-03' })], ['r001', 'r002', 'r003', 'r029', 'r030', 'r031']],
  ['due gt 2026-03-27', [f('due', 'gt', { value: '2026-03-27' })], ['r028']],
  ['name gt "row 045"', [f('name', 'gt', { value: 'row 045' })], range(46, 50)],
  ['amount equals 25', [f('amount', 'equals', { value: 25 })], ['r010']],
  ['active equals true', [f('active', 'equals', { value: true })], where((i) => i % 2 === 1)],
  ['status in ["held", null]', [f('status', 'in', { value: ['held', null] })], where((i) => hasStatus('held')(i) || i % 10 === 0)],
  ['status notIn ["held"]', [f('status', 'notIn', { value: ['held'] })], where((i) => !hasStatus('held')(i))],
  ['status in []', [f('status', 'in', { value: [] })], []],
  ['status isEmpty', [f('status', 'isEmpty')], NULL_STATUS],
  ['status isNotEmpty', [f('status', 'isNotEmpty')], where((i) => i % 10 !== 0)],
  ['status equals "held" and qty lt 20', [f('status', 'equals', { value: 'held' }), f('qty', 'lt', { value: 20 })], ['r002', 'r005', 'r008', 'r011', 'r014', 'r017']],
];

test(22, 'every filter in the checklist table returns exactly the listed keys', async (c) => {
  const failures = [];
  for (const [label, filters, expected] of FILTER_CASES) {
    try {
      const b = await c.blockOk(0, 50, { filters });
      eq(b.rows.map((r) => r.key), expected, 'keys');
      eq(b.totalRows, expected.length, 'totalRows');
    } catch (e) {
      failures.push(`[${label}] ${e.message}`);
    }
  }
  if (failures.length) fail(`${failures.length} of ${FILTER_CASES.length} filters failed: ${failures.join(' | ')}`);
});

test(23, 'quick search follows the token rules', async (c) => {
  eq(await c.keys(0, 50, { quickSearch: 'row 01 held' }), ['r011', 'r014', 'r017'], '"row 01 held"');
  eq(await c.keys(0, 50, { quickSearch: '  HELD  ' }), where(hasStatus('held')), '"  HELD  "');
  eq(await c.keys(0, 50, { quickSearch: 'c-04' }), range(40, 49), '"c-04"');
  eq(await c.keys(0, 50, { quickSearch: '   ' }), range(1, 50), 'blank search');
});

test(24, 'an unknown group column returns 400, and a server without grouping refuses grouped requests', async (c) => {
  expectError(await c.block(0, 50, { groupColumns: ['nope'] }), 400, 'bad_request', 'unknown group column');
  const { features } = await c.info();
  if (features.grouping === true) return;
  const cases = [
    ['groupColumns status', { groupColumns: ['status'] }],
    ['groupKeys with no groupColumns', { groupKeys: ['open'] }],
    ['aggregates', { aggregates: [{ colKey: 'qty', fn: 'sum' }] }],
  ];
  for (const [label, extra] of cases) expectError(await c.block(0, 50, extra), 400, 'bad_request', label);
});

test(25, 'unknown columns, unknown operators and bad operator or value types return 400', async (c) => {
  const cases = [
    ['sort on unknown column', { sortModel: [{ colKey: 'nope', direction: 'asc' }] }],
    ['filter on unknown column', { filters: [f('nope', 'equals', { value: 1 })] }],
    ['unknown operator', { filters: [f('qty', 'sounds_like', { value: 1 })] }],
    ['contains on qty', { filters: [f('qty', 'contains', { value: '1' })] }],
    ['between on name', { filters: [f('name', 'between', { value: 'a', valueTo: 'b' })] }],
    ['qty equals "10"', { filters: [f('qty', 'equals', { value: '10' })] }],
  ];
  const failures = [];
  for (const [label, extra] of cases) {
    try {
      expectError(await c.block(0, 10, extra), 400, 'bad_request', label);
    } catch (e) {
      failures.push(e.message);
    }
  }
  if (failures.length) fail(failures.join(' | '));
});

test(26, 'regex filter is refused, or works, as features.regex says', async (c) => {
  const { features } = await c.info();
  const filters = [f('name', 'regex', { value: '^row 0[12]' })];
  if (features.regex === false) {
    expectError(await c.block(0, 50, { filters }), 400, 'bad_request', 'regex filter');
  } else {
    const b = await c.blockOk(0, 50, { filters });
    eq(b.rows.map((r) => r.key), range(10, 29), 'keys');
  }
});

// Writing and results

test(27, 'a set on r001 name is applied and visible in a block and tableInfo', async (c) => {
  const m = await c.mutateOk([nameSetR001()]);
  eq(m.seq, c.S + 1, 'seq');
  subset(m.results[0], { index: 0, op: 'set', status: 'applied', key: 'r001', version: 2, value: 'Alpha' }, 'results[0]');
  const b = await c.blockOk(0, 1);
  eq(b.rows[0].values.name, 'Alpha', 'name');
  eq(b.rows[0].version, 2, 'version');
  eq(b.seq, c.S + 1, 'block seq');
  eq((await c.info()).seq, c.S + 1, 'tableInfo seq');
});

test(28, 'a set on a different field after a version bump is applied', async (c) => {
  await c.mutateOk([nameSetR001()]);
  const m = await c.mutateOk([set('r001', 'qty', 7, 1, 1)]);
  subset(m.results[0], { status: 'applied', version: 3 }, 'results[0]');
});

test(29, 'a set on the same field with a stale version is rejected with version_conflict', async (c) => {
  await c.mutateOk([nameSetR001()]);
  const m = await c.mutateOk([set('r001', 'name', 'Beta', 'Row 001', 1)]);
  const r = m.results[0];
  expectRejected(r, 'version_conflict', 'results[0]');
  eq(r.error.column, 'name', 'error.column');
  eq(r.current?.version, 2, 'current.version');
  eq(Object.keys(r.current?.values ?? {}).sort(), [...COLUMN_KEYS].sort(), 'current.values keys');
  eq(r.current.values.name, 'Alpha', 'current.values.name');
});

test(30, 'a set with a matching version and a stale before is applied', async (c) => {
  const m = await c.mutateOk([set('r010', 'name', 'Changed', 'not the real value', 1)]);
  expectApplied(m.results[0], 'results[0]');
});

test(31, 'a set on key zzz is rejected with unknown_row', async (c) => {
  const m = await c.mutateOk([set('zzz', 'name', 'x', null, 1)]);
  expectRejected(m.results[0], 'unknown_row', 'results[0]');
});

test(32, 'a set on code is rejected with forbidden', async (c) => {
  const m = await c.mutateOk([set('r001', 'code', 'X', 'C-001', 1)]);
  expectRejected(m.results[0], 'forbidden', 'results[0]');
});

test(33, 'a set on column nope is rejected with bad_request', async (c) => {
  const m = await c.mutateOk([set('r001', 'nope', 'x', null, 1)]);
  expectRejected(m.results[0], 'bad_request', 'results[0]');
});

test(34, 'invalid values are rejected with validation_failed', async (c) => {
  const ops = [
    set('r001', 'status', 'done', null),
    set('r001', 'qty', 1.5, 1),
    set('r001', 'qty', '3', 1),
    set('r001', 'due', '2026-02-30', '2026-03-01'),
    set('r001', 'name', 'x'.repeat(201), 'Row 001'),
  ];
  const m = await c.mutateOk(ops);
  m.results.forEach((r, i) => expectRejected(r, 'validation_failed', `results[${i}]`));
});

test(35, 'a mutation with every operation rejected returns seq null and no change', async (c) => {
  const m = await c.mutateOk([set('zzz', 'name', 'x', null), set('r001', 'code', 'x', 'C-001')]);
  eq(m.seq, null, 'seq');
  eq((await c.info()).seq, c.S, 'tableInfo seq');
  const ch = await c.changesOk(`since=${c.S}`);
  eq(ch.type, 'changes', 'changes type');
  eq(ch.events, [], 'events');
});

test(36, 'a valid set then an invalid set applies the first and records one entry', async (c) => {
  const m = await c.mutateOk([nameSetR001(), set('r002', 'status', 'done', null)]);
  eq(m.seq, c.S + 1, 'seq');
  expectApplied(m.results[0], 'results[0]');
  expectRejected(m.results[1], 'validation_failed', 'results[1]');
  const ch = await c.changesOk(`since=${c.S}`);
  eq(ch.events.length, 1, 'event count');
  eq(ch.events[0].seq, c.S + 1, 'event seq');
  eq(ch.events[0].entries.length, 1, 'entry count');
});

test(37, 'two sets on one row in one mutation get versions 2 and 3', async (c) => {
  // The second set has baseVersion 1 but the row is now at 2, so its `before` must hold the current value.
  const m = await c.mutateOk([set('r002', 'name', 'Two', 'Row 002', 1), set('r002', 'qty', 22, 2, 1)]);
  subset(m.results[0], { status: 'applied', version: 2 }, 'results[0]');
  subset(m.results[1], { status: 'applied', version: 3 }, 'results[1]');
});

test(38, 'an add with a client key is applied at the end with every column', async (c) => {
  const m = await c.mutateOk([add('k-1', { name: 'New' })]);
  const r = m.results[0];
  subset(r, { index: 0, op: 'add', status: 'applied', key: 'k-1', version: 1, afterKey: 'r050' }, 'results[0]');
  eq(r.values, { name: 'New', qty: null, amount: null, active: null, due: null, status: null, code: null }, 'values');
  const b = await c.blockOk(50, 51);
  eq(b.rows.map((x) => x.key), ['k-1'], 'keys');
  eq(b.totalRows, 51, 'totalRows');
});

test(39, 'an add with an existing key is rejected with duplicate_key', async (c) => {
  const m = await c.mutateOk([add('r005')]);
  expectRejected(m.results[0], 'duplicate_key', 'results[0]');
});

test(40, 'afterKey null, a key and an unknown key place the row as specified', async (c) => {
  let m = await c.mutateOk([add('a-first', {}, { afterKey: null })]);
  eq(m.results[0].afterKey, null, 'null hint afterKey');
  eq((await c.keys(0, 1))[0], 'a-first', 'first row');

  await c.reset();
  m = await c.mutateOk([add('a-mid', {}, { afterKey: 'r010' })]);
  eq(m.results[0].afterKey, 'r010', 'key hint afterKey');
  eq((await c.keys(0, 50))[10], 'a-mid', 'row at index 10');

  await c.reset();
  m = await c.mutateOk([add('a-last', {}, { afterKey: 'zzz' })]);
  eq(m.results[0].afterKey, 'r050', 'unknown hint afterKey');
  eq((await c.keys(50, 51))[0], 'a-last', 'last row');
});

test(41, 'a temporary add gets a real key that later operations in the mutation can use', async (c) => {
  const m = await c.mutateOk([add('tmp:a', {}, { temporary: true }), set('tmp:a', 'qty', 7, null, 1)]);
  const a = m.results[0];
  expectApplied(a, 'results[0]');
  ok(typeof a.key === 'string' && !a.key.startsWith('tmp:'), `real key must not start with tmp:, got ${show(a.key)}`);
  eq(a.tempKey, 'tmp:a', 'tempKey');
  expectApplied(m.results[1], 'results[1]');
  subset(m.results[1], { key: a.key, version: 2 }, 'results[1]');
  const ch = await c.changesOk(`since=${c.S}`);
  const entry = ch.events?.[0]?.entries?.[0];
  subset(entry, { kind: 'add', key: a.key, tempKey: 'tmp:a' }, 'add entry');
});

test(42, 'a bad temporary flag or key is rejected with bad_request', async (c) => {
  const m = await c.mutateOk([add('x1', {}, { temporary: true }), add('tmp:x', {}, { temporary: false })]);
  expectRejected(m.results[0], 'bad_request', 'temporary true, plain key');
  expectRejected(m.results[1], 'bad_request', 'temporary false, tmp: key');
});

test(43, 'a set on the temporary key of a rejected add fails with unknown_row', async (c) => {
  const m = await c.mutateOk([add('tmp:b', { status: 'bad' }, { temporary: true }), set('tmp:b', 'qty', 1, null, 1)]);
  expectRejected(m.results[0], 'validation_failed', 'results[0]');
  expectRejected(m.results[1], 'unknown_row', 'results[1]');
});

test(44, 'an add that gives code is rejected with forbidden', async (c) => {
  const m = await c.mutateOk([add('k-code', { code: 'X' })]);
  expectRejected(m.results[0], 'forbidden', 'results[0]');
});

test(45, 'a remove deletes the row and a second remove is rejected with unknown_row', async (c) => {
  const m = await c.mutateOk([{ op: 'remove', key: 'r003' }]);
  expectApplied(m.results[0], 'results[0]');
  const b = await c.blockOk(0, 50);
  eq(b.totalRows, 49, 'totalRows');
  ok(!b.rows.some((r) => r.key === 'r003'), 'r003 is gone');
  const again = await c.mutateOk([{ op: 'remove', key: 'r003' }]);
  expectRejected(again.results[0], 'unknown_row', 'second remove');
});

test(46, 'a remove checks baseVersion', async (c) => {
  const bad = await c.mutateOk([{ op: 'remove', key: 'r004', baseVersion: 2 }]);
  expectRejected(bad.results[0], 'version_conflict', 'baseVersion 2');
  const good = await c.mutateOk([{ op: 'remove', key: 'r004', baseVersion: 1 }]);
  expectApplied(good.results[0], 'baseVersion 1');
});

test(47, 'a move changes natural order and bumps the version', async (c) => {
  const m = await c.mutateOk([{ op: 'move', key: 'r050', afterKey: null }]);
  subset(m.results[0], { op: 'move', status: 'applied', version: 2, afterKey: null }, 'results[0]');
  eq(await c.keys(0, 1), ['r050'], 'first row');
  const m2 = await c.mutateOk([{ op: 'move', key: 'r001', afterKey: 'r005' }]);
  expectApplied(m2.results[0], 'second move');
  eq(m2.results[0].afterKey, 'r005', 'second move afterKey');
  const keys = await c.keys(0, 50);
  eq(keys[keys.indexOf('r005') + 1], 'r001', 'row after r005');
});

test(48, 'bad moves are rejected with the right codes', async (c) => {
  const m = await c.mutateOk([
    { op: 'move', key: 'r001', afterKey: 'r001' },
    { op: 'move', key: 'r001', afterKey: 'zzz' },
    { op: 'move', key: 'r006', afterKey: null, baseVersion: 9 },
  ]);
  expectRejected(m.results[0], 'bad_request', 'afterKey is own key');
  expectRejected(m.results[1], 'unknown_row', 'afterKey unknown');
  expectRejected(m.results[2], 'version_conflict', 'baseVersion 9');
});

test(49, 'malformed envelopes return 400 bad_request and apply nothing', async (c) => {
  const op = [nameSetR001()];
  const good = c.mutationBody(op);
  const { mutationId: _mutationId, ...noMid } = good;
  const bodies = [
    ['no mutationId', noMid],
    ['empty operations', { ...good, operations: [] }],
    ['operations not an array', { ...good, operations: 'nope' }],
    ['bad clientId', { ...good, clientId: 'bad id!' }],
  ];
  for (const [label, json] of bodies) {
    expectError(await c.http('POST', `/tables/${TABLE}/mutations`, { json }), 400, 'bad_request', label);
  }
  eq((await c.info()).seq, c.S, 'tableInfo seq');
  eq((await c.blockOk(0, 1)).rows[0].values.name, 'Row 001', 'r001 name');
});

test(50, 'maxOperations + 1 operations returns 413 too_large and applies nothing', async (c) => {
  const { limits } = await c.info();
  const ops = Array.from({ length: limits.maxOperations + 1 }, () => nameSetR001());
  expectError(await c.mutate(ops), 413, 'too_large', 'oversize mutation');
  eq((await c.info()).seq, c.S, 'tableInfo seq');
  eq((await c.blockOk(0, 1)).rows[0].values.name, 'Row 001', 'r001 name');
});

// Idempotent replay

test(51, 'replaying the mutation of test 38 returns the original result and applies nothing', async (c) => {
  const body = c.mutationBody([add('k-1', { name: 'New' })]);
  const path = `/tables/${TABLE}/mutations`;
  const first = await c.http('POST', path, { json: body });
  eq(first.status, 200, 'first status');
  expectApplied(first.json.results[0], 'first result');
  const second = await c.http('POST', path, { json: body });
  eq(second.status, 200, 'replay status');
  eq(second.json, first.json, 'replayed body');
  expectApplied(second.json.results[0], 'replayed result');
  eq((await c.info()).seq, c.S + 1, 'tableInfo seq');
  const b = await c.blockOk(0, 60);
  eq(b.rows.filter((r) => r.key === 'k-1').length, 1, 'copies of k-1');
});

test(52, 'replaying an all-rejected mutation returns the same results and seq null', async (c) => {
  const body = c.mutationBody([set('zzz', 'name', 'x', null)]);
  const path = `/tables/${TABLE}/mutations`;
  const first = await c.http('POST', path, { json: body });
  eq(first.json?.seq, null, 'first seq');
  const second = await c.http('POST', path, { json: body });
  eq(second.status, 200, 'replay status');
  eq(second.json, first.json, 'replayed body');
  eq(second.json.seq, null, 'replayed seq');
});

test(53, 'the same mutation id with different operations returns the original and applies nothing', async (c) => {
  const path = `/tables/${TABLE}/mutations`;
  const mutationId = c.mid();
  const first = await c.http('POST', path, { json: c.mutationBody([nameSetR001()], { mutationId }) });
  eq(first.status, 200, 'first status');
  const other = await c.http('POST', path, { json: c.mutationBody([set('r002', 'name', 'Two', 'Row 002', 1)], { mutationId }) });
  eq(other.status, 200, 'second status');
  eq(other.json, first.json, 'second body');
  eq((await c.blockOk(1, 2)).rows[0].values.name, 'Row 002', 'r002 name');
  eq((await c.info()).seq, c.S + 1, 'tableInfo seq');
});

test(54, 'the same mutation id from a different client id is a new mutation', async (c) => {
  const mutationId = 'shared-1';
  const a = await c.mutateOk([nameSetR001()], { clientId: c.clientId + '-a', mutationId });
  const b = await c.mutateOk([set('r002', 'name', 'Two', 'Row 002', 1)], { clientId: c.clientId + '-b', mutationId });
  expectApplied(a.results[0], 'client a');
  expectApplied(b.results[0], 'client b');
  eq(b.seq, c.S + 2, 'client b seq');
});

test(55, 'a mutation refused with 400 can be resent, corrected, with the same id', async (c) => {
  const mutationId = c.mid();
  const refused = await c.http('POST', `/tables/${TABLE}/mutations`, { json: c.mutationBody([], { mutationId }) });
  expectError(refused, 400, 'bad_request', 'empty operations');
  const m = await c.mutateOk([nameSetR001()], { mutationId });
  expectApplied(m.results[0], 'results[0]');
  eq(m.seq, c.S + 1, 'seq');
});

// Changes and resync

test(56, 'changes since S returns the one event for test 27', async (c) => {
  const mutationId = c.mid();
  await c.mutateOk([nameSetR001()], { mutationId });
  const ch = await c.changesOk(`since=${c.S}`);
  subset(ch, { type: 'changes', since: c.S, seq: c.S + 1, hasMore: false }, 'changes');
  eq(ch.events.length, 1, 'event count');
  subset(ch.events[0], { type: 'change', seq: c.S + 1, clientId: c.clientId, mutationId }, 'event');
  eq(ch.events[0].entries, [{ kind: 'update', key: 'r001', version: 2, fields: { name: 'Alpha' } }], 'entries');
});

test(57, 'three mutations give three ordered events with matching entries', async (c) => {
  await c.mutateOk([nameSetR001()]);
  await c.mutateOk([add('k-1', { name: 'New' })]);
  await c.mutateOk([{ op: 'remove', key: 'r003' }, { op: 'move', key: 'r010', afterKey: null }]);
  const ch = await c.changesOk(`since=${c.S}`);
  eq(ch.events.map((e) => e.seq), [c.S + 1, c.S + 2, c.S + 3], 'event seqs');
  eq(ch.seq, c.S + 3, 'seq');
  eq(ch.events[0].entries, [{ kind: 'update', key: 'r001', version: 2, fields: { name: 'Alpha' } }], 'event 1 entries');
  const e2 = ch.events[1].entries;
  eq(e2.length, 1, 'event 2 entry count');
  subset(e2[0], { kind: 'add', key: 'k-1', version: 1, afterKey: 'r050' }, 'event 2 entry');
  eq(e2[0].values?.name, 'New', 'event 2 values.name');
  const e3 = ch.events[2].entries;
  eq(e3.length, 2, 'event 3 entry count');
  subset(e3[0], { kind: 'remove', key: 'r003' }, 'event 3 entry 0');
  subset(e3[1], { kind: 'move', key: 'r010', version: 2, afterKey: null }, 'event 3 entry 1');
});

test(58, 'limit=1 pages through events with hasMore', async (c) => {
  for (const key of ['r001', 'r002', 'r003']) {
    await c.mutateOk([set(key, 'qty', 100, null, 1)]);
  }
  const first = await c.changesOk(`since=${c.S}&limit=1`);
  eq(first.events.map((e) => e.seq), [c.S + 1], 'first page');
  eq(first.hasMore, true, 'first hasMore');
  const second = await c.changesOk(`since=${c.S + 1}&limit=1`);
  eq(second.events.map((e) => e.seq), [c.S + 2], 'second page');
});

test(59, 'changes since the current seq with wait=0 returns at once with no events', async (c) => {
  const started = Date.now();
  const ch = await c.changesOk(`since=${c.S}&wait=0`);
  ok(Date.now() - started < 2000, 'reply took 2 seconds or more');
  eq(ch.type, 'changes', 'type');
  eq(ch.events, [], 'events');
  eq(ch.seq, c.S, 'seq');
});

test(60, 'changes since seq + 1 returns reset with reason ahead', async (c) => {
  const ch = await c.changesOk(`since=${c.S + 1}`);
  subset(ch, { type: 'reset', reason: 'ahead', seq: c.S }, 'reset');
});

test(61, 'changes since a seq discarded by a fixture reset returns reset expired', async (c) => {
  await c.mutateOk([nameSetR001()]);
  const before = (await c.info()).seq;
  await c.reset();
  const ch = await c.changesOk(`since=${c.S}`);
  eq(ch.type, 'reset', 'type');
  eq(ch.reason, 'expired', 'reason');
  const after = (await c.info()).seq;
  eq(after, before + 1, 'seq after a reset');
  eq(ch.seq, after, 'reset seq');
});

test(62, 'bad since or limit returns 400 bad_request', async (c) => {
  for (const q of ['', 'since=-1', 'since=abc', `since=${c.S}&limit=0`]) {
    expectError(await c.changes(q), 400, 'bad_request', `query "${q}"`);
  }
});

test(63, 'long poll waits, then replies early when a change arrives', async (c) => {
  const { limits } = await c.info();
  if (limits.maxWait < 2) return 'skipped, maxWait is below 2';
  let started = Date.now();
  const idle = await c.changesOk(`since=${c.S}&wait=2`);
  let took = Date.now() - started;
  ok(took >= 1500 && took <= 5000, `idle wait took ${took} ms, expected 1500 to 5000`);
  eq(idle.events, [], 'idle events');

  started = Date.now();
  const pending = c.changesOk(`since=${c.S}&wait=2`);
  await sleep(300);
  await c.mutateOk([nameSetR001()]);
  const woken = await pending;
  took = Date.now() - started;
  ok(took < 1500, `woken wait took ${took} ms, expected an early reply`);
  eq(woken.events.map((e) => e.seq), [c.S + 1], 'woken events');
});

test(64, 'a block read after a mutation carries that mutation seq', async (c) => {
  const m = await c.mutateOk([nameSetR001()]);
  eq((await c.blockOk(0, 1)).seq, m.seq, 'block seq');
});

test(65, 'a fixture reset raises seq by exactly 1 and expires every earlier seq', async (c) => {
  const before = (await c.info()).seq;
  const res = await c.http('POST', '/conformance/reset');
  eq(res.status, 200, 'reset status');
  eq(res.json?.type, 'resetDone', 'reset type');
  eq(res.json?.seq, before + 1, 'resetDone.seq');
  eq((await c.info()).seq, before + 1, 'tableInfo seq');
  const stale = await c.changesOk(`since=${before}`);
  subset(stale, { type: 'reset', reason: 'expired', seq: before + 1 }, 'changes since the earlier seq');
  const current = await c.changesOk(`since=${before + 1}`);
  subset(current, { type: 'changes', seq: before + 1 }, 'changes since the new seq');
  eq(current.events, [], 'events since the new seq');
});

test(66, 'a removed key is retired until a fixture reset', async (c) => {
  expectApplied((await c.mutateOk([{ op: 'remove', key: 'r003' }])).results[0], 'remove');
  expectRejected((await c.mutateOk([add('r003')])).results[0], 'duplicate_key', 'add of the removed key');
  eq((await c.blockOk(0, 50)).totalRows, 49, 'totalRows after the refused add');
  await c.reset();
  const row = (await c.blockOk(2, 3)).rows[0];
  subset(row, { key: 'r003', version: 1 }, 'r003 after the reset');
  expectApplied((await c.mutateOk([add('k-1')])).results[0], 'add of k-1');
});

test(67, 'set, remove and move on an unknown tmp: key are rejected with unknown_row', async (c) => {
  const m = await c.mutateOk([
    set('tmp:zzz', 'qty', 1, null, 1),
    { op: 'remove', key: 'tmp:zzz' },
    { op: 'move', key: 'tmp:zzz', afterKey: null },
  ]);
  m.results.forEach((r, i) => expectRejected(r, 'unknown_row', `results[${i}]`));
  eq(m.seq, null, 'seq');
});

test(68, 'a long poll held across a fixture reset replies reset', async (c) => {
  const { limits } = await c.info();
  if (limits.maxWait < 2) return 'skipped, maxWait is below 2';
  const started = Date.now();
  const pending = c.changes(`since=${c.S}&wait=2`);
  await sleep(300);
  const resetSeq = await c.reset();
  const res = await pending;
  const took = Date.now() - started;
  eq(res.status, 200, 'status');
  subset(res.json, { type: 'reset', reason: 'expired', seq: resetSeq }, 'held reply');
  ok(took < 1500, `held reply took ${took} ms, expected an early reply`);
});

// Grouping. These run only when features.grouping is true.

const SKIP_GROUPING = 'skipped, features.grouping is not true';
const grouping = (fn) => async (c, run) => {
  if ((await c.info()).features.grouping !== true) return SKIP_GROUPING;
  return fn(c, run);
};

const byStatus = { groupColumns: ['status'] };
const brief = (b) => b.groups.map((g) => [g.key, g.count]);
const GROUPS_BY_STATUS = [['closed', 15], ['held', 15], ['open', 15], [null, 5]];

async function groupsOk(c, startRow, endRow, extra = {}) {
  const b = await c.blockOk(startRow, endRow, extra);
  eq(b.rows, [], 'rows at a group level');
  ok(Array.isArray(b.groups), `groups is an array, got ${show(b.groups)}`);
  return b;
}

/** Each case must return 400 bad_request. Failures are gathered into one message. */
async function expectAll400(c, cases) {
  const failures = [];
  for (const [label, extra] of cases) {
    try {
      expectError(await c.block(0, 10, extra), 400, 'bad_request', label);
    } catch (e) {
      failures.push(e.message);
    }
  }
  if (failures.length) fail(failures.join(' | '));
}

test(69, 'a group level returns groups with counts, in order, and no rows', grouping(async (c) => {
  const b = await groupsOk(c, 0, 10, byStatus);
  eq(b.totalRows, 4, 'totalRows');
  eq(b.seq, c.S, 'seq');
  eq(brief(b), GROUPS_BY_STATUS, 'groups');
  ok(b.groups.every((g) => !('aggregates' in g)), 'groups have no aggregates member');
}));

test(70, 'groups follow a sort on the group column, empty last by default', grouping(async (c) => {
  const desc = await groupsOk(c, 0, 10, { ...byStatus, sortModel: [{ colKey: 'status', direction: 'desc' }] });
  eq(desc.groups.map((g) => g.key), ['open', 'held', 'closed', null], 'status desc');
  const first = await groupsOk(c, 0, 10, { ...byStatus, sortModel: [{ colKey: 'status', direction: 'asc', nullsPosition: 'first' }] });
  eq(first.groups.map((g) => g.key), [null, 'closed', 'held', 'open'], 'status asc, nulls first');
  const other = await groupsOk(c, 0, 10, { ...byStatus, sortModel: [{ colKey: 'qty', direction: 'desc' }] });
  eq(brief(other), GROUPS_BY_STATUS, 'sort on qty');
}));

test(71, 'a group level is paged with startRow and endRow', grouping(async (c) => {
  const page = await groupsOk(c, 1, 3, byStatus);
  eq(brief(page), [['held', 15], ['open', 15]], 'groups 1 to 3');
  eq(page.totalRows, 4, 'totalRows');
  const past = await groupsOk(c, 10, 20, byStatus);
  eq(past.groups, [], 'groups past the end');
  eq(past.totalRows, 4, 'totalRows past the end');
}));

test(72, 'a boolean column groups false before true', grouping(async (c) => {
  eq(brief(await groupsOk(c, 0, 10, { groupColumns: ['active'] })), [[false, 25], [true, 25]], 'groups');
}));

test(73, 'the innermost level returns leaf rows with no groups member', grouping(async (c) => {
  const b = await c.blockOk(0, 50, { ...byStatus, groupKeys: ['held'] });
  ok(!('groups' in b), 'no groups member');
  eq(b.totalRows, 15, 'totalRows');
  eq(b.rows.map((r) => r.key), where(hasStatus('held')), 'keys');
  eq(Object.keys(b.rows[0]).sort(), ['key', 'values', 'version'], 'row members');
  eq(await c.keys(0, 3, { ...byStatus, groupKeys: ['held'], sortModel: [{ colKey: 'qty', direction: 'desc' }] }), ['r047', 'r044', 'r041'], 'sorted keys');
}));

test(74, 'the null group holds the rows with an empty group value', grouping(async (c) => {
  const b = await c.blockOk(0, 50, { ...byStatus, groupKeys: [null] });
  eq(b.totalRows, 5, 'totalRows');
  eq(b.rows.map((r) => r.key), ['r010', 'r020', 'r030', 'r040', 'r050'], 'keys');
}));

test(75, 'two group columns open one level at a time', grouping(async (c) => {
  const two = { groupColumns: ['status', 'active'] };
  eq(brief(await groupsOk(c, 0, 10, two)), GROUPS_BY_STATUS, 'level 0');
  eq(brief(await groupsOk(c, 0, 10, { ...two, groupKeys: ['open'] })), [[false, 7], [true, 8]], 'level 1');
  const leaf = await c.blockOk(0, 50, { ...two, groupKeys: ['open', true] });
  eq(leaf.totalRows, 8, 'leaf totalRows');
  eq(leaf.rows.map((r) => r.key), ['r003', 'r009', 'r015', 'r021', 'r027', 'r033', 'r039', 'r045'], 'leaf keys');
}));

test(76, 'filters apply at every level and empty groups are left out', grouping(async (c) => {
  const filters = [f('active', 'equals', { value: true })];
  const b = await groupsOk(c, 0, 10, { ...byStatus, filters });
  eq(brief(b), [['closed', 9], ['held', 8], ['open', 8]], 'groups');
  eq(b.totalRows, 3, 'totalRows');
  eq((await c.blockOk(0, 50, { ...byStatus, filters, groupKeys: ['held'] })).totalRows, 8, 'leaf totalRows');
}));

test(77, 'quick search applies at the group level', grouping(async (c) => {
  eq(brief(await groupsOk(c, 0, 10, { ...byStatus, quickSearch: 'held' })), [['held', 15]], 'groups');
}));

test(78, 'aggregates are returned per group, by column key', grouping(async (c) => {
  const a = await groupsOk(c, 0, 10, {
    ...byStatus,
    aggregates: [{ colKey: 'qty', fn: 'sum' }, { colKey: 'amount', fn: 'max' }, { colKey: 'due', fn: 'count' }],
  });
  eq(a.groups[0].aggregates, { qty: 375, amount: 122.5, due: 15 }, 'closed');
  eq(a.groups[3].aggregates, { qty: 150, amount: 125, due: 5 }, 'null group');
  const b = await groupsOk(c, 0, 10, { ...byStatus, aggregates: [{ colKey: 'qty', fn: 'avg' }, { colKey: 'due', fn: 'min' }] });
  eq(b.groups[0].aggregates, { qty: 25, due: '2026-03-01' }, 'closed avg and min');
}));

test(79, 'bad aggregates return 400', grouping(async (c) => {
  const q = (aggregates) => ({ ...byStatus, aggregates });
  await expectAll400(c, [
    ['unknown function', q([{ colKey: 'qty', fn: 'median' }])],
    ['sum on name', q([{ colKey: 'name', fn: 'sum' }])],
    ['min on name', q([{ colKey: 'name', fn: 'min' }])],
    ['unknown column', q([{ colKey: 'nope', fn: 'count' }])],
    ['same column twice', q([{ colKey: 'qty', fn: 'sum' }, { colKey: 'qty', fn: 'max' }])],
    ['not an array', q('qty')],
  ]);
}));

test(80, 'bad group paths return 400', grouping(async (c) => {
  await expectAll400(c, [
    ['groupKeys longer than groupColumns', { ...byStatus, groupKeys: ['open', true] }],
    ['groupKeys not an array', { ...byStatus, groupKeys: 'open' }],
    ['wrong type', { ...byStatus, groupKeys: [5] }],
    ['empty string key', { ...byStatus, groupKeys: [''] }],
    ['groupKeys without groupColumns', { groupKeys: ['open'] }],
  ]);
}));

test(81, 'a path that names no group returns an empty reply', grouping(async (c) => {
  const two = { groupColumns: ['status', 'active'] };
  const g = await c.blockOk(0, 10, { ...two, groupKeys: ['nonesuch'] });
  eq(g.groups, [], 'groups');
  eq(g.totalRows, 0, 'totalRows');
  const l = await c.blockOk(0, 10, { ...two, groupKeys: ['nonesuch', true] });
  eq(l.rows, [], 'rows');
  eq(l.totalRows, 0, 'leaf totalRows');
}));

test(82, 'group counts follow set, add and remove', grouping(async (c) => {
  const open = async () => (await c.blockOk(0, 50, { ...byStatus, groupKeys: ['open'] })).totalRows;
  expectApplied((await c.mutateOk([set('r001', 'status', 'open', 'closed', 1)])).results[0], 'set');
  let b = await groupsOk(c, 0, 10, byStatus);
  eq(brief(b), [['closed', 14], ['held', 15], ['open', 16], [null, 5]], 'after set');
  eq(b.seq, c.S + 1, 'seq after set');
  eq(await open(), 16, 'open leaf count after set');
  expectApplied((await c.mutateOk([add('k-1', { status: 'held' })])).results[0], 'add');
  b = await groupsOk(c, 0, 10, byStatus);
  eq(brief(b), [['closed', 14], ['held', 16], ['open', 16], [null, 5]], 'after add');
  eq(b.seq, c.S + 2, 'seq after add');
  expectApplied((await c.mutateOk([{ op: 'remove', key: 'r003' }])).results[0], 'remove');
  b = await groupsOk(c, 0, 10, byStatus);
  eq(brief(b), [['closed', 14], ['held', 16], ['open', 15], [null, 5]], 'after remove');
  eq(b.seq, c.S + 3, 'seq after remove');
  eq(await open(), 15, 'open leaf count after remove');
}));

test(83, 'each group count equals the total of its leaf request', grouping(async (c) => {
  const b = await groupsOk(c, 0, 10, byStatus);
  eq(b.groups.reduce((n, g) => n + g.count, 0), 50, 'sum of counts');
  for (const g of b.groups) {
    const leaf = await c.blockOk(0, 50, { ...byStatus, groupKeys: [g.key] });
    eq(leaf.totalRows, g.count, `leaf totalRows for ${show(g.key)}`);
  }
}));

// Optional presence checks, numbers 84 to 92. They need `features.presence: true` and skip without it.
// They use one credential, so row and column filtering by access is not checked here.

const SKIP_PRESENCE = 'skipped, features.presence is false';
const presence = (clientId, cell, extra = {}) => ({ type: 'presence', table: TABLE, clientId, cell, ...extra });
const cellAt = (key, column) => ({ key, column });

async function presenceOn(c) {
  return (await c.info()).features.presence === true;
}

function postPresence(c, body) {
  return c.http('POST', `/tables/${TABLE}/presence`, { json: body });
}

function getPresence(c, clientId) {
  const q = clientId === undefined ? '' : `?clientId=${encodeURIComponent(clientId)}`;
  return c.http('GET', `/tables/${TABLE}/presence${q}`);
}

async function postPresenceOk(c, body) {
  const res = await postPresence(c, body);
  eq(res.status, 200, 'presence POST status');
  eq(res.json?.type, 'presenceList', 'presence POST type');
  ok(Array.isArray(res.json.entries), 'entries is an array');
  return res.json;
}

async function getPresenceOk(c, clientId) {
  const res = await getPresence(c, clientId);
  eq(res.status, 200, 'presence GET status');
  eq(res.json?.type, 'presenceList', 'presence GET type');
  eq(res.json.table, TABLE, 'presence GET table');
  return res.json;
}

test(84, 'optional presence: a GET without a valid clientId is 400 bad_request', async (c) => {
  if (!(await presenceOn(c))) return SKIP_PRESENCE;
  for (const id of [undefined, '']) expectError(await getPresence(c, id), 400, 'bad_request', `clientId ${show(id)}`);
});

test(85, 'optional presence: a POST returns the others, never the caller', async (c) => {
  if (!(await presenceOn(c))) return SKIP_PRESENCE;
  const other = `${c.clientId}-b`;
  eq((await postPresenceOk(c, presence(other, cellAt('r001', 'name')))).entries, [], 'first list');
  const list = await postPresenceOk(c, presence(c.clientId, cellAt('r002', 'qty')));
  eq(list.table, TABLE, 'list table');
  eq(list.entries.length, 1, 'entries');
  const [e] = list.entries;
  subset(e, { type: 'presence', table: TABLE, clientId: other, cell: cellAt('r001', 'name') }, 'entry');
  ok(typeof e.user?.id === 'string' && typeof e.user?.name === 'string', 'entry.user has a string id and name');
  ok(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z$/.test(e.at), `entry.at is RFC 3339 in UTC, got ${show(e.at)}`);
});

test(86, 'optional presence: a GET returns the others and leaves out the caller', async (c) => {
  if (!(await presenceOn(c))) return SKIP_PRESENCE;
  const other = `${c.clientId}-b`;
  await postPresenceOk(c, presence(other, cellAt('r001', 'name')));
  await postPresenceOk(c, presence(c.clientId, cellAt('r002', 'qty')));
  eq((await getPresenceOk(c, c.clientId)).entries.map((e) => e.clientId), [other], 'seen by the caller');
  eq((await getPresenceOk(c, other)).entries.map((e) => e.clientId), [c.clientId], 'seen by the other');
});

test(87, 'optional presence: a null cell removes the entry at once, and a new cell replaces it', async (c) => {
  if (!(await presenceOn(c))) return SKIP_PRESENCE;
  const other = `${c.clientId}-b`;
  await postPresenceOk(c, presence(other, cellAt('r001', 'name')));
  await postPresenceOk(c, presence(other, cellAt('r003', 'qty')));
  const moved = (await getPresenceOk(c, c.clientId)).entries;
  eq(moved.map((e) => e.cell), [cellAt('r003', 'qty')], 'cells after a move');
  await postPresenceOk(c, presence(other, null));
  eq((await getPresenceOk(c, c.clientId)).entries, [], 'entries after a null cell');
});

test(88, 'optional presence: the user is not copied from the message', async (c) => {
  if (!(await presenceOn(c))) return SKIP_PRESENCE;
  const other = `${c.clientId}-b`;
  await postPresenceOk(c, presence(other, cellAt('r001', 'name'), { user: { id: 'forged-id', name: 'Forged Name' } }));
  const [e] = (await getPresenceOk(c, c.clientId)).entries;
  ok(e && e.user.id !== 'forged-id' && e.user.name !== 'Forged Name', `the server used the user from the message: ${show(e?.user)}`);
});

test(89, 'optional presence: it is not sequenced and leaves no change events', async (c) => {
  if (!(await presenceOn(c))) return SKIP_PRESENCE;
  await postPresenceOk(c, presence(c.clientId, cellAt('r001', 'name')));
  await postPresenceOk(c, presence(c.clientId, null));
  eq((await c.info()).seq, c.S, 'seq');
  eq((await c.changesOk(`since=${c.S}`)).events, [], 'events');
});

test(90, 'optional presence: a malformed body is 400 bad_request', async (c) => {
  if (!(await presenceOn(c))) return SKIP_PRESENCE;
  const bad = [
    presence(c.clientId, { key: 'r001' }),
    presence(c.clientId, cellAt('r001', 'no_such_column')),
    presence(c.clientId, 'r001'),
    presence('', null),
    presence(c.clientId, null, { table: 'other' }),
  ];
  for (const body of bad) expectError(await postPresence(c, body), 400, 'bad_request', show(body));
});

test(91, 'optional presence: a fixture reset clears presence', async (c) => {
  if (!(await presenceOn(c))) return SKIP_PRESENCE;
  await postPresenceOk(c, presence(`${c.clientId}-b`, cellAt('r001', 'name')));
  await c.reset();
  eq((await getPresenceOk(c, c.clientId)).entries, [], 'entries after a reset');
});

test(92, 'optional presence: an entry expires 30 seconds after it was last received', async (c) => {
  if (!(await presenceOn(c))) return SKIP_PRESENCE;
  const stale = `${c.clientId}-a`;
  const fresh = `${c.clientId}-b`;
  await postPresenceOk(c, presence(stale, cellAt('r001', 'name')));
  await postPresenceOk(c, presence(fresh, cellAt('r002', 'name')));
  await sleep(20000);
  await postPresenceOk(c, presence(fresh, cellAt('r002', 'name')));
  eq((await getPresenceOk(c, c.clientId)).entries.map((e) => e.clientId).sort(), [stale, fresh].sort(), 'after 20 seconds');
  await sleep(11000);
  eq((await getPresenceOk(c, c.clientId)).entries.map((e) => e.clientId), [fresh], 'after 31 seconds');
});

// Optional viewport checks, numbers 93 to 102. They need `features.viewport: true`. Test 94 runs only without it.

const SKIP_VIEWPORT = 'skipped, features.viewport is not true';
const viewportOn = async (c) => (await c.info()).features.viewport === true;
const viewport = (fn) => async (c, run) => ((await viewportOn(c)) ? fn(c, run) : SKIP_VIEWPORT);
const vpWindow = (extra = {}) => ({ startRow: 0, endRow: 10, sortModel: [], filters: [], quickSearch: '', ...extra });
const vpBody = (clientId, window, extra = {}) => ({ type: 'viewport', table: TABLE, clientId, window, ...extra });
const postViewport = (c, body) => c.http('POST', `/tables/${TABLE}/viewport`, { json: body });

async function postViewportOk(c, clientId, window) {
  const res = await postViewport(c, vpBody(clientId, window));
  eq(res.status, 200, 'viewport status');
  eq(res.json?.type, 'viewportAck', 'viewportAck type');
  return res.json;
}

const changesFor = async (c, since, clientId) => (await c.changesOk(`since=${since}${clientId === undefined ? '' : `&clientId=${clientId}`}`)).events;
const otherClient = (c) => `${c.clientId}-b`;

test(93, 'optional viewport: a window is acknowledged with the current seq', viewport(async (c) => {
  const ack = await postViewportOk(c, c.clientId, vpWindow());
  subset(ack, { table: TABLE, clientId: c.clientId, seq: c.S }, 'viewportAck');
}));

test(94, 'optional viewport: a server without it answers a viewport message with 400 bad_request', async (c) => {
  if (await viewportOn(c)) return 'skipped, features.viewport is true';
  expectError(await postViewport(c, vpBody(c.clientId, vpWindow())), 400, 'bad_request', 'viewport');
});

test(95, 'optional viewport: a change outside the window keeps its event with no entries and no shifted', viewport(async (c) => {
  await postViewportOk(c, c.clientId, vpWindow());
  await c.mutateOk([set('r030', 'name', 'Far', 'ROW 030')], { clientId: otherClient(c) });
  const [e, ...rest] = await changesFor(c, c.S, c.clientId);
  eq(rest, [], 'further events');
  subset(e, { seq: c.S + 1, entries: [] }, 'event');
  eq(e.shifted, undefined, 'shifted');
}));

test(96, 'optional viewport: a change inside the window arrives whole', viewport(async (c) => {
  await postViewportOk(c, c.clientId, vpWindow());
  await c.mutateOk([set('r003', 'name', 'Near', 'Row 003')], { clientId: otherClient(c) });
  const [e] = await changesFor(c, c.S, c.clientId);
  eq(e.entries, [{ kind: 'update', key: 'r003', version: 2, fields: { name: 'Near' } }], 'entries');
  eq(e.shifted, undefined, 'shifted');
}));

test(97, 'optional viewport: a change that moves rows in the window says shifted', viewport(async (c) => {
  await postViewportOk(c, c.clientId, vpWindow({ sortModel: [{ colKey: 'qty', direction: 'asc' }] }));
  await c.mutateOk([set('r001', 'qty', 999, 1)], { clientId: otherClient(c) });
  const [e] = await changesFor(c, c.S, c.clientId);
  eq(e.shifted, true, 'shifted');
  eq(e.entries.map((x) => x.key), ['r001'], 'entry keys');
}));

test(98, 'optional viewport: a remove in the window and an add past it both say shifted', viewport(async (c) => {
  await postViewportOk(c, c.clientId, vpWindow());
  await c.mutateOk([{ op: 'remove', key: 'r003', baseVersion: 1 }], { clientId: otherClient(c), mutationId: 'v1' });
  await c.mutateOk([add('k-1', { name: 'New' })], { clientId: otherClient(c), mutationId: 'v2' });
  const [a, b] = await changesFor(c, c.S, c.clientId);
  eq(a.shifted, true, 'remove shifted');
  eq(a.entries.map((x) => x.key), ['r003'], 'remove entries');
  eq(b.shifted, true, 'add shifted');
  eq(b.entries, [], 'add entries');
}));

test(99, 'optional viewport: the client own changes are never narrowed', viewport(async (c) => {
  await postViewportOk(c, c.clientId, vpWindow());
  await c.mutateOk([set('r030', 'name', 'Mine', 'ROW 030')]);
  const [e] = await changesFor(c, c.S, c.clientId);
  eq(e.entries.map((x) => x.key), ['r030'], 'entries');
}));

test(100, 'optional viewport: changes asked for without the client id, or for another, are whole', viewport(async (c) => {
  await postViewportOk(c, c.clientId, vpWindow());
  await c.mutateOk([set('r030', 'name', 'Far', 'ROW 030')], { clientId: otherClient(c) });
  eq((await changesFor(c, c.S))[0].entries.length, 1, 'no client id');
  eq((await changesFor(c, c.S, `${c.clientId}-c`))[0].entries.length, 1, 'another client id');
}));

test(101, 'optional viewport: a change made before the window was set is whole, and a null window clears it', viewport(async (c) => {
  await c.mutateOk([set('r030', 'name', 'Early', 'ROW 030')], { clientId: otherClient(c), mutationId: 'v1' });
  await postViewportOk(c, c.clientId, vpWindow());
  eq((await changesFor(c, c.S, c.clientId))[0].entries.length, 1, 'before the window');
  const ack = await postViewportOk(c, c.clientId, null);
  eq(ack.window, null, 'cleared window');
  await c.mutateOk([set('r040', 'name', 'Late', 'ROW 040')], { clientId: otherClient(c), mutationId: 'v2' });
  eq((await changesFor(c, c.S, c.clientId))[1].entries.length, 1, 'after clearing');
}));

test(102, 'optional viewport: a malformed message or client id is 400 bad_request', viewport(async (c) => {
  const cases = [
    ['empty window', vpBody(c.clientId, vpWindow({ endRow: 0 }))],
    ['negative start', vpBody(c.clientId, vpWindow({ startRow: -1 }))],
    ['unknown sort column', vpBody(c.clientId, vpWindow({ sortModel: [{ colKey: 'nope', direction: 'asc' }] }))],
    ['bad client id', vpBody('bad id!', vpWindow())],
    ['window not an object', vpBody(c.clientId, 'no')],
    ['wrong table', vpBody(c.clientId, vpWindow(), { table: 'other' })],
    ['wrong type', vpBody(c.clientId, vpWindow(), { type: 'presence' })],
  ];
  const failures = [];
  for (const [label, body] of cases) {
    try {
      expectError(await postViewport(c, body), 400, 'bad_request', label);
    } catch (e) {
      failures.push(e.message);
    }
  }
  try {
    expectError(await c.changes('since=0&clientId=bad%20id!'), 400, 'bad_request', 'changes clientId');
  } catch (e) {
    failures.push(e.message);
  }
  if (failures.length) fail(failures.join(' | '));
}));

// Optional pivot checks, numbers 103 to 120. They need `features.pivot: true`. Test 112 runs only without it. Tests 116 to 118 need `features.pivotSubtotals` too, and 119 runs only when that is not true.

const SKIP_PIVOT = 'skipped, features.pivot is not true';
const pivotOn = async (c) => (await c.info()).features.pivot === true;
const pivotTest = (fn) => async (c, run) => ((await pivotOn(c)) ? fn(c, run) : SKIP_PIVOT);
// Tests of the optional pivot fields need the feature that names them too
const pivotFieldsOn = async (c) => { const f = (await c.info()).features; return f.pivot === true && f.pivotGrandTotal === true && f.pivotFilters === true; };
const pivotFieldsTest = (fn) => async (c, run) => ((await pivotFieldsOn(c)) ? fn(c, run) : SKIP_PIVOT);
const pivotSubtotalsOn = async (c) => { const f = (await c.info()).features; return f.pivot === true && f.pivotSubtotals === true; };
const pivotSubtotalsTest = (fn) => async (c, run) => ((await pivotSubtotalsOn(c)) ? fn(c, run) : SKIP_PIVOT);
const QTY_SUM = { colKey: 'qty', fn: 'sum' };
const pivotOf = (extra = {}) => ({ rowColumns: ['status'], pivotColumns: ['active'], valueColumns: [QTY_SUM], sortColumns: 'asc', ...extra });

async function pivotOk(c, pivot = {}, block = {}) {
  const res = await c.block(block.startRow ?? 0, block.endRow ?? 50, { ...block.extra, pivot: pivotOf(pivot) });
  eq(res.status, 200, 'pivot status');
  eq(res.json?.type, 'blockResponse', 'pivot blockResponse type');
  eq(res.json.rows, [], 'rows of a pivot');
  ok(Array.isArray(res.json.pivotRows), `pivotRows is an array, got ${show(res.json.pivotRows)}`);
  ok(Array.isArray(res.json.pivotColumns), `pivotColumns is an array, got ${show(res.json.pivotColumns)}`);
  eq(new Set(res.json.pivotColumns.map((x) => x.key)).size, res.json.pivotColumns.length, 'column keys are unique');
  return res.json;
}

/** The generated column for a pivot value, a value column and a function. */
function colFor(b, pivotValues, valueColumn = 'qty', fn = 'sum', kind = 'value') {
  const col = b.pivotColumns.find((x) => x.kind === kind && x.valueColumn === valueColumn && x.fn === fn && isDeepStrictEqual(x.pivotValues, pivotValues));
  if (!col) fail(`no ${kind} column for ${show(pivotValues)} ${valueColumn} ${fn} in ${show(b.pivotColumns)}`);
  return col;
}

const statusOf = (b) => b.pivotRows.map((r) => r.status);

test(103, 'optional pivot: rows are the row column values, columns the pivot column values', pivotTest(async (c) => {
  const b = await pivotOk(c);
  eq(b.totalRows, 4, 'totalRows');
  eq(b.seq, c.S, 'seq');
  eq(b.pivotColumns.map((x) => [x.pivotValues, x.valueColumn, x.fn, x.kind]), [[[false], 'qty', 'sum', 'value'], [[true], 'qty', 'sum', 'value']], 'columns');
  eq(statusOf(b), ['closed', 'held', 'open', null], 'row order');
  const [f, t] = [colFor(b, [false]), colFor(b, [true])];
  eq(b.pivotRows.map((r) => [r[f.key], r[t.key]]), [[150, 225], [164, 208], [186, 192], [150, null]], 'cells');
}));

test(104, 'optional pivot: row totals add a column for each value, after the others', pivotTest(async (c) => {
  const b = await pivotOk(c, { rowTotals: true, valueColumns: [QTY_SUM, { colKey: 'amount', fn: 'avg' }] });
  eq(b.pivotColumns.map((x) => [x.kind, x.pivotValues, x.valueColumn]), [
    ['value', [false], 'qty'], ['value', [false], 'amount'], ['value', [true], 'qty'], ['value', [true], 'amount'],
    ['total', [], 'qty'], ['total', [], 'amount'],
  ], 'columns');
  const closed = b.pivotRows[0];
  eq(closed.status, 'closed', 'first row');
  eq(closed[colFor(b, [], 'qty', 'sum', 'total').key], 375, 'total qty');
  eq(closed[colFor(b, [], 'amount', 'avg', 'total').key], 62.5, 'total amount');
}));

test(105, 'optional pivot: without pivot columns there is one column, without row columns one row', pivotTest(async (c) => {
  const a = await pivotOk(c, { pivotColumns: [] });
  eq(a.pivotColumns.map((x) => x.pivotValues), [[]], 'columns');
  eq(a.pivotRows[0][a.pivotColumns[0].key], 375, 'closed');
  const b = await pivotOk(c, { rowColumns: [], pivotColumns: [] });
  eq(b.totalRows, 1, 'totalRows');
  eq(b.pivotRows.length, 1, 'rows');
  eq(b.pivotRows[0][b.pivotColumns[0].key], 1275, 'every qty');
}));

test(106, 'optional pivot: filters and quick search narrow the rows before they are pivoted', pivotTest(async (c) => {
  const a = await pivotOk(c, {}, { extra: { filters: [{ colKey: 'qty', operator: 'lte', value: 10 }] } });
  const open = a.pivotRows.find((r) => r.status === 'open');
  eq([open[colFor(a, [false]).key], open[colFor(a, [true]).key]], [6, 12], 'open cells');
  const b = await pivotOk(c, {}, { extra: { quickSearch: 'held' } });
  eq(statusOf(b), ['held'], 'search');
}));

test(107, 'optional pivot: rows are ordered by a row column or a column the pivot made', pivotTest(async (c) => {
  const a = await pivotOk(c, {}, { extra: { sortModel: [{ colKey: 'status', direction: 'desc' }] } });
  eq(statusOf(a), ['open', 'held', 'closed', null], 'status desc');
  const t = colFor(a, [true]);
  const b = await pivotOk(c, {}, { extra: { sortModel: [{ colKey: t.key, direction: 'desc' }] } });
  eq(statusOf(b), ['closed', 'held', 'open', null], 'by the true column');
  const d = await pivotOk(c, { sortColumns: 'desc' });
  eq(d.pivotColumns.map((x) => x.pivotValues), [[true], [false]], 'sortColumns desc');
}));

test(108, 'optional pivot: rows are paged and every block carries the columns', pivotTest(async (c) => {
  const a = await pivotOk(c, {}, { startRow: 1, endRow: 3 });
  eq(statusOf(a), ['held', 'open'], 'rows');
  eq(a.totalRows, 4, 'totalRows');
  const b = await pivotOk(c, {}, { startRow: 10, endRow: 20 });
  eq(b.pivotRows, [], 'past the end');
  eq(b.pivotColumns.length, 2, 'columns');
  eq(b.totalRows, 4, 'totalRows past the end');
}));

test(109, 'optional pivot: it reads the table as of its seq, and a change shows in the next pivot', pivotTest(async (c) => {
  await c.mutateOk([set('r001', 'qty', 1001, 1)]);
  const b = await pivotOk(c);
  eq(b.seq, c.S + 1, 'seq');
  eq(b.pivotRows[0][colFor(b, [true]).key], 225 - 1 + 1001, 'closed, true');
}));

test(110, 'optional pivot: min, max, count and avg work on the columns that allow them', pivotTest(async (c) => {
  const b = await pivotOk(c, {
    pivotColumns: [],
    valueColumns: [{ colKey: 'due', fn: 'min' }, { colKey: 'due', fn: 'max' }, { colKey: 'name', fn: 'count' }, { colKey: 'amount', fn: 'avg' }],
  });
  const closed = b.pivotRows[0];
  eq(
    [colFor(b, [], 'due', 'min'), colFor(b, [], 'due', 'max'), colFor(b, [], 'name', 'count'), colFor(b, [], 'amount', 'avg')].map((x) => closed[x.key]),
    ['2026-03-01', '2026-03-28', 15, 62.5],
    'closed'
  );
}));

test(111, 'optional pivot: a malformed pivot is 400 bad_request', pivotTest(async (c) => {
  const cases = [
    ['unknown row column', { rowColumns: ['nope'] }],
    ['pivot columns not an array', { pivotColumns: 'active' }],
    ['row column twice', { rowColumns: ['status', 'status'] }],
    ['no value columns', { valueColumns: [] }],
    ['sum on text', { valueColumns: [{ colKey: 'name', fn: 'sum' }] }],
    ['unknown function', { valueColumns: [{ colKey: 'qty', fn: 'median' }] }],
    ['same value twice', { valueColumns: [QTY_SUM, QTY_SUM] }],
    ['sortColumns up', { sortColumns: 'up' }],
    ['rowTotals not a boolean', { rowTotals: 'yes' }],
  ];
  const failures = [];
  for (const [label, extra] of cases) {
    try {
      expectError(await c.block(0, 10, { pivot: pivotOf(extra) }), 400, 'bad_request', label);
    } catch (e) {
      failures.push(e.message);
    }
  }
  for (const [label, extra] of [
    ['with groupColumns', { groupColumns: ['status'], pivot: pivotOf() }],
    ['sorted by a column that is not in the pivot', { sortModel: [{ colKey: 'qty', direction: 'asc' }], pivot: pivotOf() }],
    ['pivot not an object', { pivot: 'no' }],
  ]) {
    try {
      expectError(await c.block(0, 10, extra), 400, 'bad_request', label);
    } catch (e) {
      failures.push(e.message);
    }
  }
  if (failures.length) fail(failures.join(' | '));
}));

test(113, 'optional pivot: grandTotal adds the total row in pivotGrandTotal, by column key', pivotFieldsTest(async (c) => {
  const without = await pivotOk(c);
  eq(without.pivotGrandTotal, undefined, 'no grand total unless asked');
  const b = await pivotOk(c, { grandTotal: true, rowTotals: true });
  const g = b.pivotGrandTotal;
  ok(g && typeof g === 'object', `pivotGrandTotal is an object, got ${show(g)}`);
  eq(g[colFor(b, [false]).key], 650, 'false');
  eq(g[colFor(b, [true]).key], 625, 'true');
  eq(g[colFor(b, [], 'qty', 'sum', 'total').key], 1275, 'total');
  eq(Object.keys(g).sort(), b.pivotColumns.map((x) => x.key).sort(), 'a value for every column');
}));

test(114, 'optional pivot: a filter keeps the rows whose label is listed, and the total follows', pivotFieldsTest(async (c) => {
  const b = await pivotOk(c, { grandTotal: true, filters: [{ colKey: 'status', values: ['closed', '(Blank)'] }] });
  eq(b.totalRows, 2, 'totalRows');
  eq(statusOf(b), ['closed', null], 'rows');
  eq(b.pivotGrandTotal[colFor(b, [false]).key], 300, 'false');
  eq(b.pivotGrandTotal[colFor(b, [true]).key], 225, 'true');
}));

test(115, 'optional pivot: a malformed grandTotal or filters is 400 bad_request', pivotFieldsTest(async (c) => {
  const failures = [];
  for (const [label, extra] of [
    ['grandTotal not a boolean', { grandTotal: 'yes' }],
    ['filters not an array', { filters: 'status' }],
    ['filter on an unknown column', { filters: [{ colKey: 'nope', values: ['a'] }] }],
    ['filter values not texts', { filters: [{ colKey: 'status', values: [1] }] }],
    ['filter on a number column', { filters: [{ colKey: 'qty', values: ['1'] }] }],
  ]) {
    try {
      expectError(await c.block(0, 10, { pivot: pivotOf(extra) }), 400, 'bad_request', label);
    } catch (e) {
      failures.push(e.message);
    }
  }
  if (failures.length) fail(failures.join(' | '));
}));

test(112, 'optional pivot: a server without it answers a pivot request with 400 bad_request', async (c) => {
  if (await pivotOn(c)) return 'skipped, features.pivot is true';
  expectError(await c.block(0, 10, { pivot: pivotOf() }), 400, 'bad_request', 'pivot');
});

// Two row columns, status then active, no pivot columns, so each row has the one column of qty sums
const TWO_ROWS = { rowColumns: ['status', 'active'], pivotColumns: [] };
const subtotalCells = (b) => {
  const key = b.pivotColumns[0].key;
  return b.pivotRows.map((r, i) => [b.pivotSubtotalLevels[i], r.status, r.active, r[key]]);
};

test(116, 'optional pivot: rowSubtotals top puts a subtotal row above the rows of its group', pivotSubtotalsTest(async (c) => {
  const b = await pivotOk(c, { ...TWO_ROWS, rowSubtotals: 'top' });
  eq(b.totalRows, 11, 'totalRows counts the subtotal rows');
  eq(b.pivotRows.length, 11, 'pivotRows');
  eq(b.pivotSubtotalLevels.length, 11, 'one level for each row');
  eq(subtotalCells(b), [
    [1, 'closed', null, 375], [0, 'closed', false, 150], [0, 'closed', true, 225],
    [1, 'held', null, 372], [0, 'held', false, 164], [0, 'held', true, 208],
    [1, 'open', null, 378], [0, 'open', false, 186], [0, 'open', true, 192],
    [1, null, null, 150], [0, null, false, 150],
  ], 'rows');
}));

test(117, 'optional pivot: rowSubtotals bottom, paging and sorting order the rows within each level', pivotSubtotalsTest(async (c) => {
  const b = await pivotOk(c, { ...TWO_ROWS, rowSubtotals: 'bottom' });
  eq(subtotalCells(b).slice(0, 4), [[0, 'closed', false, 150], [0, 'closed', true, 225], [1, 'closed', null, 375], [0, 'held', false, 164]], 'first rows');
  const page = await pivotOk(c, { ...TWO_ROWS, rowSubtotals: 'bottom' }, { startRow: 1, endRow: 4 });
  eq(page.totalRows, 11, 'totalRows of a page');
  eq(subtotalCells(page), subtotalCells(b).slice(1, 4), 'a page of rows');
  const key = b.pivotColumns[0].key;
  const sorted = await pivotOk(c, { ...TWO_ROWS, rowSubtotals: 'top' }, { extra: { sortModel: [{ colKey: key, direction: 'desc' }] } });
  eq(subtotalCells(sorted).slice(0, 3), [[1, 'open', null, 378], [0, 'open', true, 192], [0, 'open', false, 186]], 'sorted by the column the pivot made');
  const byStatus = await pivotOk(c, { ...TWO_ROWS, rowSubtotals: 'top' }, { extra: { sortModel: [{ colKey: 'status', direction: 'desc' }] } });
  eq(byStatus.pivotRows.filter((_, i) => byStatus.pivotSubtotalLevels[i] === 1).map((r) => r.status), ['open', 'held', 'closed', null], 'sorted by a row column');
}));

test(118, 'optional pivot: rowSubtotals with one row column adds none, and a bad value is 400 bad_request', pivotSubtotalsTest(async (c) => {
  const b = await pivotOk(c, { rowSubtotals: 'top' });
  eq(b.totalRows, 4, 'totalRows');
  eq(b.pivotSubtotalLevels, [0, 0, 0, 0], 'no subtotal rows');
  expectError(await c.block(0, 10, { pivot: pivotOf({ ...TWO_ROWS, rowSubtotals: 'up' }) }), 400, 'bad_request', 'rowSubtotals up');
  expectError(await c.block(0, 10, { pivot: pivotOf({ ...TWO_ROWS, rowSubtotals: true }) }), 400, 'bad_request', 'rowSubtotals true');
}));

test(119, 'optional pivot: a server without pivotSubtotals answers rowSubtotals with 400 bad_request', async (c) => {
  if (!(await pivotOn(c))) return SKIP_PIVOT;
  if (await pivotSubtotalsOn(c)) return 'skipped, features.pivotSubtotals is true';
  expectError(await c.block(0, 10, { pivot: pivotOf({ ...TWO_ROWS, rowSubtotals: 'top' }) }), 400, 'bad_request', 'rowSubtotals');
});

test(120, 'optional pivot: with no row or pivot columns and no row passing, there is no row and no grand total', pivotFieldsTest(async (c) => {
  const none = { rowColumns: [], pivotColumns: [], grandTotal: true };
  const a = await pivotOk(c, none, { extra: { filters: [{ colKey: 'qty', operator: 'gt', value: 100000 }] } });
  eq(a.totalRows, 0, 'totalRows');
  eq(a.pivotRows, [], 'rows');
  eq(a.pivotGrandTotal, undefined, 'no grand total');
  const b = await pivotOk(c, none);
  eq(b.totalRows, 1, 'totalRows when rows pass');
  ok(b.pivotGrandTotal && typeof b.pivotGrandTotal === 'object', `pivotGrandTotal is an object, got ${show(b.pivotGrandTotal)}`);
}));

test(121, 'text sorts by code point, so U+FFFF comes before a character above it', async (c) => {
  await c.mutateOk([set('r001', 'name', '\u{1F600}', 'Row 001', 1), set('r002', 'name', '\uFFFF', 'Row 002', 1)]);
  const keys = await c.keys(0, 50, { filters: [{ colKey: 'qty', operator: 'lte', value: 2 }], sortModel: [{ colKey: 'name', direction: 'asc' }] });
  eq(keys, ['r002', 'r001'], 'U+FFFF before U+1F600');
});

// ---------- runner ----------

/**
 * Run the kit against `url`. `only` is an optional list of test numbers.
 * `onResult` gets each result as it lands. Returns every result, by number.
 */
export async function runKit({ url, headers = {}, only, onResult = () => {}, timeoutMs = 15000 }) {
  const base = url.replace(/\/+$/, '');
  const log = [];
  const ctx = makeContext({ base, headers, log, timeoutMs });
  const chosen = tests.filter((t) => !only || only.includes(t.n));
  // Test 7 inspects every reply, so it goes last.
  const ordered = [...chosen.filter((t) => t.n !== 7), ...chosen.filter((t) => t.n === 7)];
  const results = [];
  for (const t of ordered) {
    let result;
    try {
      ctx.newClient();
      if (t.n !== 7) ctx.S = await ctx.reset();
      const note = await t.fn(ctx, { log });
      result = typeof note === 'string' ? { n: t.n, name: t.name, status: 'skip', message: note } : { n: t.n, name: t.name, status: 'pass' };
    } catch (e) {
      const cause = e.cause?.code ?? e.cause?.message;
      result = { n: t.n, name: t.name, status: 'fail', message: cause ? `${e.message} (${cause})` : e.message };
    }
    results.push(result);
  }
  results.sort((a, b) => a.n - b.n);
  for (const r of results) onResult(r);
  return results;
}

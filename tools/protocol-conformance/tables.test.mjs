// Run with: node --test tools/protocol-conformance/
// Fails if any server's effective operator, aggregate, limit or error code table differs from protocol-tables.json.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { OPERATORS, AGG_TYPES, LIMITS } from './reference-server.mjs';
import * as nodeQuery from '../../examples/server-node/src/query.js';
import { limits as nodeLimits } from '../../examples/server-node/src/tables.js';
import { STATUS_FOR_CODE } from '../../examples/server-node/src/errors.js';

const path = (rel) => fileURLToPath(new URL(rel, import.meta.url));
const MASTER = path('./protocol-tables.json');
const NODE_COPY = path('../../examples/server-node/src/protocol-tables.json');
const PHP_COPY = path('../../examples/server-php/src/protocol-tables.json');
const master = JSON.parse(readFileSync(MASTER, 'utf8'));

const sorted = (table) => Object.fromEntries(Object.entries(table).sort().map(([k, v]) => [k, [...v].sort()]));
const LIMIT_KEYS = ['maxBlockSize', 'maxOperations', 'maxChanges'];
const pick = (o) => Object.fromEntries(LIMIT_KEYS.map((k) => [k, o[k]]));

test('the example servers carry a byte-identical copy of the master table', () => {
  const text = readFileSync(MASTER, 'utf8');
  assert.equal(readFileSync(NODE_COPY, 'utf8'), text, 'copy examples/server-node/src/protocol-tables.json from the master');
  assert.equal(readFileSync(PHP_COPY, 'utf8'), text, 'copy examples/server-php/src/protocol-tables.json from the master');
});

test('the node server uses the master table', () => {
  assert.deepEqual(sorted(nodeQuery.OPERATORS), sorted(master.operators));
  assert.deepEqual(sorted(nodeQuery.AGGREGATES), sorted(master.aggregates));
  assert.deepEqual(pick(nodeLimits), master.limits);
  assert.deepEqual(STATUS_FOR_CODE, master.errorCodes);
});

test('the reference server uses the master table', () => {
  assert.deepEqual(sorted(OPERATORS), sorted(master.operators));
  assert.deepEqual(sorted(AGG_TYPES), sorted(master.aggregates));
  assert.deepEqual(pick(LIMITS), master.limits);
});

test('every error code in the servers is in the master table with its status', () => {
  const files = [
    ['./reference-server.mjs', /RequestError\((\d+), '([a-z_]+)'/g],
    ['../../examples/server-php/src/http.php', /HttpError\((\d+), '([a-z_]+)'/g],
    ['../../examples/server-php/src/blocks.php', /HttpError\((\d+), '([a-z_]+)'/g],
    ['../../examples/server-php/src/groups.php', /HttpError\((\d+), '([a-z_]+)'/g],
    ['../../examples/server-php/src/mutations.php', /HttpError\((\d+), '([a-z_]+)'/g],
    ['../../examples/server-php/src/changes.php', /HttpError\((\d+), '([a-z_]+)'/g],
    ['../../examples/server-php/src/db.php', /HttpError\((\d+), '([a-z_]+)'/g],
  ];
  let seen = 0;
  for (const [rel, re] of files) {
    for (const [, status, code] of readFileSync(path(rel), 'utf8').matchAll(re)) {
      seen += 1;
      assert.ok(code in master.errorCodes, `${rel} uses unknown code ${code}`);
      // 405 and 415 are answered with bad_request by design.
      if (!(code === 'bad_request' && (status === '405' || status === '415'))) {
        assert.equal(Number(status), master.errorCodes[code], `${rel} sends ${code} with status ${status}`);
      }
    }
  }
  assert.ok(seen > 0);
});

let php = true;
try {
  execFileSync('php', ['-v'], { stdio: 'ignore' });
} catch {
  php = false;
}

test('the PHP server uses the master table', { skip: !php && 'php is not installed' }, () => {
  const src = path('../../examples/server-php/src/');
  const script = `
    require ${JSON.stringify(src + 'http.php')};
    require ${JSON.stringify(src + 'db.php')};
    require ${JSON.stringify(src + 'blocks.php')};
    require ${JSON.stringify(src + 'groups.php')};
    $byType = cg_operators();
    $operators = [];
    foreach ($byType as $type => $ops) { foreach ($ops as $op) { $operators[$op][] = $type; } }
    $s = cg_settings();
    echo json_encode(['operators' => $operators, 'aggregates' => cg_protocol_tables()['aggregates'],
      'limits' => ['maxBlockSize' => $s['maxBlockSize'], 'maxOperations' => $s['maxOperations'], 'maxChanges' => $s['maxChanges']]]);
  `;
  const out = JSON.parse(execFileSync('php', ['-r', script], { encoding: 'utf8' }));
  assert.deepEqual(sorted(out.operators), sorted(master.operators));
  assert.deepEqual(sorted(out.aggregates), sorted(master.aggregates));
  assert.deepEqual(out.limits, master.limits);
});

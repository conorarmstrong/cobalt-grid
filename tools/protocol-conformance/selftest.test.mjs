// Run with: node --test tools/protocol-conformance/
// Starts the reference server and runs the kit against it, clean and broken.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createReferenceServer } from './reference-server.mjs';
import { runKit, tests } from './kit.mjs';
import { parseArgs } from './run.mjs';

const RUN = fileURLToPath(new URL('./run.mjs', import.meta.url));

async function withServer(options, fn) {
  const server = createReferenceServer(options);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${server.address().port}`;
  try {
    return await fn(url);
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}

const failedNumbers = (results) => results.filter((r) => r.status === 'fail').map((r) => r.n);

function runCli(args) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [RUN, ...args], { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (out += d));
    child.on('close', (code) => resolve({ code, out }));
  });
}

test('the kit covers every checklist number from 1 to 121', () => {
  assert.deepEqual(tests.map((t) => t.n).sort((a, b) => a - b), Array.from({ length: 121 }, (_, i) => i + 1));
});

test('the correct reference server passes every test', async () => {
  await withServer({}, async (url) => {
    const results = await runKit({ url });
    assert.equal(results.length, 121);
    const failed = results.filter((r) => r.status === 'fail');
    assert.deepEqual(failed, []);
    // Presence is off, so only the optional presence checks skip, and the two checks for a server without a feature.
    assert.deepEqual(results.filter((r) => r.status === 'skip').map((r) => r.n), [84, 85, 86, 87, 88, 89, 90, 91, 92, 94, 112, 119]);
  });
});

test('the reference server with presence enabled passes every test, including expiry', async () => {
  await withServer({ presence: true }, async (url) => {
    const results = await runKit({ url });
    assert.deepEqual(results.filter((r) => r.status === 'fail'), []);
    assert.deepEqual(results.filter((r) => r.status === 'skip').map((r) => r.n), [94, 112, 119]);
  });
});

test('the reference server with regex enabled passes every test', async () => {
  await withServer({ regex: true }, async (url) => {
    assert.deepEqual((await runKit({ url })).filter((r) => r.status === 'fail'), []);
  });
});

test('a reference server without grouping passes and skips the grouping tests', async () => {
  await withServer({ grouping: false }, async (url) => {
    const results = await runKit({ url });
    assert.deepEqual(results.filter((r) => r.status === 'fail'), []);
    assert.deepEqual(results.filter((r) => r.status === 'skip').map((r) => r.n), [...Array.from({ length: 24 }, (_, i) => i + 69), 94, 112, 119]);
  });
});

test('a reference server without viewport or pivot passes and skips those tests', async () => {
  await withServer({ viewport: false, pivot: false }, async (url) => {
    const results = await runKit({ url });
    assert.deepEqual(results.filter((r) => r.status === 'fail'), []);
    const skipped = results.filter((r) => r.status === 'skip').map((r) => r.n);
    for (const n of [93, 95, 96, 97, 98, 99, 100, 101, 102, 103, 104, 105, 106, 107, 108, 109, 110, 111, 113, 114, 115, 116, 117, 118, 120]) assert.ok(skipped.includes(n), `test ${n} should skip`);
    assert.ok(!skipped.includes(94) && !skipped.includes(112), 'the refusal checks run');
  });
});

test('a reference server without pivotSubtotals passes and skips those tests', async () => {
  await withServer({ pivotSubtotals: false }, async (url) => {
    const results = await runKit({ url });
    assert.deepEqual(results.filter((r) => r.status === 'fail'), []);
    const skipped = results.filter((r) => r.status === 'skip').map((r) => r.n);
    for (const n of [116, 117, 118]) assert.ok(skipped.includes(n), `test ${n} should skip`);
    assert.ok(!skipped.includes(119), 'the refusal check runs');
  });
});

// Each broken mode must fail at least these checklist numbers.
const BROKEN = {
  'ignore-versions': [29, 46, 48],
  'replay-twice': [51, 53],
  'reject-bumps-seq': [35],
  'nulls-first': [17],
  'reset-keeps-seq': [61, 65, 68],
  'reuse-keys': [66],
  'stale-long-poll': [68],
  'groups-ignore-filters': [76, 77],
};

for (const [mode, expected] of Object.entries(BROKEN)) {
  test(`the kit catches broken mode ${mode}`, async () => {
    await withServer({ mode }, async (url) => {
      const failed = failedNumbers(await runKit({ url }));
      for (const n of expected) assert.ok(failed.includes(n), `expected test ${n} to fail, failed: ${failed.join(',')}`);
    });
  });
}

// Presence modes only need the presence checks that catch them.
for (const [mode, expected] of Object.entries({ 'viewport-narrows-own': [99], 'pivot-zero-cells': [103] })) {
  test(`the kit catches broken mode ${mode}`, async () => {
    await withServer({ mode }, async (url) => {
      const failed = failedNumbers(await runKit({ url, only: [93, 95, 96, 97, 98, 99, 100, 101, 102, 103, 104, 105, 106] }));
      assert.ok(failed.includes(expected[0]), `expected test ${expected[0]} to fail, failed: ${failed.join(',')}`);
    });
  });
}

for (const [mode, expected] of Object.entries({ 'presence-echoes-caller': [85, 86], 'presence-trusts-user': [88] })) {
  test(`the kit catches broken mode ${mode}`, async () => {
    await withServer({ mode, presence: true }, async (url) => {
      const failed = failedNumbers(await runKit({ url, only: [84, 85, 86, 87, 88, 89, 90, 91] }));
      assert.deepEqual(failed, expected);
    });
  });
}

test('the CLI exits 0 on a good server and non-zero on a broken one', async () => {
  await withServer({}, async (url) => {
    const r = await runCli(['--url', url, '--only', '1-6,9']);
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /PASS {2}09 /);
  });
  await withServer({ mode: 'replay-twice' }, async (url) => {
    const r = await runCli(['--url', url, '--only', '51']);
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /FAIL {2}51 /);
  });
});

test('the CLI exits non-zero when the server is unreachable or --url is missing', async () => {
  assert.equal((await runCli(['--url', 'http://127.0.0.1:1', '--only', '1'])).code, 1);
  assert.equal((await runCli([])).code, 2);
});

test('parseArgs reads headers and ranges', () => {
  const a = parseArgs(['--url', 'http://x', '--header', 'Authorization: Bearer t', '--only', '1,5-7']);
  assert.deepEqual(a.headers, { Authorization: 'Bearer t' });
  assert.deepEqual(a.only, [1, 5, 6, 7]);
  assert.throws(() => parseArgs(['--only', '999']));
});

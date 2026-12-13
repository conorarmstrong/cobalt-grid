// Parity score of <cobalt-grid> against the React interaction tests.
//   node scripts/element-parity.mjs            print the score (passing tests / all) from a fresh run
//   node scripts/element-parity.mjs --update   also rewrite packages/react/test-support/element-parity.json
// The list is the set of tests that fail when the interaction tests drive the element. The normal test run
// (`npx vitest run`) runs those as expected failures. See packages/react/test-support/interaction-mount.tsx.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const listFile = path.join(root, 'packages/react/test-support/element-parity.json');
const out = path.join(mkdtempSync(path.join(os.tmpdir(), 'parity-')), 'result.json');

const run = spawnSync(
  'npx',
  ['vitest', 'run', 'packages/react/src/__tests__/cobalt-grid.interaction.element.test.tsx', '--reporter=json', `--outputFile=${out}`],
  { cwd: root, env: { ...process.env, CG_PARITY_RECORD: '1' }, stdio: ['ignore', 'ignore', 'inherit'] }
);
if (run.error) throw run.error;

const report = JSON.parse(readFileSync(out, 'utf8'));
const tests = report.testResults.flatMap((f) => f.assertionResults);
const failing = tests.filter((t) => t.status === 'failed').map((t) => [...t.ancestorTitles, t.title].join(' > '));
failing.sort();
const total = tests.length;
console.log(`element parity: ${total - failing.length} of ${total} interaction tests pass (${(((total - failing.length) / total) * 100).toFixed(1)}%)`);

if (process.argv.includes('--update')) {
  writeFileSync(listFile, JSON.stringify(failing, null, 2) + '\n');
  console.log(`wrote ${failing.length} expected failures to ${path.relative(root, listFile)}`);
} else {
  const recorded = JSON.parse(readFileSync(listFile, 'utf8'));
  const same = recorded.length === failing.length && recorded.every((n, i) => n === failing[i]);
  console.log(same ? 'the recorded list is current' : `the recorded list is stale (${recorded.length} listed, ${failing.length} failing). Run with --update.`);
  process.exitCode = same ? 0 : 1;
}

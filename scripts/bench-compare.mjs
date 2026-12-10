// Benchmark regression guard.
//   node scripts/bench-compare.mjs                   compare a fresh run with scripts/bench-baseline.json
//   node scripts/bench-compare.mjs --update          write a new baseline from a fresh run
//   node scripts/bench-compare.mjs --current f.json  compare a saved `benchmark.mjs --json` file instead
// Options: --baseline <file>  --attempts <n> (default 3)  --threshold <x> (default 2)  --note <text>
//
// Shared CI runners are noisy, so this never compares milliseconds. Each case is divided by a calibration
// case measured in the same run, and the two ratios are compared. Each case uses the best (lowest) time of
// every run, and the whole benchmark is repeated --attempts times. A case fails only when its ratio is
// more than `threshold` times the baseline ratio. See docs/BENCHMARKS.md for the limits.
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(name);
  return i === -1 ? fallback : args[i + 1];
};

const baselinePath = path.resolve(opt('--baseline', path.join(here, 'bench-baseline.json')));
const attempts = Number(opt('--attempts', 3));
const threshold = Number(opt('--threshold', 2));
if (!Number.isFinite(attempts) || attempts < 1 || !Number.isFinite(threshold) || threshold <= 0) {
  console.error('--attempts must be a positive number and --threshold must be a positive number.');
  process.exit(2);
}
// A case under this many milliseconds is dominated by timer and GC jitter, so it gets a wider margin.
const SMALL_MS = 2;
const SMALL_FACTOR = 2;
// A case that runs in under this many milliseconds now is below what a shared machine can time reliably.
const NOISE_FLOOR_MS = 1;

function runOnce() {
  const r = spawnSync(process.execPath, [path.join(here, 'benchmark.mjs'), '--json'], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  if (r.status !== 0) {
    console.error(r.stderr || 'benchmark.mjs failed');
    process.exit(2);
  }
  return JSON.parse(r.stdout);
}

/** Best time per case over several full runs. */
function bestOf(runs) {
  const first = runs[0];
  return {
    ...first,
    cases: first.cases.map((c, i) => ({ label: c.label, min: Math.min(...runs.map((r) => r.cases[i].min)) })),
  };
}

function measure() {
  if (opt('--current')) return bestOf([JSON.parse(readFileSync(path.resolve(opt('--current')), 'utf8'))]);
  const runs = [];
  for (let i = 0; i < attempts; i++) {
    console.error(`Benchmark run ${i + 1} of ${attempts}`);
    runs.push(runOnce());
  }
  return bestOf(runs);
}

const current = measure();

if (args.includes('--update')) {
  const out = {
    schema: 1,
    note: opt('--note', ''),
    generated: new Date().toISOString(),
    attempts,
    calibration: current.calibration,
    node: current.node,
    cpu: current.cpu,
    cases: current.cases,
  };
  writeFileSync(baselinePath, JSON.stringify(out, null, 2) + '\n');
  console.log(`Baseline written to ${baselinePath}`);
  process.exit(0);
}

const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
const calOf = (run) => run.cases.find((c) => c.label === run.calibration)?.min;
const baseCal = calOf(baseline);
const curCal = calOf(current);
if (!baseCal || !curCal) {
  console.error('The calibration case is missing from the baseline or the current run.');
  process.exit(2);
}

const baseByLabel = new Map(baseline.cases.map((c) => [c.label, c]));
const rows = [];
let failed = 0;
for (const c of current.cases) {
  if (c.label === current.calibration) continue;
  const b = baseByLabel.get(c.label);
  if (!b) {
    rows.push({ label: c.label, note: 'new case, no baseline' });
    continue;
  }
  const slowdown = c.min / curCal / (b.min / baseCal);
  const limit = b.min < SMALL_MS ? threshold * SMALL_FACTOR : threshold;
  const bad = slowdown > limit && c.min >= NOISE_FLOOR_MS;
  if (bad) failed++;
  rows.push({ label: c.label, ms: c.min, slowdown, limit, bad });
}
for (const b of baseline.cases) {
  if (b.label !== baseline.calibration && !current.cases.some((c) => c.label === b.label)) {
    rows.push({ label: b.label, note: 'in the baseline but not in this run', bad: true });
    failed++;
  }
}

const w = Math.max(...rows.map((r) => r.label.length));
console.log(`Calibration: ${curCal.toFixed(1)} ms now, ${baseCal.toFixed(1)} ms in the baseline (${baseline.cpu}).`);
console.log(`Baseline generated ${baseline.generated}. ${baseline.note || ''}\n`);
for (const r of rows) {
  if (r.note) console.log(`${r.label.padEnd(w)}  ${r.note}${r.bad ? '  MISSING' : ''}`);
  else {
    console.log(
      `${r.label.padEnd(w)}  ${r.ms.toFixed(2).padStart(9)} ms  x${r.slowdown.toFixed(2).padStart(5)} (limit ${r.limit})  ${r.bad ? 'SLOWER' : 'ok'}`
    );
  }
}
if (failed > 0) {
  console.error(`\n${failed} case(s) slower than the threshold or missing from the run. Re-run once before trusting a failure on a noisy machine.`);
  process.exit(1);
}
console.log('\nNo regressions past the threshold.');

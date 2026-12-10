// Cobalt Grid size report.
//   npm run build:packages && npm run size
// Bundles each package entry with esbuild (React external), reports minified and
// gzipped bytes, and exits 1 if any package is over its budget in scripts/size-budget.json.
import { build } from 'esbuild';
import { gzipSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const budgets = JSON.parse(readFileSync(path.join(root, 'scripts/size-budget.json'), 'utf8'));

const packages = {
  core: 'packages/core/src/index.ts',
  react: 'packages/react/src/index.ts',
  'web-components': 'packages/web-components/src/index.ts',
  vue: 'packages/vue/src/index.ts',
};

const rows = [];
let failed = false;

for (const [name, entry] of Object.entries(packages)) {
  const result = await build({
    entryPoints: [path.join(root, entry)],
    bundle: true,
    minify: true,
    write: false,
    format: 'esm',
    platform: 'browser',
    target: 'es2022',
    legalComments: 'none',
    external: ['react', 'react-dom', 'react/jsx-runtime', 'vue', '@cobalt-grid/web-components'],
    loader: { '.css': 'empty' },
    logLevel: 'error',
  });
  const out = result.outputFiles.find((f) => f.path.endsWith('.js')) ?? result.outputFiles[0];
  const min = out.contents.length;
  const gzip = gzipSync(out.contents).length;
  const budget = budgets[name];
  if (!budget) throw new Error(`No budget for ${name} in scripts/size-budget.json`);
  const over = min > budget.minified || gzip > budget.gzip;
  if (over) failed = true;
  rows.push({ name, min, gzip, budget, over });
}

const pad = (s, n) => String(s).padEnd(n);
console.log(`${pad('package', 16)}${pad('minified', 12)}${pad('gzip', 12)}${pad('budget min', 12)}${pad('budget gzip', 12)}status`);
for (const r of rows) {
  console.log(
    `${pad(r.name, 16)}${pad(r.min, 12)}${pad(r.gzip, 12)}${pad(r.budget.minified, 12)}${pad(r.budget.gzip, 12)}${r.over ? 'OVER' : 'ok'}`,
  );
}

if (failed) {
  console.error('\nOne or more packages are over budget.');
  process.exit(1);
}

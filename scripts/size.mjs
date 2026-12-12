// Cobalt Grid size report.
//   npm run build:packages && npm run size
// Bundles each package entry with esbuild (React external), reports minified and gzipped
// bytes, both for what a page downloads first and for whole packages, and exits 1 if any package is over its budget in scripts/size-budget.json.
import { build } from 'esbuild';
import { gzipSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const budgets = JSON.parse(readFileSync(path.join(root, 'scripts/size-budget.json'), 'utf8'));

// What a page downloads first, and then the whole package: every part that loads later included.
const packages = {
  'react grid, first load': { code: "export { CobaltGrid } from './packages/react/src/index.ts';", firstLoad: true },
  'element, first load': { entry: 'packages/web-components/src/index.ts', firstLoad: true },
  core: { entry: 'packages/core/src/index.ts' },
  react: { entry: 'packages/react/src/index.ts' },
  'web-components': { entry: 'packages/web-components/src/index.ts' },
  vue: { entry: 'packages/vue/src/index.ts' },
};

const rows = [];
let failed = false;

/** Bytes of the entry and everything it imports at once, leaving out what it imports when needed. */
function firstLoad({ metafile, outputFiles }) {
  const files = new Map(outputFiles.map((f) => [path.relative(process.cwd(), f.path), f.contents]));
  const entry = Object.keys(metafile.outputs).find((k) => /(^|\/)main\.js$/.test(k));
  const seen = new Set();
  let min = 0;
  let gzip = 0;
  const walk = (name) => {
    if (seen.has(name)) return;
    seen.add(name);
    min += files.get(name).length;
    gzip += gzipSync(files.get(name)).length;
    for (const i of metafile.outputs[name].imports) if (i.kind === 'import-statement' && !i.external) walk(i.path);
  };
  walk(entry);
  return { min, gzip };
}

for (const [name, { entry, code, firstLoad: split }] of Object.entries(packages)) {
  const result = await build({
    ...(code
      ? { stdin: { contents: code, resolveDir: root } }
      : { entryPoints: { main: path.join(root, entry) } }),
    ...(code ? { entryNames: 'main' } : {}),
    outdir: path.join(root, 'dist-size'),
    absWorkingDir: process.cwd(),
    bundle: true,
    splitting: Boolean(split),
    metafile: true,
    minify: true,
    write: false,
    format: 'esm',
    platform: 'browser',
    target: 'es2022',
    legalComments: 'none',
    external: ['react', 'react-dom', 'react/jsx-runtime', 'vue', '@cobalt-grid/web-components'],
    define: { 'process.env.NODE_ENV': '"production"', __COBALT_DEV__: 'false' },
    loader: { '.css': 'empty' },
    logLevel: 'error',
  });
  let min;
  let gzip;
  if (split) ({ min, gzip } = firstLoad(result));
  else {
    const out = result.outputFiles.find((f) => f.path.endsWith('.js')) ?? result.outputFiles[0];
    min = out.contents.length;
    gzip = gzipSync(out.contents).length;
  }
  const budget = budgets[name];
  if (!budget) throw new Error(`No budget for ${name} in scripts/size-budget.json`);
  const over = min > budget.minified || gzip > budget.gzip;
  if (over) failed = true;
  rows.push({ name, min, gzip, budget, over });
}

const pad = (s, n) => String(s).padEnd(n);
console.log(`${pad('package', 24)}${pad('minified', 12)}${pad('gzip', 12)}${pad('budget min', 12)}${pad('budget gzip', 12)}status`);
for (const r of rows) {
  console.log(
    `${pad(r.name, 24)}${pad(r.min, 12)}${pad(r.gzip, 12)}${pad(r.budget.minified, 12)}${pad(r.budget.gzip, 12)}${r.over ? 'OVER' : 'ok'}`,
  );
}

if (failed) {
  console.error('\nOne or more packages are over budget.');
  process.exit(1);
}

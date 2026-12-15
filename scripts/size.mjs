// Cobalt Grid size report.
//   npm run build:packages && npm run size
// Bundles each package entry with esbuild (React external), reports minified and gzipped
// bytes, both for what a page downloads first and for whole packages, and exits 1 if any package is over its budget in scripts/size-budget.json.
// It also fails when code that only lazy parts use lands in a first load beyond `maxLeak` in that file. That happens when
// first-load code imports one name from a file, because the bundler chunks by file and everything else lazy parts use from that
// file comes along. The fix is to split the file. The React stylesheet is reported, with no budget.
// The base part of the stylesheet, which the element will adopt, has its own budget line.
import { build, transform } from 'esbuild';
import { compile } from 'svelte/compiler';
import { gzipSync } from 'node:zlib';
import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const budgets = JSON.parse(readFileSync(path.join(root, 'scripts/size-budget.json'), 'utf8'));

// What a page downloads first, and then the whole package: every part that loads later included.
const packages = {
  'react grid, first load': { code: "export { CobaltGrid } from './packages/react/src/index.ts';", firstLoad: true },
  // An app that passes the German pack: the pack's core half is in the first load, its lazy half is not
  'react grid + de, first load': { code: "export { CobaltGrid } from './packages/react/src/index.ts'; export { de } from './packages/react/src/locales/de.ts';", firstLoad: true },
  // A page that uses core alone: the engine and the enterprise hook, from the root entry
  'core alone, first load': { code: "export { GridEngine, createEnterprisePipelineHook } from './packages/core/src/index.ts';", firstLoad: true },
  'element, first load': { entry: 'packages/web-components/src/index.ts', firstLoad: true },
  core: { entry: 'packages/core/src/index.ts' },
  react: { entry: 'packages/react/src/index.ts' },
  'web-components': { entry: 'packages/web-components/src/index.ts' },
  vue: { entry: 'packages/vue/src/index.ts' },
  svelte: { entry: 'packages/svelte/src/index.ts', svelte: true },
  solid: { entry: 'packages/solid/src/index.ts' },
  preact: { entry: 'packages/preact/src/index.ts' },
  lit: { entry: 'packages/lit/src/index.ts' },
  dom: { entry: 'packages/dom/src/index.ts' },
  // A command-line tool for Node: the bundle of its entry point, without the docs it serves
  mcp: { entry: 'packages/mcp/src/cli.ts', node: true },
  // The partial Ivy build, as a consumer installs it: the source needs the Angular compiler
  angular: { entry: 'packages/angular/dist/index.js' },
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

/** What a first load holds per source file, summed over every chunk it downloads at once. */
function firstLoadInputs({ metafile }) {
  const entry = Object.keys(metafile.outputs).find((k) => /(^|\/)main\.js$/.test(k));
  const seen = new Set();
  const inputs = {};
  const walk = (name) => {
    if (seen.has(name)) return;
    seen.add(name);
    for (const [file, v] of Object.entries(metafile.outputs[name].inputs)) inputs[file] = (inputs[file] ?? 0) + v.bytesInOutput;
    for (const i of metafile.outputs[name].imports) if (i.kind === 'import-statement' && !i.external) walk(i.path);
  };
  walk(entry);
  return inputs;
}

/** The same entry bundled once with every dynamic import left out, so only what the first load itself uses is in it. */
async function eagerInputs(options) {
  const { metafile } = await build({
    ...options,
    splitting: false,
    write: false,
    metafile: true,
    plugins: [
      {
        name: 'lazy-external',
        setup(b) {
          b.onResolve({ filter: /.*/ }, (a) => (a.kind === 'dynamic-import' ? { path: a.path, external: true } : undefined));
        },
      },
    ],
  });
  return Object.values(metafile.outputs)[0].inputs;
}

for (const [name, { entry, code, firstLoad: split, svelte, node }] of Object.entries(packages)) {
  const options = {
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
    platform: node ? 'node' : 'browser',
    target: 'es2022',
    legalComments: 'none',
    external: ['react', 'react-dom', 'react/jsx-runtime', 'vue', 'svelte', 'svelte/*', 'solid-js', 'solid-js/*', 'preact', 'preact/*', 'lit', 'lit/*', '@angular/*', 'rxjs', '@cobalt-grid/web-components'],
    define: { 'process.env.NODE_ENV': '"production"', __COBALT_DEV__: 'false' },
    loader: { '.css': 'empty' },
    logLevel: 'error',
    // A Svelte component is compiled the way the consumer's build compiles it
    plugins: [
      // A language pack is its own download the app asks for. The whole-package rows leave the packs out, as they were before packs loaded by code.
      {
        name: 'packs-apart',
        setup(b) {
          b.onResolve({ filter: /\/locales\/[a-z]+\.js$/ }, (a) => (a.kind === 'dynamic-import' && !split ? { path: a.path, external: true } : undefined));
        },
      },
      ...(svelte
      ? [
          {
            name: 'svelte',
            setup(b) {
              b.onLoad({ filter: /\.svelte$/ }, (a) => ({
                contents: compile(readFileSync(a.path, 'utf8'), { filename: a.path, generate: 'client' }).js.code,
                loader: 'js',
              }));
            },
          },
        ]
      : []),
    ],
  };
  const result = await build(options);
  let min;
  let gzip;
  let leak;
  if (split) {
    ({ min, gzip } = firstLoad(result));
    const first = firstLoadInputs(result);
    const eager = await eagerInputs(options);
    const files = Object.keys(first)
      .map((file) => ({ file, extra: first[file] - (eager[file]?.bytesInOutput ?? 0) }))
      .filter((f) => f.extra > 0)
      .sort((a, b) => b.extra - a.extra);
    leak = { total: files.reduce((n, f) => n + f.extra, 0), files };
  } else {
    const out = result.outputFiles.find((f) => f.path.endsWith('.js')) ?? result.outputFiles[0];
    min = out.contents.length;
    gzip = gzipSync(out.contents).length;
  }
  const budget = budgets[name];
  if (!budget) throw new Error(`No budget for ${name} in scripts/size-budget.json`);
  let over = min > budget.minified || gzip > budget.gzip;
  if (leak && budget.maxLeak === undefined) throw new Error(`No maxLeak for ${name} in scripts/size-budget.json`);
  const leaking = leak && leak.total > budget.maxLeak;
  if (over || leaking) failed = true;
  rows.push({ name, min, gzip, budget, over: over || leaking, leak });
}

const pad = (s, n) => String(s).padEnd(n);
console.log(`${pad('package', 24)}${pad('minified', 12)}${pad('gzip', 12)}${pad('budget min', 12)}${pad('budget gzip', 12)}status`);
for (const r of rows) {
  console.log(
    `${pad(r.name, 24)}${pad(r.min, 12)}${pad(r.gzip, 12)}${pad(r.budget.minified, 12)}${pad(r.budget.gzip, 12)}${r.over ? 'OVER' : 'ok'}`,
  );
}

for (const r of rows) {
  if (!r.leak) continue;
  const bad = r.leak.total > r.budget.maxLeak;
  console.log(`\n${r.name}: ${r.leak.total} bytes only lazy parts use are in the first load (allowed ${r.budget.maxLeak})${bad ? ', over' : ''}`);
  if (bad) for (const f of r.leak.files.slice(0, 8)) console.log(`  ${String(f.extra).padStart(6)}  ${f.file}`);
}

// The stylesheet as shipped: minified by the react build into dist/styles
const cssPath = path.join(root, 'packages/react/dist/styles/cobalt-grid.css');
const css = readFileSync(cssPath);
console.log(`\nreact stylesheet: ${statSync(cssPath).size} bytes, ${gzipSync(css).length} gzip (no budget)`);

// The dom package's base stylesheet, minified the way the React build minifies it
const base = await transform(readFileSync(path.join(root, 'packages/dom/src/css/base.css'), 'utf8'), { loader: 'css', minify: true, legalComments: 'none' });
const baseGzip = gzipSync(base.code).length;
const baseBudget = budgets['dom base css'];
if (!baseBudget) throw new Error('No budget for dom base css in scripts/size-budget.json');
const baseOver = base.code.length > baseBudget.minified || baseGzip > baseBudget.gzip;
console.log(`dom base css: ${base.code.length} bytes, ${baseGzip} gzip (budget ${baseBudget.minified} bytes, ${baseBudget.gzip} gzip)${baseOver ? ', OVER' : ''}`);
if (baseOver) failed = true;

if (failed) {
  console.error('\nOne or more packages are over budget.');
  process.exit(1);
}

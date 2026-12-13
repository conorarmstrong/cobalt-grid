import { build } from 'esbuild';
import path from 'node:path';
const root = process.cwd();
const r = await build({
  entryPoints: { main: path.join(root, 'packages/web-components/src/index.ts') },
  outdir: path.join(root, 'dist-size-x'), absWorkingDir: root, bundle: true, splitting: true, metafile: true, minify: true, write: false, format: 'esm', platform: 'browser', target: 'es2022', legalComments: 'none',
  define: { 'process.env.NODE_ENV': '"production"', __COBALT_DEV__: 'false' }, loader: { '.css': 'empty' }, logLevel: 'error',
});
const meta = r.metafile;
const entry = Object.keys(meta.outputs).find((k) => /(^|\/)main\.js$/.test(k));
const seen = new Set(); const inputs = {};
const walk = (n) => { if (seen.has(n)) return; seen.add(n); for (const [f, v] of Object.entries(meta.outputs[n].inputs)) inputs[f] = (inputs[f] ?? 0) + v.bytesInOutput; for (const i of meta.outputs[n].imports) if (i.kind === 'import-statement' && !i.external) walk(i.path); };
walk(entry);
const out = Object.entries(inputs).sort((a, b) => b[1] - a[1]);
console.log(JSON.stringify(Object.fromEntries(out)));

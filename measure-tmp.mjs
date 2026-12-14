import { build } from 'esbuild';
import { gzipSync } from 'node:zlib';
import path from 'node:path';
const root = process.cwd();
const entry = process.argv[2] ?? 'packages/web-components/src/index.ts';
const r = await build({
  entryPoints: { main: path.join(root, entry) }, outdir: path.join(root, 'dist-size'), absWorkingDir: root, bundle: true, splitting: true, metafile: true, minify: true, write: false, format: 'esm', platform: 'browser', target: 'es2022', legalComments: 'none',
  define: { 'process.env.NODE_ENV': '"production"', __COBALT_DEV__: 'false' }, loader: { '.css': 'empty' }, logLevel: 'error',
});
const files = new Map(r.outputFiles.map((f) => [path.relative(root, f.path), f.contents]));
const main = Object.keys(r.metafile.outputs).find((k) => /(^|\/)main\.js$/.test(k));
const seen = new Set(); let gz = 0, min = 0;
const walk = (n) => { if (seen.has(n)) return; seen.add(n); min += files.get(n).length; gz += gzipSync(files.get(n)).length; for (const i of r.metafile.outputs[n].imports) if (i.kind === 'import-statement' && !i.external) walk(i.path); };
walk(main);
console.log(min, gz);

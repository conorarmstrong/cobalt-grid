import { build } from 'esbuild';
import { gzipSync } from 'node:zlib';
import path from 'node:path';
const root = process.cwd();
const r = await build({
  entryPoints: { main: path.join(root, 'packages/web-components/src/index.ts') },
  outdir: path.join(root, 'dist-size-x'), absWorkingDir: root, bundle: true, splitting: true, metafile: true, minify: true, write: false, format: 'esm', platform: 'browser', target: 'es2022', legalComments: 'none',
  define: { 'process.env.NODE_ENV': '"production"', __COBALT_DEV__: 'false' }, loader: { '.css': 'empty' }, logLevel: 'error',
});
const meta = r.metafile; const files = new Map(r.outputFiles.map((f) => [path.relative(root, f.path), f.contents]));
const entry = Object.keys(meta.outputs).find((k) => /(^|\/)main\.js$/.test(k));
const seen = new Set();
const walk = (n) => { if (seen.has(n)) return; seen.add(n); const c = files.get(n); const ins = Object.entries(meta.outputs[n].inputs).sort((a,b)=>b[1].bytesInOutput-a[1].bytesInOutput).slice(0,4).map(([f,v])=>f.split('/').slice(-2).join('/')+':'+v.bytesInOutput);
  console.log(n.split('/').pop(), c.length, gzipSync(c).length, ins.join(' ')); for (const i of meta.outputs[n].imports) if (i.kind === 'import-statement' && !i.external) walk(i.path); };
walk(entry);
console.log('---');
const target = Object.keys(meta.outputs).find((k) => meta.outputs[k].inputs && Object.keys(meta.outputs[k].inputs).some((f) => f.endsWith('internal/column-locks.js')));
console.log('chunk', target);
for (const [k, v] of Object.entries(meta.outputs)) if (v.imports.some((i) => i.path === target)) console.log('imported by', k, seen.has(k) ? 'FIRST' : 'lazy', Object.keys(v.inputs).slice(0, 3).join(' '));

// Emits dist/cobalt-grid.bundle.js: one minified ES module with @cobalt-grid/core inlined.
// Run after tsc and after @cobalt-grid/core is built. An optional argument sets the output path.
import { build } from 'esbuild';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outfile = process.argv[2] ? path.resolve(process.argv[2]) : path.join(root, 'dist/cobalt-grid.bundle.js');

await build({
  entryPoints: [path.join(root, 'src/index.ts')],
  outfile,
  bundle: true,
  minify: true,
  format: 'esm',
  platform: 'browser',
  target: 'es2022',
  legalComments: 'none',
  logLevel: 'warning',
});

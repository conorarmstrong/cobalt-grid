// Emits two builds of the element for a plain web page, both with @cobalt-grid/core inlined.
//   dist/standalone/cobalt-grid.js   loads the files in dist/standalone/chunks when it needs them
//   dist/cobalt-grid.bundle.js       everything in one file
//   dist/cobalt-theme-designer.bundle.js   the theme designer and the element in one file
// Run after tsc and after @cobalt-grid/core is built. An optional argument sets the output path of
// the single file, and then only that one is built.
import { build } from 'esbuild';
import { rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const only = process.argv[2];
const outfile = only ? path.resolve(only) : path.join(root, 'dist/cobalt-grid.bundle.js');
const standalone = path.join(root, 'dist/standalone');

const shared = {
  bundle: true,
  minify: true,
  format: 'esm',
  platform: 'browser',
  target: 'es2022',
  legalComments: 'none',
  define: { 'process.env.NODE_ENV': '"production"', __COBALT_DEV__: 'false' },
  logLevel: 'warning',
};

await build({ ...shared, entryPoints: [path.join(root, 'src/index.ts')], outfile });

if (!only) {
  // The theme designer with the element inside it, for a page with no bundler
  await build({ ...shared, entryPoints: [path.join(root, 'src/designer.ts')], outfile: path.join(root, 'dist/cobalt-theme-designer.bundle.js') });

  // Chunk names change with their content, so old ones would pile up
  rmSync(standalone, { recursive: true, force: true });
  await build({
    ...shared,
    entryPoints: { 'cobalt-grid': path.join(root, 'src/index.ts') },
    outdir: standalone,
    splitting: true,
    chunkNames: 'chunks/[name]-[hash]',
  });
}

// Minifies the stylesheets into dist/styles. The layered file imports ./cobalt-grid.css, so both go to one folder.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { transform } from 'esbuild';

const here = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(here, 'dist/styles');
mkdirSync(outDir, { recursive: true });
for (const name of ['cobalt-grid.css', 'cobalt-grid.layered.css']) {
  const source = readFileSync(path.join(here, 'src/styles', name), 'utf8');
  const { code } = await transform(source, { loader: 'css', minify: true, legalComments: 'none' });
  writeFileSync(path.join(outDir, name), code);
}

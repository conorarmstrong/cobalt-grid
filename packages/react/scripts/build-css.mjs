// Minifies the stylesheets into dist/styles. The layered file imports ./cobalt-grid.css, so both go to one folder.
// cobalt-grid.css is the parts in packages/dom/src/css joined in order.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { transform } from 'esbuild';
import { concatCss } from '../../dom/scripts/css.mjs';

const here = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(here, 'dist/styles');
mkdirSync(outDir, { recursive: true });
for (const name of ['cobalt-grid.css', 'cobalt-grid.layered.css']) {
  const source = name === 'cobalt-grid.css' ? concatCss() : readFileSync(path.join(here, 'src/styles', name), 'utf8');
  const { code } = await transform(source, { loader: 'css', minify: true, legalComments: 'none' });
  writeFileSync(path.join(outDir, name), code);
}

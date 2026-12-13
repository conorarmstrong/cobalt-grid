// tsc only emits the .ts files. The component source and its hand-written types go beside them.
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const here = path.resolve(import.meta.dirname, '..');
for (const file of ['CobaltGrid.svelte', 'Slot.svelte', 'CobaltGrid.svelte.d.ts']) {
  copyFileSync(path.join(here, 'src', file), path.join(here, 'dist', file));
}

// Node16 resolution looks for CobaltGrid.d.svelte.ts when a declaration imports a .svelte file. The hand-written
// declaration is CobaltGrid.svelte.d.ts, which the .js spelling finds in every resolution mode.
const types = path.join(here, 'dist', 'index.d.ts');
writeFileSync(types, readFileSync(types, 'utf8').replace("'./CobaltGrid.svelte'", "'./CobaltGrid.svelte.js'"));

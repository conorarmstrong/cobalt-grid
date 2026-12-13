// tsc only emits the .ts files. The component source and its hand-written types go beside them.
import { copyFileSync } from 'node:fs';
import path from 'node:path';

const here = path.resolve(import.meta.dirname, '..');
for (const file of ['CobaltGrid.svelte', 'Slot.svelte', 'CobaltGrid.svelte.d.ts']) {
  copyFileSync(path.join(here, 'src', file), path.join(here, 'dist', file));
}

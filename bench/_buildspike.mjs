import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
const here = path.dirname(fileURLToPath(import.meta.url));
const spikeRoot = path.join(here, 'spike');
await build({ root: spikeRoot, configFile: path.join(spikeRoot, 'vite.config.ts'), logLevel: 'error', build: { outDir: path.join(os.tmpdir(), 'cobalt-grid-spike-dist3'), emptyOutDir: true } });

// Shared helper: packs the publishable packages into a directory.
// Run `npm run build:packages` first. Never publishes anything.
import { execFileSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import path from 'node:path';

// Dependency order: core first.
export const PACKAGES = ['core', 'dom', 'react', 'web-components', 'vue', 'svelte', 'solid', 'preact', 'lit', 'angular', 'sync', 'codemod', 'mcp'];

export function packAll(destination) {
  for (const name of PACKAGES) {
    execFileSync(
      'npm',
      ['pack', `--workspace=@cobalt-grid/${name}`, '--pack-destination', destination, '--silent'],
      { stdio: ['ignore', 'ignore', 'inherit'] },
    );
  }
  return readdirSync(destination)
    .filter((f) => f.endsWith('.tgz'))
    .map((f) => path.join(destination, f));
}

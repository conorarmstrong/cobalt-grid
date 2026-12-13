import { existsSync } from 'node:fs';
import path from 'node:path';

export interface Paths {
  /** The folder the docs are read from. */
  docsDir: string;
  /** The folder that holds `examples/starters` and `apps/demos/src/demos`. */
  examplesRoot: string;
  /** Where the docs came from, for the error message. */
  source: 'flag' | 'env' | 'bundled' | 'clone';
}

/**
 * Finds the docs and the examples. Order: `--docs`, then `COBALT_GRID_DOCS`, then the copy
 * bundled in `dist/docs` at build, then the `docs` folder of a clone (`packages/mcp/dist` is
 * three levels below the repository root). `moduleDir` is the folder of `cli.js`.
 */
export function resolvePaths(argv: string[], env: Record<string, string | undefined>, moduleDir: string): Paths {
  const bundledDocs = path.join(moduleDir, 'docs');
  const bundledExamples = path.join(moduleDir, 'examples');
  const cloneRoot = path.resolve(moduleDir, '..', '..', '..');
  const examplesRoot = existsSync(bundledExamples) ? bundledExamples : cloneRoot;
  const i = argv.indexOf('--docs');
  if (i >= 0 && argv[i + 1]) return { docsDir: path.resolve(argv[i + 1]), examplesRoot, source: 'flag' };
  if (env.COBALT_GRID_DOCS) return { docsDir: path.resolve(env.COBALT_GRID_DOCS), examplesRoot, source: 'env' };
  if (existsSync(bundledDocs)) return { docsDir: bundledDocs, examplesRoot, source: 'bundled' };
  return { docsDir: path.join(cloneRoot, 'docs'), examplesRoot, source: 'clone' };
}

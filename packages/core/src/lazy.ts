// Parts of the library that are downloaded the first time they are needed. A bundler turns each
// `import()` into a separate file.

import { enterprisePart, exportPart, formulasPart, inferPart, pipelinePart, textPart } from './internal/lazy-parts.js';

export type LazyStatus = 'idle' | 'loading' | 'ready' | 'failed';

export type CorePart = 'formulas' | 'export' | 'enterprise' | 'infer' | 'pipeline' | 'text';

/**
 * Loads parts of the library before they are needed, so nothing waits for them later. With no
 * names it loads them all. The promise rejects when a part cannot be loaded.
 */
export async function preload(...parts: CorePart[]): Promise<void> {
  const all = { formulas: formulasPart, export: exportPart, enterprise: enterprisePart, infer: inferPart, pipeline: pipelinePart, text: textPart };
  const names = parts.length > 0 ? parts : (Object.keys(all) as CorePart[]);
  await Promise.all(names.map((name) => all[name].preload()));
}

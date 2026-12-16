// @vitest-environment node
import { tmpdir } from 'node:os';
import path from 'node:path';
import { build } from 'esbuild';
import { describe, expect, it } from 'vitest';

describe('standalone build', () => {
  it('holds no formula evaluator or export writer in what loads first', async () => {
    const core = path.resolve(__dirname, '../../../core/src/index.ts');
    const result = await build({
      entryPoints: [path.resolve(__dirname, '../index.ts')],
      bundle: true,
      splitting: true,
      minify: true,
      format: 'esm',
      outdir: path.join(tmpdir(), 'cg-split'),
      write: false,
      metafile: true,
      alias: {
        '@cobalt-grid/core/internal/charts': path.resolve(path.dirname(core), 'internal/charts.ts'),
        '@cobalt-grid/core/internal/pivot-panel': path.resolve(path.dirname(core), 'internal/pivot-panel.ts'),
        '@cobalt-grid/core/internal/side-bar': path.resolve(path.dirname(core), 'internal/side-bar.ts'),
        '@cobalt-grid/core/internal/import-file': path.resolve(path.dirname(core), 'internal/import-file.ts'),
        '@cobalt-grid/core/internal/lazy': path.resolve(path.dirname(core), 'internal/lazy.ts'),
        '@cobalt-grid/core/internal/filter-compound': path.resolve(path.dirname(core), 'internal/filter-compound.ts'),
        '@cobalt-grid/core/internal/filter-expression': path.resolve(path.dirname(core), 'internal/filter-expression.ts'),
        '@cobalt-grid/core/internal/column-rules': path.resolve(path.dirname(core), 'internal/column-rules.ts'),
        '@cobalt-grid/core/internal/state-changes': path.resolve(path.dirname(core), 'internal/state-changes.ts'),
        '@cobalt-grid/core/internal/formula-edit': path.resolve(path.dirname(core), 'internal/formula-edit.ts'),
        '@cobalt-grid/core/internal': path.resolve(path.dirname(core), 'internal.ts'),
        '@cobalt-grid/core': core,
      },
    });
    const outs = result.metafile.outputs;
    const first = new Set<string>();
    const walk = (name: string) => {
      if (first.has(name)) return;
      first.add(name);
      for (const i of outs[name]!.imports) if (i.kind === 'import-statement') walk(i.path);
    };
    walk(Object.keys(outs).find((k) => outs[k]!.entryPoint?.endsWith('web-components/src/index.ts'))!);
    const files = [...first].flatMap((name) => Object.entries(outs[name]!.inputs).filter(([, i]) => i.bytesInOutput > 0).map(([f]) => path.basename(f)));
    expect(files).toContain('grid-engine.ts');
    for (const lazy of ['formula-engine.ts', 'io-engine.ts', 'pdf-export.ts']) expect(files).not.toContain(lazy);
  });
});

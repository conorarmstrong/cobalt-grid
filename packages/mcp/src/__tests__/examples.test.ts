import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import { DocStore, ExampleStore, extractSnippets, handleMessage, resolvePaths, selectExampleFiles } from '../index';

const put = (file: string, text: string) => {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
};

/** A folder shaped like an installed package: dist/cli.js beside dist/docs and dist/examples. */
function installedLayout() {
  const dist = path.join(mkdtempSync(path.join(tmpdir(), 'cg-mcp-pkg-')), 'node_modules', '@cobalt-grid', 'mcp', 'dist');
  put(path.join(dist, 'docs', 'API.md'), '# API\n\n| `bundledProp` | Only in the bundle. |\n');
  put(path.join(dist, 'docs', 'skills', 'cobalt-grid', 'SKILL.md'), '# Skill\n\nUse the grid.\n');
  put(
    path.join(dist, 'examples', 'examples', 'starters', 'react-live', 'src', 'App.tsx'),
    'export const App = () => <CobaltGrid rows={live} />;\n',
  );
  put(
    path.join(dist, 'examples', 'apps', 'demos', 'src', 'demos', 'PivotDemo.tsx'),
    ['import x from "y";', 'function Demo() {', '  // snippet:start', '  const pivot = { rows: ["region"], values: ["sales"] };', '  // snippet:end', '}'].join('\n'),
  );
  return dist;
}

describe('resolvePaths', () => {
  it('reads the bundled docs when run from an installed layout', () => {
    const dist = installedLayout();
    const p = resolvePaths(['node', 'cli.js'], {}, dist);
    expect(p.source).toBe('bundled');
    expect(p.docsDir).toBe(path.join(dist, 'docs'));
    expect(p.examplesRoot).toBe(path.join(dist, 'examples'));
    const store = new DocStore(p.docsDir);
    expect(store.docs.map((d) => d.name).sort()).toEqual(['API.md', 'skills/cobalt-grid/SKILL.md']);
    expect(store.findApi('bundledProp')).toHaveLength(1);
  });

  it('lets --docs and COBALT_GRID_DOCS override the bundled copy, the flag first', () => {
    const dist = installedLayout();
    const flag = resolvePaths(['node', 'cli.js', '--docs', '/x/flag'], { COBALT_GRID_DOCS: '/x/env' }, dist);
    expect(flag).toMatchObject({ docsDir: path.resolve('/x/flag'), source: 'flag' });
    const env = resolvePaths(['node', 'cli.js'], { COBALT_GRID_DOCS: '/x/env' }, dist);
    expect(env).toMatchObject({ docsDir: path.resolve('/x/env'), source: 'env' });
  });

  it('falls back to the docs of a clone when nothing is bundled', () => {
    const repo = mkdtempSync(path.join(tmpdir(), 'cg-mcp-clone-'));
    const dist = path.join(repo, 'packages', 'mcp', 'dist');
    mkdirSync(dist, { recursive: true });
    const p = resolvePaths(['node', 'cli.js'], {}, dist);
    expect(p).toMatchObject({ docsDir: path.join(repo, 'docs'), examplesRoot: repo, source: 'clone' });
  });
});

describe('extractSnippets', () => {
  it('returns each marked part, dedented, and nothing without markers', () => {
    const text = ['a', '  // snippet:start', '    one();', '    two();', '  // snippet:end', 'b', '{/* snippet:start */}', '<Grid />', '{/* snippet:end */}'].join('\n');
    expect(extractSnippets(text)).toEqual(['one();\ntwo();', '<Grid />']);
    expect(extractSnippets('no markers')).toEqual([]);
  });
});

describe('ExampleStore', () => {
  const dist = installedLayout();
  const store = new ExampleStore(path.join(dist, 'examples'));

  it('finds starters and demos, with the repository path', () => {
    expect(store.examples.map((e) => e.path).sort()).toEqual([
      'apps/demos/src/demos/PivotDemo.tsx',
      'examples/starters/react-live/src/App.tsx',
    ]);
  });

  it('uses the marked part of a demo, and the whole file of a starter', () => {
    const demo = store.examples.find((e) => e.kind === 'demo')!;
    expect(demo.code).toBe('const pivot = { rows: ["region"], values: ["sales"] };');
    expect(demo.trimmed).toBe(true);
    const starter = store.examples.find((e) => e.kind === 'starter')!;
    expect(starter.code).toContain('<CobaltGrid rows={live} />');
    expect(starter.trimmed).toBe(false);
  });

  it('ranks by name first', () => {
    expect(store.search('pivot')[0].path).toContain('PivotDemo');
    expect(store.search('live data')[0].path).toContain('react-live');
    expect(store.search('zzzz')).toEqual([]);
  });

  it('trims a long file and skips a long demo without markers', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'cg-mcp-ex-'));
    put(path.join(root, 'examples', 'starters', 'big', 'src', 'App.tsx'), Array.from({ length: 800 }, (_, i) => `const a${i} = ${i};`).join('\n'));
    put(path.join(root, 'apps', 'demos', 'src', 'demos', 'HugeDemo.tsx'), 'x'.repeat(9000));
    put(path.join(root, 'apps', 'demos', 'src', 'demos', 'SmallDemo.tsx'), 'export const small = 1;\n');
    expect(selectExampleFiles(root).sort()).toEqual(['apps/demos/src/demos/SmallDemo.tsx', 'examples/starters/big/src/App.tsx']);
    const big = new ExampleStore(root).examples.find((e) => e.kind === 'starter')!;
    expect(big.trimmed).toBe(true);
    expect(big.code.length).toBeLessThan(6100);
    expect(big.code.endsWith('// ... trimmed')).toBe(true);
  });

  it('is empty without the folders', () => {
    expect(new ExampleStore(mkdtempSync(path.join(tmpdir(), 'cg-mcp-none-'))).examples).toEqual([]);
  });
});

describe('get_example tool', () => {
  const dist = installedLayout();
  const docs = new DocStore(path.join(dist, 'docs'));
  const examples = new ExampleStore(path.join(dist, 'examples'));
  const call = (args: Record<string, unknown>, ex: ExampleStore | null = examples) =>
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (handleMessage(docs, { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'get_example', arguments: args } }, ex ?? undefined) as any).result;

  it('is listed', () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const r = handleMessage(docs, { jsonrpc: '2.0', id: 1, method: 'tools/list' }) as any;
    expect(r.result.tools.map((t: { name: string }) => t.name)).toContain('get_example');
  });

  it('returns code with its source path', () => {
    const r = call({ query: 'pivot' });
    expect(r.isError).toBeUndefined();
    expect(r.content[0].text).toContain('Source: apps/demos/src/demos/PivotDemo.tsx');
    expect(r.content[0].text).toContain('values: ["sales"]');
  });

  it('reports no match, a missing query and missing examples', () => {
    expect(call({ query: 'zzzz' }).content[0].text).toContain('No example matches');
    expect(call({}).isError).toBe(true);
    expect(call({ query: 'pivot' }, null).isError).toBe(true);
  });
});

describe('the repository', () => {
  const repo = path.resolve(__dirname, '..', '..', '..', '..');
  it('has examples a clone can serve', () => {
    const store = new ExampleStore(repo);
    expect(store.examples.some((e) => e.kind === 'starter')).toBe(true);
    expect(store.search('server side rows')[0].path).toMatch(/ServerSide|server-side/);
  });
  it('reports the package version from the server', () => {
    const pkg = JSON.parse(readFileSync(path.join(repo, 'packages', 'mcp', 'package.json'), 'utf8'));
    const docs = new DocStore(path.join(repo, 'docs'));
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const r = handleMessage(docs, { jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }) as any;
    expect(r.result.serverInfo.version).toBe(pkg.version);
  });
});

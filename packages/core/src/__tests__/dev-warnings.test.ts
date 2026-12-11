import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { GridEngine } from '../grid-engine.js';

let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  vi.resetModules();
  warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.unstubAllEnvs();
  warn.mockRestore();
});

async function fresh() {
  return (await import('../grid-engine.js')).GridEngine;
}
const tick = () => new Promise((r) => setTimeout(r, 200));
const text = () => warn.mock.calls.map((c: unknown[]) => String(c[0])).join('\n');

it('says nothing outside development', async () => {
  vi.stubEnv('NODE_ENV', 'production');
  const E = await fresh();
  new E({ columns: [{ key: 'a', title: 'A' }, { key: 'a', title: 'B' }], rows: [{ id: 1 }, { id: 1 }] });
  await tick();
  expect(warn).not.toHaveBeenCalled();
});

it('warns once for repeated column and row keys and for rows without an id', async () => {
  vi.stubEnv('NODE_ENV', 'development');
  const E = await fresh();
  const cols = [{ key: 'a', title: 'A' }, { key: 'a', title: 'B' }];
  const e = new E<Record<string, unknown>>({ columns: cols, rows: [{ id: 1 }, { id: 1 }, { x: 1 }] });
  await tick();
  e.setRows([{ id: 1 }, { id: 1 }]);
  await tick();
  const t = text();
  expect(t).toContain('share the key "a"');
  expect(t).toContain('Two rows share the key');
  expect(t).toContain('no `id`');
  expect(warn.mock.calls.filter((c: unknown[]) => String(c[0]).includes('Two rows share')).length).toBe(1);
});

it('warns about tree data without a path and grouping on a missing column', async () => {
  vi.stubEnv('NODE_ENV', 'development');
  const E = await fresh();
  const e = new E<{ id: number }>({ columns: [{ key: 'id', title: 'Id' }], rows: [{ id: 1 }] });
  e.setTreeData({ enabled: true });
  e.setGrouping({ columns: ['nope'] });
  await tick();
  expect(text()).toContain('`treeData` is on');
  expect(text()).toContain('column "nope"');
});

it('does not throw when console.warn does', async () => {
  vi.stubEnv('NODE_ENV', 'development');
  warn.mockImplementation(() => {
    throw new Error('boom');
  });
  const E = await fresh();
  expect(() => new E({ columns: [{ key: 'a', title: 'A' }, { key: 'a', title: 'A' }], rows: [] })).not.toThrow();
  await tick();
});
void GridEngine;

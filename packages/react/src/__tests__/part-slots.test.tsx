import { afterEach, describe, expect, it, vi } from 'vitest';

// A lazy part downloads on its own schedule, which is slower while other test files run
vi.setConfig({ testTimeout: 30_000 });

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const cleanup: Array<() => void> = [];
afterEach(() => {
  cleanup.splice(0).forEach((fn) => fn());
  document.body.innerHTML = '';
});

/** A value for each trigger prop that switches its part on */
const SAMPLE: Record<string, unknown> = {
  mergedCells: [{ rowId: 1, colKey: 'a', rowSpan: 1, colSpan: 2 }],
  conditionalFormats: [{ id: 'f', operator: 'greaterThan', value: 1, columns: ['a'], style: { color: '#fff' } }],
  colourScales: [{ id: 's', columns: ['a'], colours: ['#ffffff', '#00aa00'] }],
  overlays: [{ id: 'o', anchor: { type: 'cell', rowId: 1, colKey: 'a' }, content: 'o' }],
  enableCellNotes: true,
  enableMergeCells: true,
  enableConditionalFormatting: true,
  onColumnsEdited: () => undefined,
  onColumnRenamed: () => undefined,
  onColumnMoved: () => undefined,
  onColumnResized: () => undefined,
  onColumnPinned: () => undefined,
  onColumnVisibilityChanged: () => undefined,
  detailGrid: { columns: [{ key: 'a', title: 'A' }], getRows: () => [] },
};

// Each test starts with nothing loaded. `vitest.setup.ts` loads everything for the other files.
async function cold() {
  vi.resetModules();
  const React = await import('react');
  const { createRoot } = await import('react-dom/client');
  const lib = await import('../index');
  const registry = await import('../components/partRegistry');
  const triggers = await import('../components/partTriggers');
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  cleanup.push(() => React.act(() => root.unmount()));
  const mount = (props: Record<string, unknown>) =>
    React.act(async () => root.render(<lib.CobaltGrid rows={[{ id: 1, a: 2 }]} columns={[{ key: 'a', title: 'A' }]} getRowId={(r: { id: number }) => r.id} {...props} />));
  return { lib, registry, triggers, mount };
}

async function cold2() {
  const c = await cold();
  const React = await import('react');
  return { ...c, React };
}

describe('the registry and the triggers', () => {
  it('name the same parts', async () => {
    const { registry, triggers } = await cold();
    expect(Object.keys(triggers.PART_PROPS).sort()).toEqual(Object.keys(registry.PARTS).sort());
  });

  it('take no prop twice, and each has a sample here', async () => {
    const { triggers } = await cold();
    const all = Object.values(triggers.PART_PROPS).flat();
    expect(new Set(all).size).toBe(all.length);
    for (const k of all) expect(SAMPLE, `add a sample for ${k}`).toHaveProperty(k);
  });

  it('start no part for a grid with none of the props, or with empty lists', async () => {
    const { registry, mount } = await cold();
    await mount({ mergedCells: [], conditionalFormats: [], colourScales: [], overlays: [], enableCellNotes: false });
    await new Promise((r) => setTimeout(r, 50));
    for (const p of Object.values(registry.PARTS)) expect(p.status()).toBe('idle');
  });

  it('load a part for each prop that switches it on, and for no other part', async () => {
    const { triggers } = await cold();
    for (const [name, props] of Object.entries(triggers.PART_PROPS)) {
      for (const prop of props) {
        const run = await cold();
        await run.mount({ [prop]: SAMPLE[prop] });
        await vi.waitFor(() => expect(run.registry.PARTS[name as keyof typeof run.registry.PARTS].status()).toBe('ready'), { timeout: 8000 });
        for (const [other, part] of Object.entries(run.registry.PARTS)) if (other !== name) expect(part.status(), `${prop} loaded ${other}`).toBe('idle');
      }
    }
  });

  it('load the row extras when flashCells is called, and flash once they are in', async () => {
    const run = await cold();
    let api: { flashCells: (c: { rowId: number; colKey: string }[]) => void } | undefined;
    await run.mount({ apiRef: { current: null }, onGridReady: (a: never) => (api = a) });
    expect(run.registry.rowExtrasPart.status()).toBe('idle');
    await (await import('react')).act(async () => api!.flashCells([{ rowId: 1, colKey: 'a' }]));
    await vi.waitFor(() => expect(document.querySelector('.cg-flash')).not.toBeNull(), { timeout: 8000 });
    expect(run.registry.rowExtrasPart.status()).toBe('ready');
  });

  it('are loaded by preload() with no names', async () => {
    const { lib, registry } = await cold();
    await lib.preload();
    for (const p of Object.values(registry.PARTS)) expect(p.status()).toBe('ready');
  });

  it('give no public part name', async () => {
    const { registry, triggers } = await cold();
    const src = (await import('node:fs')).readFileSync(`${__dirname}/../components/lazyParts.ts`, 'utf8');
    const union = /export type GridPart = ([^;]*);/.exec(src)![1];
    for (const name of Object.keys(registry.PARTS)) expect(union).not.toContain(`'${name}'`);
    expect(Object.keys(triggers.PART_PROPS).length).toBeGreaterThan(0);
  });

  it('report a column change made before the columnEvents part loaded, once it has', async () => {
    const { React, registry, lib, mount } = await cold2();
    const onColumnMoved = vi.fn();
    const apiRef = { current: null as { engine: { moveColumn: (a: string, b: string, p?: 'before' | 'after') => void } } | null };
    await mount({ onColumnMoved, apiRef, columns: [{ key: 'a', title: 'A' }, { key: 'b', title: 'B' }] });
    // The part is still loading, and the app moves a column through the engine
    expect(registry.PARTS.columnEvents.status()).not.toBe('ready');
    await React.act(async () => apiRef.current!.engine.moveColumn('a', 'b', 'after'));
    await vi.waitFor(() => expect(onColumnMoved).toHaveBeenCalledTimes(1), { timeout: 8000 });
    expect(onColumnMoved.mock.calls[0]![0].colKey).toBe('a');
    void lib;
  });
});

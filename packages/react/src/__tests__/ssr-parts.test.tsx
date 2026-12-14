// @vitest-environment node
import React, { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToString } from 'react-dom/server';
import { hydrateRoot } from 'react-dom/client';
import { JSDOM } from 'jsdom';

type Row = { id: string; name: string; score: number };
const ROWS: Row[] = [
  { id: 'a', name: 'Cee', score: 1 },
  { id: 'b', name: 'Aye', score: 3 },
  { id: 'c', name: 'Bee', score: 2 },
];
const COLUMNS = [
  { key: 'name', title: 'Name' },
  { key: 'score', title: 'Score', dataType: 'number' as const },
];
const SORTED = ['Cee', 'Bee', 'Aye'];
const AS_GIVEN = ['Cee', 'Aye', 'Bee'];
const sortProps = { rows: ROWS, columns: COLUMNS, getRowId: (r: Row) => r.id, sortModel: [{ colKey: 'score', direction: 'asc' as const }] };

/** A page of its own: modules that have loaded nothing, and the parts it chooses to load. */
async function page(load: Array<'pipeline'>) {
  vi.resetModules();
  const lib = await import('../index');
  const core = await import('@cobalt-grid/core/internal');
  const parts = { pipeline: core.pipelinePart };
  for (const name of load) await parts[name].load();
  return { lib, parts };
}

const names = (el: Element): string[] =>
  [...el.querySelectorAll('.cg-row .cg-cell[data-ci="0"]')].map((c) => c.textContent ?? '');

function openDom(html: string) {
  const dom = new JSDOM(`<!doctype html><body><div id="root">${html}</div></body>`, { pretendToBeVisual: true });
  const g = globalThis as Record<string, unknown>;
  g.window = dom.window;
  g.document = dom.window.document;
  g.HTMLElement = dom.window.HTMLElement;
  g.Node = dom.window.Node;
  g.Element = dom.window.Element;
  g.MouseEvent = dom.window.MouseEvent;
  g.Event = dom.window.Event;
  g.MutationObserver = dom.window.MutationObserver;
  Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });
  g.requestAnimationFrame = dom.window.requestAnimationFrame.bind(dom.window);
  g.cancelAnimationFrame = dom.window.cancelAnimationFrame.bind(dom.window);
  g.IS_REACT_ACT_ENVIRONMENT = true;
  return dom.window.document.getElementById('root')!;
}

describe('hydrating server markup that was laid out with a part', () => {
  afterEach(async () => {
    // Parts that load at idle need the page they were asked for
    await new Promise((r) => setTimeout(r, 100));
    for (const k of ['window', 'document', 'navigator', 'HTMLElement', 'Node', 'Element', 'MutationObserver', 'MouseEvent', 'Event', 'requestAnimationFrame', 'cancelAnimationFrame']) {
      delete (globalThis as Record<string, unknown>)[k];
    }
    vi.restoreAllMocks();
  });
  beforeEach(() => {
    expect(typeof window).toBe('undefined');
  });

  async function hydrate(html: string, client: Awaited<ReturnType<typeof page>>, props: Record<string, unknown>, gate?: Promise<void>) {
    const { lib, parts } = client;
    if (gate) {
      for (const p of [parts.pipeline]) {
        const real = p.load.bind(p);
        p.load = () => gate.then(real);
      }
    }
    const container = openDom(html);
    const errors: unknown[] = [];
    vi.spyOn(console, 'error').mockImplementation((...a) => void errors.push(a));
    const Grid = lib.CobaltGrid as React.ComponentType<Record<string, unknown>>;
    const root = await act(async () => hydrateRoot(container, <Grid {...props} />, { onRecoverableError: (e) => errors.push(e) }));
    const render = (next: Record<string, unknown>) => act(async () => root.render(<Grid {...next} />));
    return { container, errors, root, render };
  }

  it('keeps the server order while a part the page lacks loads, then goes live', async () => {
    const server = await page(['pipeline']);
    const html = renderToString(<server.lib.CobaltGrid<Row> {...sortProps} />);
    expect(html).toMatch(/data-cg-parts="\S+ pipeline"/);
    const client = await page([]);
    let open!: () => void;
    const gate = new Promise<void>((r) => (open = r));
    const { container, errors, root, render } = await hydrate(html, client, sortProps, gate);
    // The part has not loaded: the markup is the server's, not the rows as they are given
    expect(names(container)).toEqual(SORTED);
    expect(client.parts.pipeline.get()).toBeUndefined();
    await act(async () => {
      open();
      await new Promise((r) => setTimeout(r, 30));
    });
    expect(client.parts.pipeline.get()).toBeDefined();
    expect(names(container)).toEqual(SORTED);
    // The grid is live: a new sort given to it is laid out
    await render({ ...sortProps, sortModel: [{ colKey: 'name', direction: 'asc' }] });
    expect(names(container)).toEqual(['Aye', 'Bee', 'Cee']);
    expect(errors).toEqual([]);
    await act(async () => root.unmount());
  });

  it('keeps going when the part cannot be loaded, with no loop', async () => {
    const server = await page(['pipeline']);
    const html = renderToString(<server.lib.CobaltGrid<Row> {...sortProps} />);
    vi.resetModules();
    vi.doMock('../../../core/src/pipeline-part.js', () => {
      throw new Error('offline');
    });
    const lib = await import('../index');
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const container = openDom(html);
    const Grid = lib.CobaltGrid as React.ComponentType<Record<string, unknown>>;
    const root = await act(async () => hydrateRoot(container, <Grid {...sortProps} />, { onRecoverableError: () => undefined }));
    await act(async () => {
      await new Promise((r) => setTimeout(r, 100));
    });
    expect(names(container)).toHaveLength(3);
    await act(async () => root.unmount());
    vi.doUnmock('../../../core/src/pipeline-part.js');
  });

  it('shows pending rows as the server did when the page has the part and the server did not', async () => {
    const server = await page([]);
    const html = renderToString(<server.lib.CobaltGrid<Row> {...sortProps} />);
    expect(html).toMatch(/data-cg-parts="[^" ]+"/);
    expect(names(openDom(html))).toEqual(AS_GIVEN);
    const client = await page(['pipeline']);
    const { container, errors, root } = await hydrate(html, client, sortProps);
    expect(errors).toEqual([]);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });
    // Once hydrated the held part is let go and the rows are sorted
    expect(names(container)).toEqual(SORTED);
    await act(async () => root.unmount());
  });

  it('matches when neither the server nor the page has the part', async () => {
    const server = await page([]);
    const html = renderToString(<server.lib.CobaltGrid<Row> {...sortProps} />);
    const client = await page([]);
    let open!: () => void;
    const gate = new Promise<void>((r) => (open = r));
    const { container, errors, root } = await hydrate(html, client, sortProps, gate);
    expect(errors).toEqual([]);
    expect(names(container)).toEqual(AS_GIVEN);
    await act(async () => {
      open();
      await new Promise((r) => setTimeout(r, 50));
    });
    expect(names(container)).toEqual(SORTED);
    await act(async () => root.unmount());
  });

  it('matches when both have the part', async () => {
    const server = await page(['pipeline']);
    const html = renderToString(<server.lib.CobaltGrid<Row> {...sortProps} />);
    const client = await page(['pipeline']);
    const { container, errors, root } = await hydrate(html, client, sortProps);
    expect(errors).toEqual([]);
    expect(names(container)).toEqual(SORTED);
    await act(async () => root.unmount());
  });
});

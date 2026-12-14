import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CobaltGridElement } from '../index';
import { S } from '../../../../e2e/element-selectors';

let tag = 0;

async function fresh() {
  vi.resetModules();
  const core = { ...(await import('@cobalt-grid/core')), ...(await import('@cobalt-grid/core/internal')) };
  const lib = await import('../index');
  // These tests are about the parts of the element. The shared view's own parts are in, so a cell is drawn in the turn it is asked for.
  await import('@cobalt-grid/dom/late-all');
  // A name can be taken once for the whole file, and these are new classes each time
  const name = `lazy-grid-${tag++}`;
  customElements.define(name, class extends lib.CobaltGridElement {});
  const mount = () => {
    const el = document.createElement(name) as CobaltGridElement;
    document.body.appendChild(el);
    el.columns = [{ key: 'a', title: 'A', dataType: 'number' }, { key: 'b', title: 'B', dataType: 'boolean' }, { key: 'c', title: 'C', dataType: 'number' }];
    el.rows = [{ id: 1, a: 2 }, { id: 2, a: 3, b: '=A1>1', c: '=A1+A2' }];
    const vp = el.shadowRoot!.querySelector(`${S.viewport}`) as HTMLElement;
    Object.defineProperty(vp, 'clientWidth', { configurable: true, get: () => 800 });
    Object.defineProperty(vp, 'clientHeight', { configurable: true, get: () => 300 });
    vp.dispatchEvent(new Event('scroll'));
    return el;
  };
  const cell = (el: CobaltGridElement, ci: number) => el.shadowRoot!.querySelector(`${S.row}[data-ri="1"] ${S.cell}[data-ci="${ci}"]`) as HTMLElement;
  return { core, lib, mount, cell };
}

afterEach(() => {
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('<cobalt-grid> loading its parts', () => {
  it('fetches formulas when it meets one', async () => {
    const { core, mount, cell } = await fresh();
    const el = mount();
    expect(cell(el, 2).textContent).toBe('…');
    // A boolean cell shows an unticked box until its formula is worked out, which is not a tick
    expect(cell(el, 1).querySelector('input')?.checked).toBe(false);
    await vi.waitFor(() => expect(core.formulasPart.status()).toBe('ready'));
    expect(cell(el, 2).textContent).toBe('5');
    expect(cell(el, 1).querySelector('input')!.checked).toBe(true);
  });

  it('has results at once after preload', async () => {
    const { lib, mount, cell } = await fresh();
    await lib.preload('formulas');
    expect(cell(mount(), 2).textContent).toBe('5');
  });

  it('catches up when it was out of the page while formulas loaded', async () => {
    const { core, mount, cell } = await fresh();
    const el = mount();
    el.remove();
    await core.formulasPart.load();
    document.body.appendChild(el);
    expect(cell(el, 2).textContent).toBe('5');
  });

  it('copies a formula that is not worked out yet as a formula', async () => {
    const { core, mount } = await fresh();
    vi.spyOn(core.formulasPart, 'request').mockImplementation(() => undefined);
    const el = mount();
    el.gridEngine.setSelectionRanges([{ start: { rowIndex: 1, colIndex: 2 }, end: { rowIndex: 1, colIndex: 2 } }]);
    expect(el.copySelection()).toBe('=A1+A2');
  });

  it('shows a message and a Retry button when a part cannot load', async () => {
    const { core, mount, cell } = await fresh();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    let ok = false;
    const real = core.formulasPart.load;
    Object.assign(
      core.formulasPart,
      core.createLazyPart('formulas', async () => {
        if (!ok) throw new Error('offline');
        return real();
      })
    );
    const el = mount();
    const status = el.shadowRoot!.querySelector('.status') as HTMLElement;
    await vi.waitFor(() => expect(status.textContent).toContain('could not be loaded'));
    ok = true;
    status.querySelector<HTMLButtonElement>('button')!.click();
    await vi.waitFor(() => expect(cell(el, 2).textContent).toBe('5'));
    expect(status.querySelector<HTMLElement>('button')!.parentElement!.hidden).toBe(true);
  });

  it('loads the writers for exportXLSX and exportPDF', async () => {
    const { core, mount } = await fresh();
    const el = mount();
    expect(core.exportPart.get()).toBeUndefined();
    expect((await el.exportXLSX()).length).toBeGreaterThan(400);
    expect((await el.exportPDF()).length).toBeGreaterThan(200);
  });
});

describe('<cobalt-grid> with a row feature whose code has not loaded', () => {
  it('shows the loading overlay and no rows, then the grouped rows', async () => {
    const { core, mount } = await fresh();
    vi.spyOn(core.enterprisePart, 'request').mockImplementation(() => undefined);
    const el = mount();
    const overlay = el.shadowRoot!.querySelector('.overlay') as HTMLElement;
    const engine = (el as unknown as { engine: { setGrouping(g: object): void; getState(): { visibleRows: Array<{ kind?: string }> } } }).engine;
    engine.setGrouping({ columns: ['a'], defaultExpanded: true });
    expect(engine.getState().visibleRows).toHaveLength(0);
    expect(overlay.hidden).toBe(false);
    expect(overlay.textContent).toBe('Loading');
    await core.enterprisePart.load();
    expect(overlay.hidden).toBe(true);
    expect(engine.getState().visibleRows.some((r) => r.kind === 'group')).toBe(true);
  });
});

describe('<cobalt-grid> asks for the filter and sort code at once', () => {
  it('when a quick search attribute is on as it connects', async () => {
    const { core, lib } = await fresh();
    const name = `lazy-grid-qs-${tag++}`;
    customElements.define(name, class extends lib.CobaltGridElement {});
    const el = document.createElement(name) as CobaltGridElement;
    el.setAttribute('quick-search', 'a');
    el.columns = [{ key: 'a', title: 'A' }];
    el.rows = [{ id: 1, a: 'a' }];
    document.body.appendChild(el);
    expect(core.pipelinePart.status()).toBe('loading');
    await core.pipelinePart.load();
    expect(el.shadowRoot!.querySelector<HTMLElement>('.overlay')!.hidden).toBe(true);
  });

  it('when a sort is set on its engine, and when it has no columns', async () => {
    const { core, mount } = await fresh();
    const el = mount();
    expect(core.pipelinePart.status()).toBe('idle');
    (el as unknown as { engine: { setSortModel(s: object[]): void } }).engine.setSortModel([{ colKey: 'a', direction: 'asc' }]);
    expect(core.pipelinePart.status()).toBe('loading');
    el.columns = [];
    expect(core.inferPart.status()).toBe('loading');
  });

  it('loads the filter and sort code and the column reader with preload()', async () => {
    const { core, lib } = await fresh();
    await lib.preload();
    expect(core.pipelinePart.preloaded()).toBe(true);
    expect(core.inferPart.preloaded()).toBe(true);
  });
});

describe('<cobalt-grid> rows that wait for the filter and sort code', () => {
  it('show as they are with no loading overlay, and an export waits for the sorted rows', async () => {
    const { core, mount } = await fresh();
    const el = mount();
    el.columns = [{ key: 'a', title: 'A', dataType: 'number' }];
    el.rows = [{ id: 1, a: 3 }, { id: 2, a: 1 }, { id: 3, a: 2 }];
    const engine = (el as unknown as { engine: { setSortModel(s: object[]): void; getState(): { visibleRows: Array<{ data: { a: number } }> } } }).engine;
    engine.setSortModel([{ colKey: 'a', direction: 'asc' }]);
    expect(engine.getState().visibleRows.map((r) => r.data.a)).toEqual([3, 1, 2]);
    expect(el.shadowRoot!.querySelector<HTMLElement>('.overlay')!.hidden).toBe(true);
    const written = (el as unknown as { exportAs(f: string): Promise<void> }).exportAs('csv');
    el.addEventListener('cobalt-export', (e) => expect((e as CustomEvent).detail.content.split(/\r?\n/).slice(1, 4)).toEqual(['1', '2', '3']), { once: true });
    await core.pipelinePart.load();
    expect(engine.getState().visibleRows.map((r) => r.data.a)).toEqual([1, 2, 3]);
    await written;
  });
});

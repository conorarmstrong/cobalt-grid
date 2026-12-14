import { afterEach, describe, expect, it, vi } from 'vitest';
import { PART_ATTRS, PART_METHODS, PART_PROPS } from '../ext/triggers';
import { PARTS } from '../ext/registry';
import { S } from '../../../../e2e/element-selectors';
import { drainParts } from './drain-parts';

// Each test loads the parts again, which is slow while other test files run
vi.setConfig({ testTimeout: 30_000 });
/** A part downloads on its own schedule, which is slower while other tests run */
const until = <R>(fn: () => R | Promise<R>) => vi.waitFor(fn, { timeout: 8000 });

type Row = Record<string, unknown>;
let tag = 0;

let lastParts: object | null = null;

afterEach(async () => {
  document.body.innerHTML = '';
  vi.restoreAllMocks();
  vi.doUnmock('../ext/triggers.js');
  vi.doUnmock('../ext/registry.js');
  await drainParts(lastParts);
});

const names = (pick: 'props' | 'attrs' | 'methods') => Object.values(PARTS).flatMap((p) => p[pick] ?? []);

describe('the names the first load holds', () => {
  it('are the names of the registry, in its order', () => {
    // On a failure paste these into ext/triggers.ts
    expect(PART_PROPS, `export const PART_PROPS: string[] = ${JSON.stringify(names('props'))};`).toEqual(names('props'));
    expect(PART_ATTRS, `export const PART_ATTRS: string[] = ${JSON.stringify(names('attrs'))};`).toEqual(names('attrs'));
    expect(PART_METHODS, `export const PART_METHODS: string[] = ${JSON.stringify(names('methods'))};`).toEqual(names('methods'));
  });

  it('are not taken by two parts, nor by the element itself', async () => {
    const all = [...names('props'), ...names('attrs'), ...names('methods')];
    expect(new Set(all).size).toBe(all.length);
    const { CobaltGridElement } = await import('../index');
    for (const n of names('props')) {
      // Each is defined once, by the loop over the names
      expect(Object.getOwnPropertyDescriptor(CobaltGridElement.prototype, n)?.set).toBeTypeOf('function');
    }
    for (const n of names('attrs')) expect(CobaltGridElement.observedAttributes).toContain(n);
  });

  it('name an event for every event a wrapper must take, with the cobalt prefix', () => {
    for (const p of Object.values(PARTS)) for (const e of p.events ?? []) expect(e).toMatch(/^cobalt-[a-z-]+$/);
  });
});

/** An element over a registry with one probe part, so the host is tested on its own. */
async function withProbe(install: (cx: import('../ext/host').PartCx) => import('../ext/host').PartHandle<Row> | void, extra: Partial<import('../ext/registry').PartDef> = {}) {
  vi.resetModules();
  const real = await vi.importActual<typeof import('../ext/triggers')>('../ext/triggers');
  vi.doMock('../ext/triggers.js', () => ({ PART_PROPS: [...real.PART_PROPS, 'probe'], PART_ATTRS: [...real.PART_ATTRS, 'probe-on'], PART_METHODS: [...real.PART_METHODS, 'probeRun'] }));
  const reg = await vi.importActual<typeof import('../ext/registry')>('../ext/registry');
  vi.doMock('../ext/registry.js', () => ({
    PARTS: { ...reg.PARTS, probe: { props: ['probe'], attrs: ['probe-on'], methods: ['probeRun'], events: ['cobalt-probe'], load: async () => ({ default: { install } }), ...extra } },
  }));
  const lib = await import('../index');
  lastParts = await import('../parts');
  await import('@cobalt-grid/dom/late-all');
  const name = `part-host-${tag++}`;
  customElements.define(name, class extends lib.CobaltGridElement {});
  const el = document.createElement(name) as import('../index').CobaltGridElement<Row> & Record<string, unknown>;
  document.body.appendChild(el);
  el.columns = [{ key: 'a', title: 'A', width: 100 }];
  el.rows = [{ id: 1, a: 1 }, { id: 2, a: 2 }];
  return { el };
}

describe('the part host', () => {
  it('loads nothing until a property of a part is set to something', async () => {
    const install = vi.fn();
    const { el } = await withProbe(install);
    el.probe = undefined;
    el.probe = false;
    await new Promise((r) => setTimeout(r, 20));
    expect(install).not.toHaveBeenCalled();
    el.probe = { x: 1 };
    await until(() => expect(install).toHaveBeenCalledTimes(1));
    expect(el.probe).toEqual({ x: 1 });
  });

  it('installs on an attribute, and tells the part about later changes', async () => {
    const update = vi.fn();
    const install = vi.fn(() => ({ update }));
    const { el } = await withProbe(install);
    el.setAttribute('probe-on', '');
    await until(() => expect(install).toHaveBeenCalledTimes(1));
    el.removeAttribute('probe-on');
    await until(() => expect(update).toHaveBeenCalledWith('probe-on'));
    el.probe = 5;
    await until(() => expect(update).toHaveBeenCalledWith('probe'));
    expect(install).toHaveBeenCalledTimes(1);
  });

  it('merges the options of a part into the draw, and the cell features load when it asks', async () => {
    let seen: unknown;
    const { el } = await withProbe((cx) => {
      cx.cells();
      cx.options(() => ({ sheetCells: { note: () => 'hello', format: () => ({ color: 'red' }) } }));
      cx.options((o) => ((seen = o.sheetCells !== undefined), {}));
    });
    el.probe = 1;
    await until(() => expect(el.shadowRoot!.querySelector('.cg-cell-note')).not.toBeNull());
    expect(seen).toBe(true);
    const cell = el.shadowRoot!.querySelector<HTMLElement>('.cg-cell-note')!;
    expect(cell.title).toBe('hello');
  });

  it('puts entries in the cell menu, and takes keys before the grid', async () => {
    const keys: string[] = [];
    const { el } = await withProbe((cx) => {
      cx.menu((_p, d) => [...d, { label: 'Probe entry', onSelect: () => undefined }]);
      cx.key((e) => (keys.push(e.key), e.key === 'q'));
    });
    el.setAttribute('context-menu', '');
    el.probe = 1;
    const vp = el.shadowRoot!.querySelector<HTMLElement>(S.viewport)!;
    // The part takes keys once the grid has wired them, so the key is sent again until it is taken
    await until(() => {
      const ev = new KeyboardEvent('keydown', { key: 'q', bubbles: true, cancelable: true, composed: true });
      vp.dispatchEvent(ev);
      expect(keys).toContain('q');
      expect(ev.defaultPrevented).toBe(true);
    });
  });

  it('makes slots in the grid, and removes them when the element leaves the page and when it comes back', async () => {
    let handle: unknown;
    const { el } = await withProbe((cx) => {
      for (const n of ['title', 'toolbar', 'footer', 'popups'] as const) cx.slot(n).className += ' mine';
      return (handle = { dispose: vi.fn() });
    });
    el.probe = 1;
    await until(() => expect(el.shadowRoot!.querySelectorAll('.mine').length).toBe(4));
    expect(el.shadowRoot!.querySelector('.wrap > .cg-title-slot')).not.toBeNull();
    expect(el.shadowRoot!.querySelector('.toolbar > .cg-toolbar-slot')).not.toBeNull();
    expect(el.shadowRoot!.querySelector('.cg-popups')?.parentNode).toBe(el.shadowRoot);
    el.remove();
    await new Promise((r) => setTimeout(r, 5));
    expect(el.shadowRoot!.querySelectorAll('.mine').length).toBe(0);
    expect((handle as { dispose: ReturnType<typeof vi.fn> }).dispose).toHaveBeenCalledTimes(1);
    document.body.append(el);
    await until(() => expect(el.shadowRoot!.querySelectorAll('.mine').length).toBe(4));
  });

  it('raises the events the registry line names, and refuses others', async () => {
    const seen: unknown[] = [];
    let cxIn!: import('../ext/host').PartCx;
    const { el } = await withProbe((cx) => void (cxIn = cx));
    el.addEventListener('cobalt-probe', (e) => seen.push((e as CustomEvent).detail));
    el.probe = 1;
    await until(() => expect(cxIn).toBeTruthy());
    cxIn.emit('cobalt-probe', { ok: true });
    expect(seen).toEqual([{ ok: true }]);
    expect(() => cxIn.emit('cobalt-other', {})).toThrow(/does not name/);
  });

  it('answers a method with a promise, loading the part first', async () => {
    const { el } = await withProbe(() => ({ methods: { probeRun: (a: number) => a * 2 } as never }));
    const result = (el as unknown as { probeRun(n: number): Promise<number> }).probeRun(21);
    expect(result).toBeInstanceOf(Promise);
    await expect(result).resolves.toBe(42);
  });

  it('shows the load failed notice when a part cannot load, and the grid goes on', async () => {
    const { el } = await withProbe(() => undefined, { load: () => Promise.reject(new Error('offline')) });
    el.probe = 1;
    await until(() => expect(el.shadowRoot!.querySelector('.sr-only')?.textContent).toBeTruthy());
    expect(el.shadowRoot!.querySelector(S.viewport)).not.toBeNull();
  });

  it('does not grow the first load: the host and the parts are not in the entry', async () => {
    const { readFileSync } = await import('node:fs');
    const src = readFileSync(`${__dirname}/../index.ts`, 'utf8');
    expect(src).not.toMatch(/^import (?!type).*from '\.\/ext\/(?!triggers)/m);
  });

  it('settles a method call when its part cannot load', async () => {
    const { el } = await withProbe(() => undefined, { load: () => Promise.reject(new Error('offline')) });
    const result = (el as unknown as { probeRun(): Promise<unknown> }).probeRun();
    await expect(Promise.race([result, new Promise((r) => setTimeout(() => r('hung'), 500))])).resolves.toBeUndefined();
  });


  it('keeps the parts, and what they have open, when the element is moved in the page', async () => {
    const dispose = vi.fn();
    const { el } = await withProbe((cx) => {
      cx.slot('footer').className += ' mine';
      return { dispose };
    });
    el.probe = 1;
    await vi.waitFor(() => expect(el.shadowRoot!.querySelectorAll('.mine').length).toBe(1));
    const slot = el.shadowRoot!.querySelector('.mine');
    const to = document.createElement('div');
    document.body.append(to);
    to.append(el);
    await new Promise((r) => setTimeout(r, 20));
    expect(dispose).not.toHaveBeenCalled();
    expect(el.shadowRoot!.querySelector('.mine')).toBe(slot);
    el.remove();
    await vi.waitFor(() => expect(dispose).toHaveBeenCalledTimes(1));
  });

  it('adds the style sheet of a part once, however often the part installs', async () => {
    const { el } = await withProbe((cx) => cx.css('.probe-css{color:red}'));
    const count = () =>
      ((el.shadowRoot as ShadowRoot).adoptedStyleSheets ?? []).filter((x) => [...x.cssRules].some((r) => r.cssText.includes('probe-css'))).length +
      [...el.shadowRoot!.querySelectorAll('style')].filter((x) => x.textContent?.includes('probe-css')).length;
    el.probe = 1;
    await vi.waitFor(() => expect(count()).toBe(1));
    for (let i = 0; i < 3; i++) {
      el.remove();
      await new Promise((r) => setTimeout(r, 5));
      document.body.append(el);
      await new Promise((r) => setTimeout(r, 30));
    }
    expect(count()).toBe(1);
  });

});

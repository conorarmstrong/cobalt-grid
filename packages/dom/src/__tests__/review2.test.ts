import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ColumnDef } from '@cobalt-grid/core';
import { createGridView } from '../view.js';
import { Dirty, type GridViewInput } from '../contracts/view.js';
import type { RenderFeature } from '../contracts/feature.js';
import { defaultViewOptions, fakeEngine, recordingSlots, testEnv } from '../testing/index.js';

type Rec = Record<string, unknown>;
const COLS: ColumnDef<Rec>[] = [
  { key: 'name', title: 'Name', width: 120 },
  { key: 'qty', title: 'Qty', dataType: 'number', width: 90 },
  { key: 'team', title: 'Team', width: 100 },
];
const rows = (n: number): Rec[] => Array.from({ length: n }, (_, i) => ({ id: i + 1, name: `n${i}`, qty: i * 10, team: i % 2 ? 'B' : 'A' }));

const live: Array<() => void> = [];
afterEach(() => {
  for (const f of live.splice(0)) f();
  document.body.innerHTML = '';
});

function mount(opts: { rows?: Rec[]; columns?: ColumnDef<Rec>[]; options?: Partial<ReturnType<typeof defaultViewOptions<Rec>>>; input?: Partial<GridViewInput<Rec>>; listen?: boolean } = {}) {
  const engine = fakeEngine(opts.rows ?? rows(100), opts.columns ?? COLS);
  const host = document.createElement('div');
  document.body.appendChild(host);
  const env = testEnv();
  const view = createGridView<Rec>(host, {
    engine,
    options: defaultViewOptions<Rec>({ initialSize: { width: 300, height: 108 }, ...opts.options }),
    listen: opts.listen ?? false,
    callbacks: { editDeps: () => ({}) as never, clipboard: () => ({}) as never },
    features: [],
    editors: [],
    gestures: [],
    keyHandlers: [],
    adoptCss: () => undefined,
    env,
    ...opts.input,
  });
  live.push(() => view.destroy());
  return { engine, host, view, env };
}
const rowEls = (host: HTMLElement) => Array.from(host.querySelectorAll<HTMLElement>('.cg-body-rows > .cg-row'));

describe('review 2: dom', () => {
  it('1: a renderCell cell draws again after a sort', () => {
    const m = mount({ input: { renderCell: (p) => `v${String(p.value)}` } });
    const first = () => rowEls(m.host)[0].querySelector('[data-ci="0"]')!.textContent;
    expect(first()).toBe('vn0');
    m.engine.setSortModel([{ colKey: 'qty', direction: 'desc' }] as never);
    m.env.tick();
    expect(first()).toBe('vn99');
  });

  it('2: scrolling does not destroy rows when the window size flips around a multiple of 8', () => {
    const m = mount({ listen: true, rows: rows(400), options: { initialSize: { width: 300, height: 330 } } });
    m.host.scrollTop = 36 * 50;
    m.host.dispatchEvent(new Event('scroll'));
    m.env.tick();
    const seen = new Set<HTMLElement>();
    const counts = new Set<number>();
    for (let top = 36 * 50; top <= 36 * 60; top += 3) {
      m.host.scrollTop = top;
      m.host.dispatchEvent(new Event('scroll'));
      m.env.tick();
      counts.add(rowEls(m.host).length);
      for (const r of rowEls(m.host)) seen.add(r);
    }
    expect(seen.size).toBeLessThanOrEqual(32);
  });

  it('3: a recycled row element has the right top after the fast path and the model path swap', () => {
    const m = mount({ listen: true });
    const opts = (over: object) => defaultViewOptions<Rec>({ initialSize: { width: 300, height: 108 }, ...over });
    const wrong = () => rowEls(m.host).filter((r) => r.style.top !== `${Number(r.getAttribute('data-ri')) * 36}px`).map((r) => r.getAttribute('data-ri'));
    expect(wrong()).toEqual([]);
    // a drag target makes the rows go through the model path while the window moves on
    m.view.update({ options: opts({ dragOverRowId: 1 }) });
    m.env.tick();
    m.host.scrollTop = 36 * 15;
    m.host.dispatchEvent(new Event('scroll'));
    m.env.tick();
    expect(wrong()).toEqual([]);
    // the target goes and the window returns in one frame, so these rows go back to the fast path
    m.host.scrollTop = 0;
    m.view.update({ options: opts({}) });
    m.env.tick();
    m.host.dispatchEvent(new Event('scroll'));
    m.env.tick();
    expect(wrong()).toEqual([]);
  });

  it('4: a deferred first paint draws its rows in the next frame with nothing else asking', () => {
    const m = mount({ input: { deferFirstPaint: true } });
    expect(rowEls(m.host)).toHaveLength(0);
    m.env.tick();
    expect(rowEls(m.host).length).toBeGreaterThanOrEqual(3);
  });

  it('5: aria-activedescendant is empty when the active column is not drawn', () => {
    const cols: ColumnDef<Rec>[] = Array.from({ length: 40 }, (_, i) => ({ key: `c${i}`, title: `C${i}`, width: 100 }));
    const data = Array.from({ length: 5 }, (_, i) => ({ id: i, ...Object.fromEntries(cols.map((c) => [c.key, `${c.key}-${i}`])) }));
    const m = mount({ columns: cols, rows: data, options: { gridId: 'gid' } });
    m.engine.setActiveCell({ rowIndex: 1, colIndex: 30 });
    expect(m.host.querySelector('#gid-active')).toBeNull();
    expect(m.host.getAttribute('aria-activedescendant')).toBeNull();
    m.engine.setActiveCell({ rowIndex: 1, colIndex: 1 });
    expect(m.host.getAttribute('aria-activedescendant')).toBe('gid-active');
  });

  it('10: a feature that leaves the list is disposed, and destroy disposes the rest', () => {
    const disposeA = vi.fn();
    const disposeB = vi.fn();
    const feat = (id: string, dispose: () => void): RenderFeature<Rec> => ({ id, part: id, cssParts: [], needed: () => true, deps: 0 as never, install: () => ({ dispose }) });
    const a = feat('a', disposeA);
    const b = feat('b', disposeB);
    const m = mount({ input: { features: [a, b] } });
    m.view.flush();
    m.view.update({ features: [b] });
    m.view.flush();
    expect(disposeA).toHaveBeenCalledTimes(1);
    expect(disposeB).not.toHaveBeenCalled();
    m.view.destroy();
    expect(disposeB).toHaveBeenCalledTimes(1);
    expect(disposeA).toHaveBeenCalledTimes(1);
  });

  it('model key: translated text inside a cell node redraws on invalidate', () => {
    let word = 'one';
    const m = mount({ options: { rowSelect: true, t: (k: string) => `${k}-${word}` } as never });
    const label = () => rowEls(m.host)[0].querySelector('input[data-cg-part="rowSelect"]')?.getAttribute('aria-label');
    expect(label()).toBe('selectRow-one');
    word = 'two';
    m.view.invalidate(Dirty.DATA | Dirty.ROWS);
    expect(label()).toBe('selectRow-two');
  });

  it('7: a feature that failed to load is reported and asked for again', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    let tries = 0;
    const ref = {
      id: 'late',
      part: 'late',
      cssParts: [],
      needed: () => true,
      load: () => (++tries === 1 ? Promise.reject(new Error('offline')) : Promise.resolve({ id: 'late', part: 'late', cssParts: [], needed: () => true, deps: 0 as never, install: () => ({ cellModel: (cm: { cls: string[] }) => (cm.cls.push('came'), 'k') }) })),
    };
    const m = mount({ input: { features: [ref as never] } });
    await vi.waitFor(() => expect(err).toHaveBeenCalled());
    m.view.invalidate(Dirty.DATA);
    await vi.waitFor(() => expect(m.host.querySelector('.came')).not.toBeNull());
    expect(tries).toBe(2);
    err.mockRestore();
  });

  it('a style value that could end the declaration is dropped', async () => {
    const { cssValue } = await import('../model/css-value.js');
    expect(cssValue('color', 'red')).toBe('red');
    expect(cssValue('color', 'red; position: fixed')).toBeNull();
    expect(cssValue('--cg-badge-color', 'red}')).toBeNull();
  });

  it('a hold taken twice for one reason lasts until both are released', async () => {
    const { keepAlive } = await import('../late/keep-alive.js');
    const held = new Map<string | number, Map<string, number>>();
    const a = keepAlive.hold(held, 1, 'drag', () => undefined);
    const b = keepAlive.hold(held, 1, 'drag', () => undefined);
    a();
    a();
    expect(held.has(1)).toBe(true);
    b();
    expect(held.has(1)).toBe(false);
  });

  it('a pinned row draws again when its version changes', () => {
    let version = 1;
    const engine = fakeEngine(rows(5), COLS, { pinnedTopRows: [{ id: 'top', name: 'Top', qty: 1, team: 'T' }] } as never);
    const host = document.createElement('div');
    document.body.appendChild(host);
    const env = testEnv();
    const view = createGridView<Rec>(host, {
      engine, options: defaultViewOptions<Rec>({ rowVersion: () => version }), listen: false, callbacks: { editDeps: () => ({}) as never, clipboard: () => ({}) as never }, features: [], editors: [], gestures: [], keyHandlers: [], adoptCss: () => undefined, env,
    });
    live.push(() => view.destroy());
    const top = () => host.querySelector('.cg-row-pinned-top .cg-cell')?.textContent;
    expect(top()).toBe('Top');
    engine.getState().pinnedTopRows[0].data.name = 'Changed';
    version = 2;
    view.invalidate(0 as never);
    expect(top()).toBe('Changed');
  });

  it('R4: a run of framework cells keeps its host while the columns scroll', () => {
    const cols: ColumnDef<Rec>[] = Array.from({ length: 40 }, (_, i) => ({ key: `c${i}`, title: `C${i}`, width: 100 }));
    const data = Array.from({ length: 3 }, (_, i) => ({ id: i, ...Object.fromEntries(cols.map((c) => [c.key, `${c.key}-${i}`])) }));
    const m = mount({ columns: cols, rows: data, listen: true, input: { slots: recordingSlots<Rec>({ cell: () => true }) as never } });
    const hostOf = () => rowEls(m.host)[0].querySelector('.cg-row-slots');
    const before = hostOf();
    expect(before).not.toBeNull();
    for (const x of [250, 600, 1500]) {
      m.host.scrollLeft = x;
      m.host.dispatchEvent(new Event('scroll'));
      m.env.tick();
      expect(hostOf()).toBe(before);
    }
  });
});

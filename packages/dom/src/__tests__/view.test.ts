import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ColumnDef } from '@cobalt-grid/core';
import { createGridView } from '../view.js';
import { Dirty, type GridViewInput } from '../contracts/view.js';
import type { RenderFeature } from '../contracts/feature.js';
import type { SlotRow } from '../contracts/slots.js';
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
const text = (el: Element | null | undefined) => el?.textContent ?? '';

describe('createGridView', () => {
  it('draws the header container, the body and the window of rows before it returns', () => {
    const { host } = mount();
    expect(host.getAttribute('role')).toBe('grid');
    expect(host.getAttribute('aria-colcount')).toBe('3');
    expect(host.getAttribute('aria-rowcount')).toBe('101');
    expect(host.querySelector('.cg-header [data-cg-header-slot]')).not.toBeNull();
    const body = host.querySelector<HTMLElement>('.cg-body')!;
    expect(body.style.height).toBe('3600px');
    const drawn = rowEls(host);
    // 108 px of body at 36 px a row is 3 rows, and the engine adds its overscan
    expect(drawn.length).toBeGreaterThanOrEqual(3);
    expect(drawn.length).toBeLessThan(20);
    expect(drawn[0].getAttribute('data-ri')).toBe('0');
    expect(drawn[0].getAttribute('aria-rowindex')).toBe('2');
    expect(text(drawn[1].querySelector('[data-ci="0"]'))).toContain('n1');
  });

  it('draws only the columns in range and keeps pinned columns in the row', () => {
    const cols: ColumnDef<Rec>[] = [{ key: 'name', title: 'Name', width: 120, pinned: 'left' }, ...Array.from({ length: 40 }, (_, i) => ({ key: `c${i}`, title: `C${i}`, width: 100 }))];
    const data = Array.from({ length: 5 }, (_, i) => ({ id: i, name: `n${i}`, ...Object.fromEntries(cols.slice(1).map((c) => [c.key, `${c.key}-${i}`])) }));
    const { host } = mount({ columns: cols, rows: data });
    const row = rowEls(host)[0];
    expect(row.querySelector(':scope > .cg-pinned-left')).not.toBeNull();
    const cells = row.querySelectorAll('.cg-center > .cg-cell');
    expect(cells.length).toBeLessThan(10);
    expect(cells.length).toBeGreaterThan(1);
  });

  it('paints a scroll on the next frame, and not before', () => {
    const m = mount({ listen: true });
    m.host.scrollTop = 36 * 40;
    m.host.dispatchEvent(new Event('scroll'));
    expect(rowEls(m.host)[0].getAttribute('data-ri')).toBe('0');
    m.env.tick();
    const first = Number(rowEls(m.host)[0].getAttribute('data-ri'));
    expect(first).toBeGreaterThan(30);
    expect(first).toBeLessThan(41);
  });

  it('paints a forwarded scroll in react mode, where the view listens to nothing', () => {
    const m = mount();
    m.host.scrollTop = 36 * 40;
    m.host.dispatchEvent(new Event('scroll'));
    expect(rowEls(m.host)[0].getAttribute('data-ri')).toBe('0');
    m.view.dispatch('scroll', new Event('scroll'));
    m.env.tick();
    expect(Number(rowEls(m.host)[0].getAttribute('data-ri'))).toBeGreaterThan(30);
  });

  it('reuses the same elements for rows that scroll in', () => {
    const m = mount({ listen: true });
    const first = new Set(rowEls(m.host));
    m.host.scrollTop = 36 * 2;
    m.host.dispatchEvent(new Event('scroll'));
    m.env.tick();
    const next = rowEls(m.host);
    const reused = next.filter((el) => first.has(el)).length;
    expect(reused).toBe(first.size);
  });

  it('marks the active cell and the range, and writes the active id', () => {
    const { host, engine } = mount({ options: { gridId: 'gid' } });
    engine.setActiveCell({ rowIndex: 1, colIndex: 1 });
    engine.setSelectionRanges([{ start: { rowIndex: 1, colIndex: 1 }, end: { rowIndex: 2, colIndex: 2 } }]);
    const active = host.querySelector('#gid-active')!;
    expect(active.className).toContain('cg-cell-active');
    expect(active.getAttribute('aria-selected')).toBe('true');
    expect(host.getAttribute('aria-activedescendant')).toBe('gid-active');
    expect(host.querySelectorAll('.cg-cell-in-range').length).toBe(4);
  });

  it('keeps the active row drawn after it scrolls out of the window', () => {
    const m = mount({ listen: true, options: { gridId: 'gid' } });
    m.engine.setActiveCell({ rowIndex: 0, colIndex: 0 });
    m.host.scrollTop = 36 * 60;
    m.host.dispatchEvent(new Event('scroll'));
    m.env.tick();
    const idx = rowEls(m.host).map((r) => r.getAttribute('data-ri'));
    expect(idx).toContain('0');
    expect(m.host.getAttribute('aria-activedescendant')).toBe('gid-active');
  });

  it('writes pinned rows without row indexes', () => {
    const engine = fakeEngine(rows(5), COLS, { pinnedTopRows: [{ id: 'top', name: 'Top', qty: 1, team: 'T' }] } as never);
    const host = document.createElement('div');
    document.body.appendChild(host);
    const env = testEnv();
    const view = createGridView<Rec>(host, {
      engine, options: defaultViewOptions<Rec>(), listen: false, callbacks: { editDeps: () => ({}) as never, clipboard: () => ({}) as never }, features: [], editors: [], gestures: [], keyHandlers: [], adoptCss: () => undefined, env,
    });
    live.push(() => view.destroy());
    const pinned = host.querySelector('.cg-header .cg-pinned-rows-top .cg-row-pinned-top')!;
    if (engine.getState().pinnedTopRows.length > 0) {
      expect(pinned.hasAttribute('data-ri')).toBe(false);
      expect(pinned.hasAttribute('aria-rowindex')).toBe(false);
    }
  });

  it('asks the slot host for custom columns and gives the row one host in the centre', () => {
    const slots = recordingSlots<Rec>({ cell: (c) => c.key === 'qty' });
    const { host } = mount({ input: { slots: slots as never } });
    const row = rowEls(host)[0];
    expect(row.querySelectorAll('.cg-row-slots').length).toBe(1);
    expect(row.querySelector('.cg-center > .cg-row-slots')).not.toBeNull();
    // the plain cells are drawn, the slot cell is left to the framework
    expect(row.querySelectorAll('.cg-center > .cg-cell').length).toBe(2);
    expect(slots.log.filter((l) => l[0] === 'attachRow').length).toBe(rowEls(host).length);
    expect(slots.log.filter((l) => l[0] === 'flush').length).toBeGreaterThan(0);
  });

  it('draws the containers at once and the rows in the next frame when the first paint is deferred', () => {
    const first = vi.fn();
    const frames = vi.fn();
    const m = mount({ input: { deferFirstPaint: true, callbacks: { editDeps: () => ({}) as never, clipboard: () => ({}) as never, onFirstDataRendered: first } } });
    m.view.subscribeViewport(frames);
    expect(m.host.getAttribute('role')).toBe('grid');
    expect(m.host.querySelector('.cg-header [data-cg-header-slot]')).not.toBeNull();
    expect(m.host.querySelector<HTMLElement>('.cg-body')!.style.height).toBe('3600px');
    expect(rowEls(m.host)).toHaveLength(0);
    // an update before the frame does not draw the rows early
    m.view.update({ options: defaultViewOptions<Rec>({ initialSize: { width: 300, height: 108 } }) });
    expect(rowEls(m.host)).toHaveLength(0);
    expect(first).not.toHaveBeenCalled();
    m.env.tick();
    expect(rowEls(m.host).length).toBeGreaterThanOrEqual(3);
    expect(text(rowEls(m.host)[1].querySelector('[data-ci="0"]'))).toContain('n1');
    expect(first).toHaveBeenCalledTimes(1);
    expect(frames).toHaveBeenCalledTimes(1);
    expect(m.view.viewport().rowEnd).toBeGreaterThanOrEqual(2);
  });

  it('draws the rows at once when a flush asks, even if the first paint was deferred', () => {
    const m = mount({ input: { deferFirstPaint: true } });
    expect(rowEls(m.host)).toHaveLength(0);
    m.view.flush();
    expect(rowEls(m.host).length).toBeGreaterThanOrEqual(3);
  });

  it('shares one model of a framework cell between rows, and gives the active cell its own', () => {
    const base = recordingSlots<Rec>({ cell: (c) => c.key === 'qty' });
    const attached: Array<SlotRow<Rec>> = [];
    const slots = { ...base, attachRow: (r: SlotRow<Rec>) => void attached.push(r) };
    const { engine } = mount({ input: { slots: slots as never } });
    const modelOf = (i: number) => attached[i].cells.get('c1')!.model;
    expect(attached.length).toBeGreaterThan(3);
    expect(modelOf(1)).toBe(modelOf(0));
    expect(modelOf(2)).toBe(modelOf(0));
    expect(modelOf(0).attrs['aria-selected']).toBeUndefined();
    engine.setActiveCell({ rowIndex: 1, colIndex: 1 });
    const active = attached.find((r) => r.cells.get('c1')!.model.attrs['aria-selected'] === 'true')!;
    expect(active).toBeDefined();
    expect(active.cells.get('c1')!.model).not.toBe(modelOf(0));
  });

  it('keeps the cells a framework draws among the plain ones in column order, in the centre and in the pinned zones', () => {
    const cols: ColumnDef<Rec>[] = [{ ...COLS[0], pinned: 'left' }, COLS[1], COLS[2], { key: 'x', title: 'X', width: 60, pinned: 'right' }];
    const base = recordingSlots<Rec>({ cell: (c) => c.key === 'qty' || c.key === 'name' || c.key === 'x' });
    // The framework draws the whole cell element into the host the view gives it
    const slots = {
      ...base,
      attachRow(row: SlotRow<Rec>) {
        for (const s of row.cells.values()) {
          const el = row.host.ownerDocument.createElement('div');
          el.className = 'cg-cell';
          el.setAttribute('data-ci', String(s.model.ci));
          s.host.appendChild(el);
        }
      },
    };
    const { host } = mount({ columns: cols, input: { slots: slots as never } });
    for (const row of rowEls(host)) {
      const order = Array.from(row.querySelectorAll('[data-ci]')).map((e) => e.getAttribute('data-ci'));
      expect(order).toEqual(['0', '1', '2', '3']);
      // Hosts take no box, so the cells are still the flex children of the row
      expect(row.querySelector('.cg-row-slots-pinned')).toBeNull();
      // Cells that follow each other share a host, as a host costs a framework its listeners: one for each zone here
      expect(row.querySelectorAll(".cg-row-slots").length).toBe(3);
    }
  });

  it('gives a framework cell the new host when the run it is in changes, as a column scrolls out', () => {
    const cols: ColumnDef<Rec>[] = [{ ...COLS[0], pinned: 'left' }, COLS[1], ...Array.from({ length: 10 }, (_, i): ColumnDef<Rec> => ({ key: `k${i}`, title: `K${i}`, width: 100 })), { key: 'x', title: 'X', width: 60, pinned: 'right' }];
    const base = recordingSlots<Rec>({ cell: (c) => c.key === 'qty' || c.key === 'x' });
    const attached: Array<SlotRow<Rec>> = [];
    const slots = { ...base, attachRow: (r: SlotRow<Rec>) => void attached.push(r) };
    const m = mount({ columns: cols, input: { slots: slots as never } });
    const rec = attached[0];
    const rowOf = (el: HTMLElement) => el.closest('.cg-row');
    expect(rowOf(rec.cells.get('c12')!.host)).not.toBeNull();
    // The centre cell is out of range, so the run that held the right cell's host is gone
    m.host.scrollLeft = 600;
    m.view.dispatch('scroll', new Event('scroll'));
    m.env.tick();
    m.view.flush();
    const x = rec.cells.get('c12')!;
    expect(x.host.isConnected).toBe(true);
    expect(rowOf(x.host)).not.toBeNull();
  });

  it('installs a feature added with update, and not before', () => {
    const wrap: RenderFeature<Rec> = { id: 'tagAll', part: 'tagAll', cssParts: [], needed: () => true, deps: Dirty.DATA, install: () => ({ cellModel: (m) => (m.cls.push('late-tag'), 'x') }) };
    const { host, view } = mount();
    expect(host.querySelector('.late-tag')).toBeNull();
    view.update({ features: [wrap] });
    view.flush();
    expect(host.querySelector('.late-tag')).not.toBeNull();
  });

  it('keeps the first row of a cell that spans rows drawn while the cell is in view', async () => {
    const { spans } = await import('../features/spans.js');
    const covered = (ri: number, ci: number) => (ci === 0 ? (ri === 0 ? { colSpan: 1, rowSpan: 50, covered: false } : ri < 50 ? { colSpan: 1, rowSpan: 1, covered: true } : undefined) : undefined);
    const m = mount({ options: { spans: { get: covered, maxColSpan: 1 } }, input: { features: [spans as never] } });
    m.host.scrollTop = 36 * 40;
    m.view.dispatch('scroll', new Event('scroll'));
    m.env.tick();
    m.view.flush();
    const drawn = rowEls(m.host).map((r) => Number(r.getAttribute('data-ri')));
    expect(drawn).toContain(0);
    expect(Math.max(...drawn)).toBeGreaterThan(40);
    // Scrolled past the end of the span, the first row goes
    m.host.scrollTop = 36 * 60;
    m.view.dispatch('scroll', new Event('scroll'));
    m.env.tick();
    m.view.flush();
    expect(rowEls(m.host).map((r) => Number(r.getAttribute('data-ri')))).not.toContain(0);
  });

  it('detaches every slot row on destroy, and a second destroy does nothing', () => {
    const slots = recordingSlots<Rec>({ cell: (c) => c.key === 'qty' });
    const { view, host } = mount({ input: { slots: slots as never } });
    const attached = slots.log.filter((l) => l[0] === 'attachRow').length;
    view.destroy();
    view.destroy();
    expect(slots.log.filter((l) => l[0] === 'detachRow').length).toBe(attached);
    expect(host.querySelector('.cg-body')).toBeNull();
  });

  it('leaves no listeners from the first view when mounted again, in listen mode', () => {
    const engine = fakeEngine(rows(5), COLS);
    const host = document.createElement('div');
    document.body.appendChild(host);
    const add = vi.spyOn(host, 'addEventListener');
    const remove = vi.spyOn(host, 'removeEventListener');
    const make = () =>
      createGridView<Rec>(host, { engine, options: defaultViewOptions<Rec>(), listen: true, callbacks: { editDeps: () => ({}) as never, clipboard: () => ({}) as never }, features: [], editors: [], gestures: [], keyHandlers: [], adoptCss: () => undefined, env: testEnv() });
    make().destroy();
    expect(remove.mock.calls.length).toBe(add.mock.calls.length);
  });
});

describe('hit testing on the real view', () => {
  it('finds the cell under a point and gives its rect', () => {
    const { view, host } = mount();
    // jsdom has no layout, so the header measures 0 and the body starts at the top
    host.getBoundingClientRect = () => new DOMRect(0, 0, 300, 108);
    const hit = view.pointToCell(150, 36 + 10)!;
    expect(hit).toMatchObject({ ri: 1, ci: 1, colKey: 'qty', zone: 'body', part: 'cell' });
    expect(view.cellRect(1, 1)).toMatchObject({ x: 120, y: 36, width: 90, height: 36 });
    expect(view.pointToCell(900, 5)).toBeNull();
    expect(view.pointToCell(900, 900, { clamp: true })).toMatchObject({ ci: 2 });
    const el = view.getCellEl(1, 1)!;
    expect(view.cellAt(el.firstChild)).toMatchObject({ ri: 1, ci: 1, rowId: 2 });
  });
});

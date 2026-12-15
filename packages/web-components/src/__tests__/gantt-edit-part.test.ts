/* eslint-disable @typescript-eslint/no-explicit-any -- the element is driven through properties its type does not carry in these tests */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CobaltGridElement, defineCobaltGridElement } from '../index';

defineCobaltGridElement();
vi.setConfig({ testTimeout: 30_000 });

type Row = Record<string, unknown>;
type El = CobaltGridElement<Row> & Record<string, any>;

// 2026-12-07 is a Monday
const task = (id: string, start: string, end: string, extra: Row = {}) => ({ id, title: id.toUpperCase(), start, end, ...extra });
const COLUMNS = ['title', 'start', 'end', 'deps', 'pct', 'owner', 'group', 'who'].map((key) => ({ key, title: key, width: 100 }));
const VIEW = { titleField: 'title', startField: 'start', endField: 'end', dependencyField: 'deps', progressField: 'pct', ownerField: 'owner', groupField: 'group', resourceField: 'who', todayDate: '2026-12-07' };
const ROWS = [task('a', '2026-12-07', '2026-12-11', { pct: 40, group: 'Build', who: 'Ann' }), task('b', '2026-12-14', '2026-12-16', { group: 'Build' }), task('c', '2026-12-17', '2026-12-18', { group: 'Ship' })];

const q = (el: Element, sel: string) => el.shadowRoot!.querySelector(sel) as HTMLElement;
const all = (el: Element, sel: string) => [...el.shadowRoot!.querySelectorAll<HTMLElement>(sel)];
const shown = async (el: El) => vi.waitFor(() => expect(q(el, '.cg-gantt-scroll')).not.toBeNull(), { timeout: 8000 });
const key = (node: Element, k: string, init: KeyboardEventInit = {}) => node.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init }));
const pointer = (target: EventTarget, type: string, clientX: number, clientY = 0) => target.dispatchEvent(new MouseEvent(type, { clientX, clientY, bubbles: true, cancelable: true }));

const EVENTS = ['cobalt-gantt-shift', 'cobalt-gantt-resize', 'cobalt-gantt-link', 'cobalt-item-edit', 'cobalt-item-create', 'cobalt-item-delete'];
async function run(view: Row = {}, rows: Row[] = ROWS, attrs: Record<string, string> = {}) {
  const el = document.createElement('cobalt-grid') as El;
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  document.body.appendChild(el);
  el.columns = COLUMNS;
  el.rows = rows.map((r) => ({ ...r }));
  const seen: Array<{ type: string; detail: Row }> = [];
  for (const type of EVENTS) el.addEventListener(type, (e) => seen.push({ type, detail: (e as CustomEvent).detail }));
  el.ganttView = { ...VIEW, groupField: undefined, ...view };
  await shown(el);
  return { el, seen };
}
afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

describe('resizing a task', () => {
  it('raises the new end when the end edge is dragged, snapped to whole days, and does not move the task', async () => {
    const { el, seen } = await run();
    const bar = q(el, '[data-task-bar="a"]');
    const width = parseFloat(bar.style.width);
    const grip = q(el, '[data-task-bar="a"] [data-edge="end"]');
    pointer(grip, 'pointerdown', 100);
    pointer(window, 'pointermove', 100 + 34 * 2 + 5);
    expect(parseFloat(bar.style.width)).toBe(width + 68);
    pointer(window, 'pointerup', 100 + 34 * 2 + 5);
    expect(seen).toEqual([{ type: 'cobalt-gantt-resize', detail: { rowId: 'a', edge: 'end', start: '2026-12-07', end: '2026-12-13' } }]);
    expect(parseFloat(bar.style.width)).toBe(width);
  });

  it('raises the new start when the start edge is dragged', async () => {
    const { el, seen } = await run();
    pointer(q(el, '[data-task-bar="a"] [data-edge="start"]'), 'pointerdown', 100);
    pointer(window, 'pointerup', 100 - 34);
    expect(seen.map((s) => s.detail)).toEqual([{ rowId: 'a', edge: 'start', start: '2026-12-06', end: '2026-12-11' }]);
  });

  it('snaps to a week at the month scale', async () => {
    const { el, seen } = await run({ zoom: 'month' });
    pointer(q(el, '[data-task-bar="a"] [data-edge="end"]'), 'pointerdown', 0);
    pointer(window, 'pointerup', 11 * 9);
    expect(seen[0].detail.end).toBe('2026-12-18');
  });

  it('keeps an edge on a working day of the calendar', async () => {
    const { el, seen } = await run({ calendar: { workWeek: [1, 2, 3, 4, 5] } });
    pointer(q(el, '[data-task-bar="a"] [data-edge="end"]'), 'pointerdown', 0);
    pointer(window, 'pointerup', 34);
    expect(seen[0].detail.end).toBe('2026-12-14');
  });

  it('resizes with Alt and Shift and the arrows, the start with Ctrl as well', async () => {
    const { el, seen } = await run();
    const a = q(el, '[data-task-bar="a"]');
    key(a, 'ArrowRight', { altKey: true, shiftKey: true });
    key(a, 'ArrowLeft', { altKey: true, shiftKey: true, ctrlKey: true });
    expect(seen).toEqual([
      { type: 'cobalt-gantt-resize', detail: { rowId: 'a', edge: 'end', start: '2026-12-07', end: '2026-12-12' } },
      { type: 'cobalt-gantt-resize', detail: { rowId: 'a', edge: 'start', start: '2026-12-06', end: '2026-12-11' } },
    ]);
  });

  it('does nothing when resizable is false or the grid is read-only', async () => {
    const off = await run({ resizable: false });
    expect(all(off.el, '[data-edge]')).toHaveLength(0);
    key(q(off.el, '[data-task-bar="a"]'), 'ArrowRight', { altKey: true, shiftKey: true });
    expect(off.seen).toEqual([]);
    document.body.replaceChildren();
    const ro = await run({}, ROWS, { 'read-only': '' });
    expect(all(ro.el, '[data-edge]')).toHaveLength(0);
  });
});

describe('linking tasks', () => {
  const dragLink = (el: El, from: string, edge: 'start' | 'end', to: string, targetX: number) => {
    const target = q(el, `[data-task-bar="${to}"]`);
    target.getBoundingClientRect = () => ({ left: 100, width: 100, top: 0, height: 20, right: 200, bottom: 20, x: 100, y: 0, toJSON: () => ({}) });
    (el.shadowRoot as any).elementFromPoint = () => target;
    pointer(q(el, `[data-from="${from}"][data-link-handle="${edge}"]`), 'pointerdown', 10, 10);
    pointer(window, 'pointermove', targetX, 30);
    pointer(window, 'pointerup', targetX, 30);
  };

  it('draws a handle at each end of a bar', async () => {
    const { el } = await run();
    expect(all(el, '[data-link-handle]')).toHaveLength(6);
  });

  it('adds a finish to start link by dragging from the end handle to the start of another bar', async () => {
    const { el, seen } = await run();
    dragLink(el, 'a', 'end', 'b', 110);
    expect(seen).toEqual([{ type: 'cobalt-gantt-link', detail: { rowId: 'b', action: 'add', predecessorId: 'a', type: 'FS', links: [{ id: 'a', type: 'FS', lag: 0 }], value: 'a' } }]);
  });

  it('picks the type from the ends it joins', async () => {
    const types: string[] = [];
    for (const [from, to, x] of [['start', 'start', 110], ['end', 'end', 190], ['start', 'end', 190]] as const) {
      document.body.replaceChildren();
      const { el, seen } = await run();
      dragLink(el, 'a', from, 'b', x);
      types.push(String(seen[0].detail.type));
      expect(to).toBeTruthy();
    }
    expect(types).toEqual(['SS', 'FF', 'SF']);
  });

  it('keeps the links the task has', async () => {
    const { el, seen } = await run({}, [ROWS[0], { ...ROWS[1], deps: 'cSS+2' }, ROWS[2]]);
    dragLink(el, 'a', 'end', 'b', 110);
    expect(seen[0].detail).toMatchObject({ value: 'cSS+2, a', links: [{ id: 'c', type: 'SS', lag: 2 }, { id: 'a', type: 'FS', lag: 0 }] });
  });

  it('refuses a loop with a message, and raises nothing', async () => {
    const { el, seen } = await run({}, [ROWS[0], { ...ROWS[1], deps: 'a' }, ROWS[2]]);
    dragLink(el, 'b', 'end', 'a', 110);
    expect(seen).toEqual([]);
    const alert = q(el, '[data-link-error]');
    expect(alert.getAttribute('role')).toBe('alert');
    expect(alert.textContent).toBe('That link would make a loop: B → A → B');
  });

  it('refuses a link that is there already', async () => {
    const { el, seen } = await run({}, [ROWS[0], { ...ROWS[1], deps: 'a' }, ROWS[2]]);
    dragLink(el, 'a', 'end', 'b', 110);
    expect(seen).toEqual([]);
    expect(q(el, '[data-link-error]').textContent).toBe('Those two tasks are linked already');
  });

  it('opens the Link to box with L, lists the other tasks and links them', async () => {
    const { el, seen } = await run();
    const a = q(el, '[data-task-bar="a"]');
    a.focus();
    key(a, 'l');
    const dialog = q(el, '.cg-dlg');
    expect(dialog.getAttribute('aria-labelledby')).toBeTruthy();
    expect(dialog.textContent).toContain('Link A to...');
    const task = dialog.querySelector<HTMLSelectElement>('[name="task"]')!;
    expect([...task.options].map((o) => o.textContent)).toEqual(['B', 'C']);
    expect([...dialog.querySelector<HTMLSelectElement>('[name="type"]')!.options].map((o) => o.value)).toEqual(['FS', 'SS', 'FF', 'SF']);
    task.value = 'c';
    const type = dialog.querySelector<HTMLSelectElement>('[name="type"]')!;
    type.value = 'SS';
    task.dispatchEvent(new Event('input', { bubbles: true }));
    type.dispatchEvent(new Event('input', { bubbles: true }));
    dialog.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    expect(seen).toEqual([{ type: 'cobalt-gantt-link', detail: { rowId: 'c', action: 'add', predecessorId: 'a', type: 'SS', links: [{ id: 'a', type: 'SS', lag: 0 }], value: 'aSS' } }]);
    expect(q(el, '.cg-dlg')).toBeNull();
  });

  it('keeps the Link to box open with the message when the link makes a loop', async () => {
    const { el, seen } = await run({}, [ROWS[0], { ...ROWS[1], deps: 'a' }, ROWS[2]]);
    key(q(el, '[data-task-bar="b"]'), 'L');
    const dialog = q(el, '.cg-dlg');
    dialog.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    const err = dialog.querySelector<HTMLElement>('.cg-dlg-err')!;
    expect(err.hidden).toBe(false);
    expect(err.textContent).toContain('loop');
    expect(seen).toEqual([]);
    key(dialog, 'Escape');
    expect(q(el, '.cg-dlg')).toBeNull();
  });

  it('opens the Link to box when a handle is clicked without dragging', async () => {
    const { el } = await run();
    const handle = q(el, '[data-from="a"][data-link-handle="end"]');
    pointer(handle, 'pointerdown', 10, 10);
    pointer(window, 'pointerup', 10, 10);
    expect(q(el, '.cg-dlg')).not.toBeNull();
  });

  it('removes a link with Delete, and the box can be walked with the arrows', async () => {
    const { el, seen } = await run({}, [ROWS[0], { ...ROWS[1], deps: 'a' }, { ...ROWS[2], deps: 'bFF+1' }]);
    const links = all(el, '[data-link-item]');
    expect(links.map((g) => g.dataset.linkItem ?? g.getAttribute('data-link-item'))).toEqual(['a>b', 'b>c']);
    expect(links.filter((g) => g.getAttribute('tabindex') === '0')).toHaveLength(1);
    expect(links[1].getAttribute('aria-label')).toBe('B to C, Finish to finish. Press Delete to remove it.');
    (links[0] as unknown as HTMLElement).focus();
    key(links[0], 'ArrowDown');
    expect(el.shadowRoot!.activeElement).toBe(links[1]);
    key(links[1], 'Delete');
    expect(seen).toEqual([{ type: 'cobalt-gantt-link', detail: { rowId: 'c', action: 'remove', predecessorId: 'b', type: 'FF', links: [], value: '' } }]);
  });

  it('selects a link when it is pressed', async () => {
    const { el } = await run({}, [ROWS[0], { ...ROWS[1], deps: 'a' }, ROWS[2]]);
    const g = q(el, '[data-link-item="a>b"]');
    pointer(g, 'pointerdown', 0);
    expect(el.shadowRoot!.activeElement).toBe(g);
  });

  it('does nothing when linkable is false', async () => {
    const { el, seen } = await run({ linkable: false }, [ROWS[0], { ...ROWS[1], deps: 'a' }, ROWS[2]]);
    expect(all(el, '[data-link-handle]')).toHaveLength(0);
    expect(all(el, '[data-link-item]')).toHaveLength(0);
    expect(q(el, '[data-link="a>b"]')).not.toBeNull();
    key(q(el, '[data-task-bar="a"]'), 'l');
    expect(q(el, '.cg-dlg')).toBeNull();
    expect(seen).toEqual([]);
  });
});

describe('the task box', () => {
  const submit = () => q(document.body.querySelector('cobalt-grid')!, '.cg-dlg form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  const type = (el: El, name: string, value: string) => {
    const input = q(el, `.cg-dlg [name="${name}"]`) as HTMLInputElement;
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  };

  it('opens from the name of a task with its title, dates, phase, owner, progress, resources and links', async () => {
    const { el } = await run({ groupField: 'group' }, [ROWS[0], { ...ROWS[1], deps: ['a'], who: [{ name: 'Bob', units: 0.5 }] }, ROWS[2]]);
    q(el, '[data-item-id="b"]').click();
    expect(all(el, '.cg-dlg input, .cg-dlg select').map((i) => (i as HTMLInputElement).name)).toEqual(['title', 'start', 'end', 'group', 'owner', 'pct', 'who', 'deps']);
    expect((q(el, '.cg-dlg [name="deps"]') as HTMLInputElement).value).toBe('a');
    expect((q(el, '.cg-dlg [name="who"]') as HTMLInputElement).value).toBe('Bob:50%');
    expect((q(el, '.cg-dlg [name="start"]') as HTMLInputElement).value).toBe('2026-12-14');
  });

  it('raises the fields that changed, and keeps a list as a list', async () => {
    const { el, seen } = await run({}, [ROWS[0], { ...ROWS[1], deps: ['a'] }, ROWS[2]]);
    key(q(el, '[data-task-bar="b"]'), 'Enter');
    type(el, 'title', 'Build it');
    type(el, 'end', '2026-12-18');
    type(el, 'deps', 'a, cSS');
    submit();
    expect(seen).toEqual([{ type: 'cobalt-item-edit', detail: { rowId: 'b', changes: { title: 'Build it', end: '2026-12-18', deps: ['a', 'cSS'] } } }]);
    expect(q(el, '.cg-dlg')).toBeNull();
  });

  it('opens on a double click of a bar', async () => {
    const { el } = await run();
    q(el, '[data-task-bar="a"]').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(q(el, '.cg-dlg')).not.toBeNull();
  });

  it('keeps open with a message when the links typed make a loop', async () => {
    const { el, seen } = await run({}, [ROWS[0], { ...ROWS[1], deps: 'a' }, { ...ROWS[2], deps: 'b' }]);
    q(el, '[data-item-id="a"]').click();
    type(el, 'deps', 'c');
    submit();
    expect(seen).toEqual([]);
    expect(q(el, '.cg-dlg-err').textContent).toBe('That link would make a loop: C → A → B → C');
    type(el, 'deps', '');
    submit();
    expect(seen).toEqual([]);
  });

  it('deletes after a second press, and says what is missing from a new task', async () => {
    const { el, seen } = await run();
    q(el, '[data-item-id="c"]').click();
    const del = q(el, '.cg-dlg-del');
    del.click();
    expect(seen).toEqual([]);
    del.click();
    expect(seen).toEqual([{ type: 'cobalt-item-delete', detail: { rowId: 'c' } }]);
    q(el, '[data-add]').click();
    type(el, 'title', '');
    submit();
    expect(q(el, '.cg-dlg-err').textContent).toBe('Title is needed');
  });

  it('adds a task that starts today and runs four days', async () => {
    const { el, seen } = await run();
    q(el, '[data-add]').click();
    expect((q(el, '.cg-dlg [name="start"]') as HTMLInputElement).value).toBe('2026-12-07');
    expect((q(el, '.cg-dlg [name="end"]') as HTMLInputElement).value).toBe('2026-12-11');
    type(el, 'title', 'New');
    type(el, 'pct', '25');
    submit();
    expect(seen).toEqual([{ type: 'cobalt-item-create', detail: { values: { title: 'New', start: '2026-12-07', end: '2026-12-11', pct: 25 } } }]);
  });

  it('turns each action off with allow, and all of them with read-only', async () => {
    const some = await run({ allow: { create: false, delete: false } });
    expect(q(some.el, '[data-add]')).toBeNull();
    q(some.el, '[data-item-id="a"]').click();
    expect(q(some.el, '.cg-dlg-del')).toBeNull();
    expect(q(some.el, '.cg-dlg [name="title"]')).not.toBeNull();
    document.body.replaceChildren();
    const none = await run({}, ROWS, { 'read-only': '' });
    expect(q(none.el, '[data-add]')).toBeNull();
    expect(q(none.el, '[data-item-id]')).toBeNull();
    key(q(none.el, '[data-task-bar="a"]'), 'Enter');
    expect(q(none.el, '.cg-dlg')).toBeNull();
  });

  it('uses the labels it is given', async () => {
    const { el } = await run({ fieldLabels: { deps: 'Waits on' } });
    q(el, '[data-item-id="a"]').click();
    expect(q(el, '.cg-dlg').textContent).toContain('Waits on');
  });
});

describe('what the chart reads beyond the tasks it shows', () => {
  const dragLinkFrom = (el: El, from: string, to: string) => {
    const target = q(el, `[data-task-bar="${to}"]`);
    target.getBoundingClientRect = () => ({ left: 100, width: 100, top: 0, height: 20, right: 200, bottom: 20, x: 100, y: 0, toJSON: () => ({}) });
    (el.shadowRoot as any).elementFromPoint = () => target;
    pointer(q(el, `[data-from="${from}"][data-link-handle="end"]`), 'pointerdown', 10, 10);
    pointer(window, 'pointermove', 110, 30);
    pointer(window, 'pointerup', 110, 30);
  };
  // B waits on A and C waits on B. A filter shows only A and C.
  const chain = [task('a', '2026-12-07', '2026-12-08', { owner: 'qq' }), task('b', '2026-12-09', '2026-12-10', { deps: 'a' }), task('c', '2026-12-11', '2026-12-12', { deps: 'b', owner: 'qq' })];

  it('refuses a link that makes a loop through a task a filter hides', async () => {
    const { el, seen } = await run({}, chain);
    el.gridEngine.setQuickSearch('qq');
    await vi.waitFor(() => expect(all(el, '[data-task-bar]').map((b) => b.dataset.taskBar)).toEqual(['a', 'c']));
    dragLinkFrom(el, 'c', 'a');
    expect(seen).toEqual([]);
    expect(q(el, '[data-link-error]').textContent).toBe('That link would make a loop: C → A → B → C');
  });

  it('refuses a loop typed into the Depends on box, with the hidden task named in the path', async () => {
    const { el, seen } = await run({}, chain);
    el.gridEngine.setQuickSearch('qq');
    await vi.waitFor(() => expect(all(el, '[data-task-bar]')).toHaveLength(2));
    q(el, '[data-item-id="a"]').click();
    const dialog = q(el, '.cg-dlg');
    const deps = dialog.querySelector<HTMLInputElement>('[name="deps"]')!;
    deps.value = 'c';
    deps.dispatchEvent(new Event('input', { bubbles: true }));
    dialog.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    expect(dialog.querySelector('.cg-dlg-err')!.textContent).toContain('C → A → B → C');
    expect(seen).toEqual([]);
  });

  it('shows the cycle banner for a loop through a hidden task, with its name', async () => {
    const loop = [task('a', '2026-12-07', '2026-12-08', { deps: 'c', owner: 'qq' }), task('b', '2026-12-09', '2026-12-10', { deps: 'a' }), task('c', '2026-12-11', '2026-12-12', { deps: 'b', owner: 'qq' })];
    const { el } = await run({ autoSchedule: true }, loop);
    el.gridEngine.setQuickSearch('qq');
    await vi.waitFor(() => expect(all(el, '[data-task-bar]')).toHaveLength(2));
    expect(q(el, '.cg-gantt-note-bad')!.textContent).toContain('B');
  });

  it('shows every filtered task when the grid is paged, as the pager is hidden', async () => {
    const { el } = await run();
    el.gridEngine.setPagination({ enabled: true, pageSize: 1 });
    await vi.waitFor(() => expect(all(el, '[data-task-bar]').map((b) => b.dataset.taskBar)).toEqual(['a', 'b', 'c']));
  });
});

describe('moving a task that has no end', () => {
  it('keeps a milestone a milestone, and writes no end for a task that had none', async () => {
    const { el, seen } = await run({ milestoneField: 'ms' }, [{ id: 'm', title: 'M', start: '2026-12-07', ms: true }, { id: 'n', title: 'N', start: '2026-12-07' }]);
    key(q(el, '[data-task-bar="m"]'), 'ArrowRight');
    key(q(el, '[data-task-bar="n"]'), 'ArrowRight');
    expect(seen.map((s) => s.detail)).toEqual([{ rowId: 'm', start: '2026-12-08', end: '2026-12-08' }, { rowId: 'n', start: '2026-12-08', end: undefined }]);
  });
});

describe('a drag when the chart goes', () => {
  it('raises nothing when the chart is removed before the pointer is let go', async () => {
    const { el, seen } = await run();
    pointer(q(el, '[data-task-bar="a"]'), 'pointerdown', 100);
    pointer(window, 'pointermove', 100 + 34 * 2);
    el.ganttView = null;
    pointer(window, 'pointerup', 100 + 34 * 2);
    expect(seen).toEqual([]);
  });
});

describe('read-only', () => {
  it('turns off moving as well as resizing, linking and the task box', async () => {
    const { el, seen } = await run({}, ROWS, { 'read-only': '' });
    const bar = q(el, '[data-task-bar="a"]');
    expect(bar.hasAttribute('data-movable')).toBe(false);
    key(bar, 'ArrowRight');
    pointer(bar, 'pointerdown', 100);
    pointer(window, 'pointerup', 100 + 34 * 2);
    expect(seen).toEqual([]);
    expect(all(el, '.cg-gantt-shift')).toHaveLength(0);
  });
});

describe('a drag left open when the element leaves the page', () => {
  it('does not raise an event afterwards, and leaves no window listener', async () => {
    const { el, seen } = await run();
    const add = vi.spyOn(window, 'addEventListener');
    const remove = vi.spyOn(window, 'removeEventListener');
    pointer(q(el, '[data-task-bar="a"] [data-edge="end"]'), 'pointerdown', 100);
    el.remove();
    await new Promise((r) => setTimeout(r, 5));
    pointer(window, 'pointerup', 100 + 68);
    expect(seen).toEqual([]);
    for (const [type] of add.mock.calls) expect(remove.mock.calls.some(([t]) => t === type)).toBe(true);
  });
});

describe('saying a move to a screen reader', () => {
  const said = (el: El) => q(el, '[data-gantt-live]').textContent;
  const later = () => vi.advanceTimersByTime(300);
  afterEach(() => vi.useRealTimers());

  it('says the new dates of a bar moved by a key, in the language of the grid', async () => {
    const { el } = await run({}, ROWS, { locale: 'en-GB' });
    vi.useFakeTimers();
    key(q(el, '[data-task-bar="a"]'), 'ArrowRight');
    later();
    expect(said(el)).toBe('A moved to 8 December to 12 December');
  });

  it('says only the last of keys pressed in a row', async () => {
    const { el } = await run({}, ROWS, { locale: 'en-GB' });
    vi.useFakeTimers();
    key(q(el, '[data-task-bar="a"]'), 'ArrowRight');
    key(q(el, '[data-task-bar="a"]'), 'ArrowLeft');
    later();
    expect(said(el)).toBe('A moved to 6 December to 10 December');
  });

  it('says a resize by key and the move of a shift button', async () => {
    const { el } = await run({}, ROWS, { locale: 'de-DE' });
    vi.useFakeTimers();
    key(q(el, '[data-task-bar="a"]'), 'ArrowRight', { altKey: true, shiftKey: true });
    later();
    expect(said(el)).toBe('A now runs 7. Dezember to 12. Dezember');
    q(el, '[data-task-bar="a"] [aria-label="Shift 1 day later"]').click();
    later();
    expect(said(el)).toBe('A moved to 8. Dezember to 12. Dezember');
  });

  it('says nothing when the task cannot be moved', async () => {
    const { el } = await run({ movable: false }, ROWS, { locale: 'en-GB' });
    vi.useFakeTimers();
    key(q(el, '[data-task-bar="a"]'), 'ArrowRight');
    later();
    expect(said(el)).toBe('');
  });
});

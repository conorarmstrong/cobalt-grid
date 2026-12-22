/* eslint-disable @typescript-eslint/no-explicit-any -- the element is driven through properties its type does not carry in these tests */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CobaltGridElement, defineCobaltGridElement } from '../index';

defineCobaltGridElement();
vi.setConfig({ testTimeout: 30_000 });

type Row = Record<string, unknown>;
type El = CobaltGridElement<Row> & Record<string, any>;

// 2026-12-07 is a Monday
const task = (id: string, start: string, end: string, extra: Row = {}) => ({ id, title: id.toUpperCase(), start, end, ...extra });
const ROWS = [
  task('a', '2026-12-07', '2026-12-11', { pct: 40, owner: 'Ann Lee', group: 'Build', who: 'Ann:100%' }),
  task('b', '2026-12-14', '2026-12-16', { deps: 'a', group: 'Build', bs: '2026-12-12', be: '2026-12-15', who: 'Ann:100%, Bob' }),
  task('c', '2026-12-15', '2026-12-15', { deps: 'bSS', group: 'Ship', milestone: true }),
  task('d', '', '', { group: 'Ship' }),
];
const COLUMNS = ['title', 'start', 'end', 'deps', 'pct', 'owner', 'group'].map((key) => ({ key, title: key, width: 100 }));
const VIEW = { titleField: 'title', startField: 'start', endField: 'end', dependencyField: 'deps', progressField: 'pct', ownerField: 'owner', groupField: 'group', milestoneField: 'milestone', todayDate: '2026-12-07' };

function mount(rows: Row[] = ROWS): El {
  const el = document.createElement('cobalt-grid') as El;
  document.body.appendChild(el);
  el.columns = COLUMNS;
  el.rows = rows.map((r) => ({ ...r }));
  return el;
}
const q = (el: Element, sel: string) => el.shadowRoot!.querySelector(sel) as HTMLElement;
const all = (el: Element, sel: string) => [...el.shadowRoot!.querySelectorAll<HTMLElement>(sel)];
const shown = async (el: El) => vi.waitFor(() => expect(q(el, '.cg-gantt-scroll')).not.toBeNull(), { timeout: 8000 });
afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

describe('ganttView', () => {
  it('replaces the table with the chart, and brings it back', async () => {
    const el = mount();
    el.ganttView = VIEW;
    await shown(el);
    expect(q(el, '.grid').style.display).toBe('none');
    expect(all(el, '[data-task-bar]').map((b) => b.dataset.taskBar)).toEqual(['a', 'b', 'c']);
    el.ganttView = null;
    await vi.waitFor(() => expect(q(el, '.cg-gantt')).toBeNull());
    expect(q(el, '.grid').style.display).toBe('');
  });

  it('draws the rows the grid shows, so a filter narrows the chart', async () => {
    const el = mount();
    el.ganttView = VIEW;
    await shown(el);
    el.gridEngine.setColumnFilter({ colKey: 'title', operator: 'equals', value: 'B' }, 'title');
    await vi.waitFor(() => expect(all(el, '[data-task-bar]').map((b) => b.dataset.taskBar)).toEqual(['b']));
  });

  it('draws a summary row per phase, the owner, the progress and a milestone, and collapses a phase', async () => {
    const el = mount();
    el.ganttView = VIEW;
    await shown(el);
    expect(all(el, '[data-phase]').map((p) => p.dataset.phase)).toEqual(['Build', 'Ship']);
    expect(q(el, '[data-task-row="a"]').textContent).toContain('AL');
    expect(q(el, '[data-task-row="a"]').textContent).toContain('40%');
    expect(q(el, '.cg-gantt-milestone')).not.toBeNull();
    expect(q(el, '[data-task-row="d"]').textContent).toContain('No dates');
    q(el, '[data-phase="Build"]').click();
    await vi.waitFor(() => expect(q(el, '[data-task-row="a"]')).toBeNull());
    expect(q(el, '[data-phase="Build"]').getAttribute('aria-expanded')).toBe('false');
    q(el, '[data-phase="Build"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await vi.waitFor(() => expect(q(el, '[data-task-row="a"]')).not.toBeNull());
  });

  it('draws each link type from the right sides of its bars', async () => {
    const el = mount([task('a', '2026-12-07', '2026-12-11'), task('b', '2026-12-14', '2026-12-16', { deps: 'a' }), task('c', '2026-12-14', '2026-12-16', { deps: 'aSS' }), task('d', '2026-12-14', '2026-12-16', { deps: ['aFF+1'] }), task('e', '2026-12-14', '2026-12-16', { deps: [{ id: 'a', type: 'SF' }] })]);
    el.ganttView = { ...VIEW, groupField: undefined };
    await shown(el);
    const link = (id: string) => q(el, `[data-link="${id}"]`);
    expect(['b', 'c', 'd', 'e'].map((x) => link(`a>${x}`).getAttribute('data-link-type'))).toEqual(['FS', 'SS', 'FF', 'SF']);
    const start = (id: string) => link(id).getAttribute('d')!.split(' ')[1];
    expect(Number(start('a>b'))).toBeGreaterThan(Number(start('a>c')));
    expect(start('a>d')).toBe(start('a>b'));
    expect(start('a>e')).toBe(start('a>c'));
  });

  it('switches the scale with the buttons and on the option', async () => {
    const el = mount();
    el.ganttView = VIEW;
    await shown(el);
    const day = q(el, '.cg-gantt-day').style.width;
    expect(day).toBe('34px');
    q(el, '[data-zoom="month"]').click();
    await vi.waitFor(() => expect(q(el, '.cg-gantt-day').style.width).toBe('11px'));
    expect(q(el, '[data-zoom="month"]').getAttribute('aria-pressed')).toBe('true');
    el.ganttView = { ...VIEW, zoom: 'week' };
    await vi.waitFor(() => expect(q(el, '.cg-gantt-day').style.width).toBe('20px'));
  });

  it('plans from the links and raises the plan to apply', async () => {
    const el = mount([task('a', '2026-12-07', '2026-12-08'), task('b', '2026-12-07', '2026-12-08', { deps: 'a' })]);
    const seen: Row[] = [];
    el.addEventListener('cobalt-gantt-schedule', (e) => seen.push((e as CustomEvent).detail));
    el.ganttView = { ...VIEW, groupField: undefined, autoSchedule: true };
    await shown(el);
    const apply = q(el, '[data-apply]');
    expect(apply.textContent).toContain('1');
    apply.click();
    expect(seen).toEqual([{ changes: [{ rowId: 'b', start: '2026-12-09', end: '2026-12-10' }] }]);
  });

  it('reports a loop in the links', async () => {
    const el = mount([task('a', '2026-12-07', '2026-12-08', { deps: 'b' }), task('b', '2026-12-07', '2026-12-08', { deps: 'a' })]);
    el.ganttView = { ...VIEW, groupField: undefined, autoSchedule: true };
    await shown(el);
    expect(q(el, '[role="alert"]').textContent).toContain('A');
  });

  it('draws the baseline, its variance and the resource load', async () => {
    const el = mount();
    el.ganttView = { ...VIEW, baselineStartField: 'bs', baselineEndField: 'be', resourceField: 'who', showResourceLoad: true };
    await shown(el);
    expect(q(el, '[data-baseline="b"]')).not.toBeNull();
    expect(q(el, '[data-variance="b"]')).not.toBeNull();
    expect(all(el, '[data-resource-name]').map((r) => r.dataset.resourceName)).toEqual(['Ann', 'Bob']);
    expect(all(el, '[data-load-day]').length).toBeGreaterThan(3);
    // The names list scrolls, so the keyboard must reach it
    expect(q(el, '.cg-gantt-res-names').tabIndex).toBe(0);
  });

  it('marks a critical path of the plan, and the highlight can be turned off', async () => {
    const el = mount([task('a', '2026-12-07', '2026-12-08'), task('b', '2026-12-07', '2026-12-08', { deps: 'a' }), task('x', '2026-12-07', '2026-12-07')]);
    el.ganttView = { ...VIEW, groupField: undefined, autoSchedule: true };
    await shown(el);
    expect(all(el, '[data-critical="true"]').map((b) => b.dataset.taskItem)).toEqual(['a', 'b']);
    expect(q(el, '[data-link="a>b"]').getAttribute('stroke')).toBe('#f59e0b');
    const box = q(el, 'input[data-critical]') as HTMLInputElement;
    box.checked = false;
    box.dispatchEvent(new Event('change', { bubbles: true }));
    await vi.waitFor(() => expect(q(el, '[data-link="a>b"]').getAttribute('stroke')).not.toBe('#f59e0b'));
  });

  it('shades the days the calendar does not work', async () => {
    const el = mount();
    el.ganttView = { ...VIEW, calendar: { workWeek: [1, 2, 3, 4], holidays: ['2026-12-08'] } };
    await shown(el);
    // Fridays and the holiday are shaded as well as the weekend
    expect(all(el, '.cg-gantt-off').length).toBeGreaterThan(all(el, '.cg-gantt-day').length / 7 * 2);
  });

  it('draws bars in working time when the calendar sets working hours', async () => {
    const el = mount([task('a', '2026-12-07T09:00', '2026-12-07T17:00')]);
    el.ganttView = { ...VIEW, groupField: undefined, calendar: { workHours: { start: '09:00', end: '17:00' } } };
    await shown(el);
    expect(parseFloat(q(el, '[data-task-bar="a"]').style.width)).toBeCloseTo(34, 0);
  });

  const HOURS = { workHours: { start: '09:00', end: '17:00', breaks: [{ start: '12:00', end: '13:00' }] } };
  const px = (el: CobaltGridElement, id: string) => {
    const bar = q(el, `[data-task-bar="${id}"]`);
    return { left: parseFloat(bar.style.left), width: parseFloat(bar.style.width) };
  };

  it('does not count a break, and snaps a bar that starts out of hours to working time', async () => {
    const el = mount([task('a', '2026-12-07T09:00', '2026-12-07T17:00'), task('b', '2026-12-07T09:00', '2026-12-07T15:00'), task('c', '2026-12-07T07:00', '2026-12-07T18:00')]);
    el.ganttView = { ...VIEW, groupField: undefined, calendar: HOURS };
    await shown(el);
    expect(px(el, 'a').width).toBeCloseTo(34, 5);
    expect(px(el, 'b').width).toBeCloseTo((300 / 420) * 34, 5);
    expect(px(el, 'c')).toEqual(px(el, 'a'));
  });

  it('plans hour tasks across days and offers datetimes', async () => {
    const el = mount([task('a', '2026-12-11T13:00', '2026-12-11T17:00'), task('b', '2026-12-11T09:00', '2026-12-11T11:00', { deps: 'a' })]);
    const seen: unknown[] = [];
    el.addEventListener('cobalt-gantt-schedule', (e) => seen.push((e as CustomEvent).detail));
    el.ganttView = { ...VIEW, groupField: undefined, dependencyField: 'deps', autoSchedule: true, calendar: HOURS };
    await shown(el);
    q(el, '[data-apply]').click();
    expect(seen).toEqual([{ changes: [{ rowId: 'b', start: '2026-12-14T09:00', end: '2026-12-14T11:00' }] }]);
  });
});

describe('moving a task', () => {
  const run = async () => {
    const el = mount([task('a', '2026-12-07', '2026-12-11'), task('b', '2026-12-14', '2026-12-16')]);
    const seen: Row[] = [];
    el.addEventListener('cobalt-gantt-shift', (e) => seen.push((e as CustomEvent).detail));
    el.ganttView = { ...VIEW, groupField: undefined };
    await shown(el);
    return { el, seen };
  };
  const key = (node: HTMLElement, k: string, init: KeyboardEventInit = {}) => node.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init }));

  it('raises the new dates when a bar is dragged, and snaps to whole days', async () => {
    const { el, seen } = await run();
    const bar = q(el, '[data-task-bar="a"]');
    bar.dispatchEvent(new MouseEvent('pointerdown', { clientX: 100, bubbles: true, cancelable: true }));
    window.dispatchEvent(new MouseEvent('pointermove', { clientX: 100 + 34 * 2 + 5 }));
    expect(bar.style.transform).toBe('translateX(68px)');
    window.dispatchEvent(new MouseEvent('pointerup', { clientX: 100 + 34 * 2 + 5 }));
    expect(seen).toEqual([{ rowId: 'a', start: '2026-12-09', end: '2026-12-13' }]);
    expect(bar.style.transform).toBe('');
  });

  it('moves a task with the arrow keys, a week with Shift, and walks the bars with Up and Down', async () => {
    const { el, seen } = await run();
    const a = q(el, '[data-task-bar="a"]');
    a.focus();
    key(a, 'ArrowRight');
    key(a, 'ArrowLeft', { shiftKey: true });
    expect(seen).toEqual([
      { rowId: 'a', start: '2026-12-08', end: '2026-12-12' },
      { rowId: 'a', start: '2026-11-30', end: '2026-12-04' },
    ]);
    key(a, 'ArrowDown');
    expect(el.shadowRoot!.activeElement).toBe(q(el, '[data-task-bar="b"]'));
    key(q(el, '[data-task-bar="b"]'), 'Home');
    expect(el.shadowRoot!.activeElement).toBe(a);
  });

  it('has one bar in the tab order, and a pointer shortcut for each way on wide bars', async () => {
    const { el, seen } = await run();
    expect(all(el, '[data-task-bar]').filter((b) => b.tabIndex === 0)).toHaveLength(1);
    q(el, '[aria-label="Shift 1 day later"]').click();
    expect(seen).toHaveLength(1);
  });

  it('keeps nothing interactive inside a bar that is a button, so a screen reader meets one control', async () => {
    const { el } = await run();
    const shifts = all(el, '.cg-gantt-shift');
    expect(shifts.length).toBeGreaterThan(0);
    for (const shift of shifts) {
      expect(shift.getAttribute('aria-hidden')).toBe('true');
      expect(shift.querySelector('button, [tabindex]')).toBeNull();
    }
    expect(all(el, '[data-task-bar] button')).toHaveLength(0);
  });

  it('does not move when movable is false', async () => {
    const el = mount([task('a', '2026-12-07', '2026-12-11')]);
    const seen: Row[] = [];
    el.addEventListener('cobalt-gantt-shift', (e) => seen.push((e as CustomEvent).detail));
    el.ganttView = { ...VIEW, groupField: undefined, movable: false };
    await shown(el);
    const a = q(el, '[data-task-bar="a"]');
    key(a, 'ArrowRight');
    a.dispatchEvent(new MouseEvent('pointerdown', { clientX: 0, bubbles: true }));
    window.dispatchEvent(new MouseEvent('pointerup', { clientX: 200 }));
    expect(seen).toEqual([]);
    expect(q(el, '.cg-gantt-shift')).toBeNull();
  });

  it('keeps the focus on the bar when the rows change', async () => {
    const { el } = await run();
    const a = q(el, '[data-task-bar="a"]');
    a.focus();
    el.rows = [task('a', '2026-12-07', '2026-12-11', { title: 'Alpha' }), task('b', '2026-12-14', '2026-12-16')];
    await vi.waitFor(() => expect(q(el, '[data-task-bar="a"]').getAttribute('aria-label')).toContain('Alpha'));
    expect(el.shadowRoot!.activeElement).toBe(q(el, '[data-task-bar="a"]'));
  });
});

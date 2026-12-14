import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GanttView } from '../index';

// A lazy part downloads on its own schedule, which is slower while other test files run
vi.setConfig({ testTimeout: 30_000 });

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let host: HTMLDivElement;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = '';
});
async function mount(node: React.ReactElement) {
  if (!root) {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  }
  await act(async () => root!.render(node));
  // Let a lazy part load
  await act(async () => new Promise((r) => setTimeout(r, 30)));
}

// 2026-12-07 is a Monday
const task = (id: string, start: string, end: string, extra: Record<string, unknown> = {}) => ({ id, title: id.toUpperCase(), start, end, ...extra });
const rowsOf = (list: Array<Record<string, unknown>>) => list.map((d) => ({ id: d.id as string, data: d }));
const base = { titleField: 'title', startField: 'start', endField: 'end', dependencyField: 'deps', todayDate: '2026-12-07' };
const bar = (id: string) => host.querySelector<HTMLElement>(`[data-task-bar="${id}"]`);
const link = (id: string) => host.querySelector<SVGPathElement>(`[data-link="${id}"]`);

describe('Gantt links', () => {
  it('draws each link type from the right sides of its bars', async () => {
    const rows = rowsOf([
      task('a', '2026-12-07', '2026-12-11'),
      task('b', '2026-12-14', '2026-12-16', { deps: 'a' }),
      task('c', '2026-12-14', '2026-12-16', { deps: 'aSS' }),
      task('d', '2026-12-14', '2026-12-16', { deps: ['aFF+1'] }),
      task('e', '2026-12-14', '2026-12-16', { deps: [{ id: 'a', type: 'SF' }] }),
    ]);
    await mount(<GanttView {...base} rows={rows} />);
    expect(link('a>b')!.getAttribute('data-link-type')).toBe('FS');
    expect(link('a>c')!.getAttribute('data-link-type')).toBe('SS');
    expect(link('a>d')!.getAttribute('data-link-type')).toBe('FF');
    expect(link('a>e')!.getAttribute('data-link-type')).toBe('SF');
    const start = (id: string) => link(id)!.getAttribute('d')!.split(' ')[1];
    const aLeft = Number(start('a>c'));
    const aRight = Number(start('a>b'));
    expect(aRight).toBeGreaterThan(aLeft);
    expect(start('a>d')).toBe(String(aRight));
    expect(start('a>e')).toBe(String(aLeft));
  });
});

describe('Gantt automatic scheduling', () => {
  const rows = rowsOf([
    task('a', '2026-12-07', '2026-12-11'),
    task('b', '2026-12-08', '2026-12-09', { deps: 'a' }),
  ]);
  it('moves a dependent task to the working day after its predecessor, and offers to apply it', async () => {
    const onSchedule = vi.fn();
    await mount(<GanttView {...base} rows={rows} autoSchedule onSchedule={onSchedule} />);
    const button = [...host.querySelectorAll('button')].find((b) => b.textContent!.includes('Apply schedule'))!;
    expect(button.textContent).toContain('(1)');
    act(() => button.click());
    expect(onSchedule).toHaveBeenCalledWith([{ rowId: 'b', start: '2026-12-14', end: '2026-12-15' }]);
  });
  it('shows no button when the rows already match the plan', async () => {
    const fixed = rowsOf([task('a', '2026-12-07', '2026-12-11'), task('b', '2026-12-14', '2026-12-15', { deps: 'a' })]);
    await mount(<GanttView {...base} rows={fixed} autoSchedule onSchedule={vi.fn()} />);
    expect([...host.querySelectorAll('button')].some((b) => b.textContent!.includes('Apply schedule'))).toBe(false);
  });
  it('does nothing to the dates without autoSchedule', async () => {
    const onSchedule = vi.fn();
    await mount(<GanttView {...base} rows={rows} onSchedule={onSchedule} />);
    expect(host.textContent).not.toContain('Apply schedule');
  });
  it('highlights the computed critical path', async () => {
    const list = rowsOf([
      task('a', '2026-12-07', '2026-12-09'),
      task('b', '2026-12-07', '2026-12-07'),
      task('c', '2026-12-10', '2026-12-11', { deps: 'a, b' }),
    ]);
    await mount(<GanttView {...base} rows={list} autoSchedule />);
    expect(bar('a')!.dataset.critical).toBe('true');
    expect(bar('c')!.dataset.critical).toBe('true');
    expect(bar('b')!.dataset.critical).toBeUndefined();
  });
  it('shows a clear error for a circular dependency and still draws the tasks', async () => {
    const loop = rowsOf([task('a', '2026-12-07', '2026-12-08', { deps: 'b' }), task('b', '2026-12-09', '2026-12-10', { deps: 'a' })]);
    await mount(<GanttView {...base} rows={loop} autoSchedule />);
    const alert = host.querySelector('[role="alert"]')!;
    expect(alert.textContent).toContain('Circular dependency');
    expect(alert.textContent).toContain('A');
    expect(alert.textContent).toContain('B');
    expect(bar('a')).not.toBeNull();
  });
  it('respects a start no earlier than constraint', async () => {
    const list = rowsOf([task('a', '2026-12-07', '2026-12-08', { kind: 'snet', on: '2026-12-10' })]);
    const onSchedule = vi.fn();
    await mount(<GanttView {...base} rows={list} autoSchedule constraintField="kind" constraintDateField="on" onSchedule={onSchedule} />);
    act(() => [...host.querySelectorAll('button')].find((b) => b.textContent!.includes('Apply schedule'))!.click());
    expect(onSchedule).toHaveBeenCalledWith([{ rowId: 'a', start: '2026-12-10', end: '2026-12-11' }]);
  });
  it('flags a task that cannot meet its constraint', async () => {
    const list = rowsOf([
      task('a', '2026-12-07', '2026-12-11'),
      task('b', '2026-12-14', '2026-12-14', { deps: 'a', kind: 'snlt', on: '2026-12-09' }),
    ]);
    await mount(<GanttView {...base} rows={list} autoSchedule constraintField="kind" constraintDateField="on" />);
    expect(host.querySelector('[role="status"]')!.textContent).toContain('B');
    expect(bar('b')!.querySelector('[data-conflict="true"]')).not.toBeNull();
  });
  it('counts durations in working days with a calendar', async () => {
    const list = rowsOf([task('a', '2026-12-07', '2026-12-10'), task('b', '2026-12-10', '2026-12-10', { deps: 'a' })]);
    const onSchedule = vi.fn();
    await mount(<GanttView {...base} rows={list} autoSchedule calendar={{ holidays: ['2026-12-08'] }} onSchedule={onSchedule} />);
    // a is 3 working days from Monday, with Tuesday off, so it ends on Thursday and b waits until Friday
    act(() => [...host.querySelectorAll('button')].find((b) => b.textContent!.includes('Apply schedule'))!.click());
    expect(onSchedule).toHaveBeenCalledWith([{ rowId: 'b', start: '2026-12-11', end: '2026-12-11' }]);
  });
  it('plans a dependent task that has no start', async () => {
    const list = rowsOf([task('a', '2026-12-07', '2026-12-07'), task('b', '', '', { deps: 'a' })]);
    const onSchedule = vi.fn();
    await mount(<GanttView {...base} rows={list} autoSchedule onSchedule={onSchedule} />);
    expect(bar('b')).not.toBeNull();
  });
});

describe('Gantt non-working days', () => {
  it('shades the holidays and days off of a calendar', async () => {
    const list = rowsOf([task('a', '2026-12-07', '2026-12-10')]);
    await mount(<GanttView {...base} rows={list} calendar={{ holidays: ['2026-12-08'], workWeek: [1, 2, 3, 4] }} />);
    const shaded = host.querySelectorAll('[style*="rgba(148, 163, 184, 0.055)"]').length;
    const plain = rowsOf([task('a', '2026-12-07', '2026-12-10')]);
    await mount(<GanttView {...base} rows={plain} />);
    const weekend = host.querySelectorAll('[style*="rgba(148, 163, 184, 0.055)"]').length;
    expect(shaded).not.toBe(weekend);
  });
});

describe('Gantt baselines', () => {
  const list = rowsOf([task('a', '2026-12-09', '2026-12-11', { bs: '2026-12-07', be: '2026-12-09' })]);
  it('draws the baseline under the bar and shows the variance', async () => {
    await mount(<GanttView {...base} rows={list} baselineStartField="bs" baselineEndField="be" />);
    expect(host.querySelector('[data-baseline="a"]')).not.toBeNull();
    expect(host.querySelector('[data-variance="a"]')!.textContent).toBe('+2d');
    expect([...bar('a')!.querySelectorAll('[title]')].some((e) => e.getAttribute('title')!.includes('start +2d, finish +2d'))).toBe(true);
  });
  it('draws nothing without a baseline', async () => {
    await mount(<GanttView {...base} rows={list} />);
    expect(host.querySelector('[data-baseline]')).toBeNull();
  });
  it('shows an early task as negative', async () => {
    const early = rowsOf([task('a', '2026-12-07', '2026-12-08', { bs: '2026-12-09', be: '2026-12-10' })]);
    await mount(<GanttView {...base} rows={early} baselineStartField="bs" baselineEndField="be" />);
    expect(host.querySelector('[data-variance="a"]')!.textContent).toBe('-2d');
  });
});

describe('Gantt resources', () => {
  const list = rowsOf([
    task('a', '2026-12-07', '2026-12-08', { who: 'Ann, Bob:50%' }),
    task('b', '2026-12-08', '2026-12-09', { who: ['Ann'] }),
  ]);
  it('draws the load of each resource and marks overload', async () => {
    await mount(<GanttView {...base} rows={list} resourceField="who" showResourceLoad />);
    // The resource part is a lazy download, slower while other tests run
    await vi.waitFor(async () => {
      await act(async () => new Promise((r) => setTimeout(r, 10)));
      expect(host.querySelector('[data-resource-name="Ann"]')).not.toBeNull();
    }, { timeout: 8000 });
    expect(host.querySelector('[data-resource-name="Bob"]')).not.toBeNull();
    const annRow = host.querySelector('[data-resource-row="Ann"]')!;
    const days = [...annRow.querySelectorAll<HTMLElement>('[data-hours]')].map((d) => Number(d.dataset.hours));
    expect(days).toEqual([8, 16, 8]);
    expect(annRow.querySelectorAll('[data-over="true"]')).toHaveLength(1);
    expect(host.querySelector('[data-resource-name="Ann"]')!.textContent).toContain('Overloaded');
    expect(host.querySelector('[data-resource-name="Bob"]')!.textContent).not.toContain('Overloaded');
  });
  it('is not drawn unless asked for', async () => {
    await mount(<GanttView {...base} rows={list} resourceField="who" />);
    expect(host.querySelector('[data-resource-load]')).toBeNull();
  });
});

describe('Gantt working hours', () => {
  const hours = { workHours: { start: '09:00', end: '17:00', breaks: [{ start: '12:00', end: '13:00' }] } };
  const px = (id: string) => {
    const el = bar(id)!.querySelector<HTMLElement>('[title]')!;
    return { left: parseFloat(el.style.left), width: parseFloat(el.style.width) };
  };

  it('keeps day behaviour without working hours', async () => {
    const rows = rowsOf([task('a', '2026-12-07', '2026-12-08')]);
    await mount(<GanttView {...base} rows={rows} />);
    // The end date is the moment the task ends, as before
    expect(px('a').width).toBe(34);
  });

  it('draws bars as wide as the working time they hold', async () => {
    const rows = rowsOf([task('a', '2026-12-07T09:00', '2026-12-07T17:00'), task('b', '2026-12-07T09:00', '2026-12-07T15:00')]);
    await mount(<GanttView {...base} calendar={hours} rows={rows} />);
    expect(px('a').width).toBeCloseTo(34, 5);
    // Six hours on the clock hold five worked, as the lunch hour is not
    expect(px('b').width).toBeCloseTo((300 / 420) * 34, 5);
  });

  it('snaps a bar that starts out of hours to working time', async () => {
    const rows = rowsOf([task('a', '2026-12-07T07:00', '2026-12-07T18:00'), task('b', '2026-12-07T09:00', '2026-12-07T17:00')]);
    await mount(<GanttView {...base} calendar={hours} rows={rows} />);
    expect(px('a')).toEqual(px('b'));
  });

  it('plans hour tasks across days and offers datetimes', async () => {
    const onSchedule = vi.fn();
    const rows = rowsOf([
      task('a', '2026-12-11T13:00', '2026-12-11T17:00'),
      task('b', '2026-12-11T09:00', '2026-12-11T11:00', { deps: 'a' }),
    ]);
    await mount(<GanttView {...base} calendar={hours} autoSchedule onSchedule={onSchedule} rows={rows} />);
    const apply = [...host.querySelectorAll('button')].find((b) => /schedule/i.test(b.textContent ?? ''));
    expect(apply).toBeTruthy();
    await act(async () => apply!.click());
    expect(onSchedule).toHaveBeenCalledWith([{ rowId: 'b', start: '2026-12-14T09:00', end: '2026-12-14T11:00' }]);
  });
});

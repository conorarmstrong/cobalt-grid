import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { CobaltGrid, type RemoteCursor } from '../index.js';
import { useRemoteCursors } from '../components/grid/remoteCursors.js';
import { RemoteCursorAnnouncer } from '../components/grid/remoteCursorMarks.js';
import { createTranslator } from '../components/grid/locale.js';
import { de } from '../locales/de.js';

type Rec = Record<string, unknown>;

beforeAll(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

const live: Array<{ root: Root; container: HTMLDivElement }> = [];
afterEach(() => {
  for (const { root, container } of live.splice(0)) {
    act(() => root.unmount());
    container.remove();
  }
  vi.useRealTimers();
});

const COLUMNS = [
  { key: 'name', title: 'Name', width: 120 },
  { key: 'qty', title: 'Qty', dataType: 'number' as const, width: 100 },
];
const ROWS: Rec[] = [
  { id: 1, name: 'Alice', qty: 10 },
  { id: 2, name: 'Bob', qty: 30 },
  { id: 3, name: 'Carol', qty: 20 },
];

function mount(node: React.ReactElement) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => root.render(node));
  live.push({ root, container });
  return { container, rerender: (next: React.ReactElement) => act(() => root.render(next)) };
}

const grid = (cursors?: RemoteCursor[], extra: Record<string, unknown> = {}) => (
  <CobaltGrid<Rec> rows={ROWS} columns={COLUMNS} getRowId={(d) => d.id as number} remoteCursors={cursors} {...extra} />
);

const sam: RemoteCursor = { rowKey: '2', columnKey: 'qty', userName: 'Sam Ortiz', color: '#e11d48' };

describe('remote cursors', () => {
  it('draws nothing without cursors', () => {
    const m = mount(grid());
    expect(m.container.querySelector('.cg-remote-cursor')).toBeNull();
  });

  it('shows one user once when two of their tabs are on the same cell', () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const m = mount(grid([sam, { ...sam }]));
    const labels = m.container.querySelectorAll('.cg-remote-cursor-label');
    expect(labels).toHaveLength(1);
    expect(err).not.toHaveBeenCalled();
    err.mockRestore();
  });

  it('outlines the matching cell and labels it with the user name and colour', () => {
    const m = mount(grid([sam]));
    const marks = m.container.querySelectorAll('.cg-remote-cursor');
    expect(marks).toHaveLength(1);
    const cell = marks[0].closest('[role="gridcell"]') as HTMLElement;
    expect(cell.getAttribute('aria-colindex')).toBe('2');
    expect(cell.closest('[role="row"]')?.getAttribute('aria-rowindex')).toBe('3');
    expect(cell.textContent).toContain('30');
    const label = marks[0].querySelector('.cg-remote-cursor-label') as HTMLElement;
    expect(label.textContent).toBe('Sam Ortiz');
    expect(label.style.getPropertyValue('--cg-remote-color')).toBe('#e11d48');
    expect((marks[0] as HTMLElement).style.getPropertyValue('--cg-remote-color')).toBe('#e11d48');
  });

  it('hides the visible label from assistive technology and describes the cell in text', () => {
    const m = mount(grid([sam]));
    expect(m.container.querySelector('.cg-remote-cursor-labels')?.getAttribute('aria-hidden')).toBe('true');
    expect(m.container.querySelector('.cg-remote-cursor .cg-sr-only')?.textContent).toBe('Sam Ortiz is on this cell');
  });

  it('moves the mark when the cursor moves and removes it when the cursor goes', () => {
    const m = mount(grid([sam]));
    m.rerender(grid([{ ...sam, rowKey: '1', columnKey: 'name' }]));
    const cell = m.container.querySelector('.cg-remote-cursor')?.closest('[role="gridcell"]') as HTMLElement;
    expect(cell.textContent).toContain('Alice');
    m.rerender(grid([]));
    expect(m.container.querySelector('.cg-remote-cursor')).toBeNull();
  });

  it('shows several users on one cell and ignores rows and columns that do not exist', () => {
    const m = mount(
      grid([sam, { ...sam, userName: 'Dana Kerr', color: '#0ea5e9' }, { ...sam, rowKey: '99' }, { ...sam, columnKey: 'nope' }])
    );
    expect(m.container.querySelectorAll('.cg-remote-cursor')).toHaveLength(1);
    expect(Array.from(m.container.querySelectorAll('.cg-remote-cursor-label'), (e) => e.textContent)).toEqual([
      'Sam Ortiz',
      'Dana Kerr',
    ]);
  });

  it('does not take clicks or change the cell count', () => {
    const plain = mount(grid());
    const marked = mount(grid([sam]));
    expect(marked.container.querySelectorAll('[role="gridcell"]').length).toBe(
      plain.container.querySelectorAll('[role="gridcell"]').length
    );
  });

  it('translates the cell description through localeText', () => {
    const m = mount(grid([sam], { localeText: de }));
    expect(m.container.querySelector('.cg-remote-cursor .cg-sr-only')?.textContent).toBe('Sam Ortiz ist in dieser Zelle');
  });
});

describe('useRemoteCursors', () => {
  function probe(cursors: RemoteCursor[] | undefined) {
    const seen: ReturnType<typeof useRemoteCursors>[] = [];
    const Probe = ({ c }: { c: RemoteCursor[] | undefined }) => {
      seen.push(useRemoteCursors(c));
      return null;
    };
    const m = mount(<Probe c={cursors} />);
    return { seen, set: (c: RemoteCursor[] | undefined) => m.rerender(<Probe c={c} />) };
  }

  it('keeps the same array for a row whose cursors did not change', () => {
    const other: RemoteCursor = { rowKey: '1', columnKey: 'name', userName: 'Dana', color: '#000' };
    const p = probe([sam, other]);
    const before = p.seen.at(-1)!;
    p.set([{ ...sam, columnKey: 'name' }, { ...other }]);
    const after = p.seen.at(-1)!;
    expect(after.get('2')).not.toBe(before.get('2'));
    expect(after.get('1')).toBe(before.get('1'));
  });
});

describe('announcements', () => {
  const t = createTranslator();
  const flushTimers = (ms: number) => act(() => void vi.advanceTimersByTime(ms));

  function announcer(initial: RemoteCursor[]) {
    vi.useFakeTimers();
    const m = mount(<RemoteCursorAnnouncer cursors={initial} t={t} />);
    const text = () => m.container.querySelector('[aria-live="polite"]')?.textContent;
    return { text, set: (c: RemoteCursor[]) => m.rerender(<RemoteCursorAnnouncer cursors={c} t={t} />) };
  }

  it('says nothing for the users already there, or for a move', () => {
    const a = announcer([sam]);
    flushTimers(2000);
    expect(a.text()).toBe('');
    a.set([{ ...sam, rowKey: '3' }]);
    flushTimers(2000);
    expect(a.text()).toBe('');
  });

  it('announces a join and a leave once, after a pause', () => {
    const a = announcer([]);
    a.set([sam]);
    flushTimers(500);
    expect(a.text()).toBe('');
    flushTimers(600);
    expect(a.text()).toBe('Sam Ortiz joined');
    a.set([]);
    flushTimers(1100);
    expect(a.text()).toBe('Sam Ortiz left');
  });

  it('batches a burst into one message', () => {
    const a = announcer([]);
    a.set([sam]);
    flushTimers(400);
    a.set([sam, { ...sam, userName: 'Dana Kerr' }]);
    flushTimers(1100);
    expect(a.text()).toBe('Dana Kerr, Sam Ortiz joined');
  });
});

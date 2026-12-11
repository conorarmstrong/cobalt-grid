import { describe, it, expect, afterEach, vi } from 'vitest';
import { CobaltGridElement, defineCobaltGridElement } from '../index';
import { parseFloatingFilter } from '../filters';

defineCobaltGridElement();
type Row = Record<string, unknown>;
const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

function mount(attrs: Record<string, string> = {}): CobaltGridElement<Row> {
  const el = document.createElement('cobalt-grid') as CobaltGridElement<Row>;
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  document.body.appendChild(el);
  return el;
}
const qa = (el: CobaltGridElement, sel: string) => Array.from(el.shadowRoot!.querySelectorAll(sel)) as HTMLElement[];
afterEach(() => (document.body.innerHTML = ''));

const columns = [
  { key: 'g', title: 'G', width: 100, editable: true },
  { key: 'n', title: 'N', width: 100, editable: true },
];

describe('the checkbox column', () => {
  it('draws one box a row when rows turn into groups, and one in a pinned row', async () => {
    const el = mount({ 'row-selection': '' });
    el.columns = columns;
    el.rows = [1, 2, 3].map((id) => ({ id, g: 'a', n: id }));
    await vi.waitFor(() => expect(qa(el, '.body .rs')).toHaveLength(3), { timeout: 5000 });
    el.engine.setPinnedTopRows([{ id: 'p', g: 'p', n: 0 }]);
    el.engine.setGrouping({ columns: ['g'] });
    await tick(20);
    for (const row of qa(el, '.body .row, .pbody .row')) {
      expect(row.querySelectorAll(':scope > .rs')).toHaveLength(1);
      expect(row.firstElementChild!.className).toBe('rs');
    }
    expect(qa(el, '.pbody .rs').length).toBeGreaterThan(0);
  });
});

it('a merged cell is drawn while any of its rows is in view', async () => {
  const el = mount();
  el.autoMergeColumns = ['g'];
  el.columns = columns;
  el.rows = Array.from({ length: 300 }, (_, i) => ({ id: i, g: 'same', n: i }));
  const vp = el.shadowRoot!.querySelector('.viewport') as HTMLElement;
  Object.defineProperty(vp, 'clientWidth', { value: 600 });
  Object.defineProperty(vp, 'clientHeight', { value: 300 });
  let top = 0;
  Object.defineProperty(vp, 'scrollTop', { get: () => top, set: (v) => (top = v) });
  top = 4000;
  vp.dispatchEvent(new Event('scroll'));
  await tick(20);
  const rows = qa(el, '.body .row').map((r) => Number(r.dataset.ri));
  expect(rows[0]).toBe(0);
  expect(rows[1]).toBeGreaterThan(50);
  expect(rows.length).toBeLessThan(60);
});

it('a server-side source that takes edits can be pasted into', async () => {
  const updateRows = vi.fn(async () => undefined);
  const el = mount({ editable: '' });
  el.columns = columns;
  el.serverSide = { getRows: async () => ({ rows: [{ id: 1, g: 'a', n: 1 }], totalRows: 1 }), updateRows };
  await vi.waitFor(() => expect((el as never as { edit: unknown }).edit).toBeTruthy(), { timeout: 5000 });
  await vi.waitFor(() => expect(el.engine.getState().visibleRows[0]?.data?.g).toBe('a'));
  el.engine.setActiveCell({ rowIndex: 0, colIndex: 0 });
  const e = new Event('paste', { bubbles: true, cancelable: true });
  Object.assign(e, { clipboardData: { getData: () => 'pasted' } });
  el.shadowRoot!.querySelector('.grid')!.dispatchEvent(e);
  await tick();
  expect(el.engine.getState().visibleRows[0].data.g).toBe('pasted');
  expect(updateRows).toHaveBeenCalledTimes(1);
});

it('lets go of mounted cells when it leaves the page, and draws them again when it comes back', async () => {
  const mountCell = vi.fn((host: HTMLElement) => void (host.textContent = 'x'));
  const unmountCell = vi.fn();
  const el = mount();
  el.columns = [{ key: 'g', title: 'G', mountCell, unmountCell }] as never;
  el.rows = [{ id: 1, g: 'a' }];
  await vi.waitFor(() => expect(mountCell).toHaveBeenCalled(), { timeout: 5000 });
  el.remove();
  expect(unmountCell).toHaveBeenCalledTimes(1);
  const before = mountCell.mock.calls.length;
  document.body.appendChild(el);
  expect(mountCell.mock.calls.length).toBeGreaterThan(before);
});

it('reports the selection when a selected row is removed', async () => {
  const el = mount({ 'row-selection': '' });
  el.columns = columns;
  el.rows = [{ id: 1, g: 'a', n: 1 }, { id: 2, g: 'b', n: 2 }];
  el.selectedRowIds = [1, 2];
  const seen: unknown[] = [];
  el.addEventListener('cobalt-row-selection-change', (e) => seen.push((e as CustomEvent).detail.selectedRowIds));
  el.engine.removeRows([1]);
  expect(seen.at(-1)).toEqual([2]);
});

it('counts a master row once when its detail panel is in the range', async () => {
  const el = mount();
  el.columns = columns;
  el.renderDetailRow = () => 'd';
  el.rows = [{ id: 1, g: 'a', n: 5 }, { id: 2, g: 'b', n: 7 }];
  el.engine.toggleMasterRowExpanded(1);
  el.engine.setSelectionRanges([{ start: { rowIndex: 0, colIndex: 1 }, end: { rowIndex: 2, colIndex: 1 } }]);
  expect(el.shadowRoot!.textContent).toContain('Sum: 12');
});

it('leaves a column out of every file when it is not exportable', () => {
  const el = mount();
  el.columns = [columns[0], { ...columns[1], exportable: false }];
  el.rows = [{ id: 1, g: 'a', n: 'secret' }];
  expect(el.exportCSV()).not.toContain('secret');
  expect(el.exportJSON()).not.toContain('secret');
});

it('reads a floating filter on a date and time column as dates', () => {
  expect(parseFloatingFilter('>2024-01-01', { key: 'd', title: 'D', dataType: 'datetime' })).toMatchObject({ operator: 'gt' });
  expect(parseFloatingFilter('>5', { key: 'b', title: 'B', dataType: 'bigint' })).toMatchObject({ operator: 'gt' });
});

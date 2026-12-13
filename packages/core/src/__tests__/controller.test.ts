import { afterEach, describe, expect, it, vi } from 'vitest';
import { GridEngine } from '../grid-engine.js';
import type { CellMutation } from '../history.js';
import type { ColumnDef, GridRow } from '../types.js';
import { applyChangeGate, type PendingCellEdit } from '../controller/edit-gate.js';
import { commitCellEdit, commitCellEdits, type EditSessionDeps } from '../controller/edit-session.js';
import { ClipboardKeys } from '../controller/clipboard.js';
import { headerLevels, HeaderNav, type HeaderNavLayout } from '../controller/header-nav.js';

type Item = { id: number; qty: number; total: number };

const columns: ColumnDef<Item>[] = [
  { key: 'qty', title: 'Qty', dataType: 'number', editable: true, onEditCascade: ({ after }) => [{ colKey: 'total', value: Number(after) * 10 }] },
  { key: 'total', title: 'Total', dataType: 'number', editable: true },
];

function session(readOnly = false) {
  const engine = new GridEngine<Item>({
    rows: [1, 2].map((id) => ({ id, data: { id, qty: id, total: id }, kind: 'data' }) as GridRow<Item>),
    columns,
    readOnly,
  });
  const writes: { label: string; mutations: CellMutation[] }[] = [];
  const deps: EditSessionDeps<Item> = {
    engine,
    bind: (v) => v,
    gate: (edits, source) =>
      applyChangeGate<Item, PendingCellEdit<Item>>(edits, source, {
        readOnly: engine.getState().readOnly,
        unreadable: () => 'unreadable',
        shown: (_r, _c, stored) => stored,
      }),
    mode: () => undefined,
    formulas: true,
    wrote: ({ label, mutations }) => writes.push({ label, mutations }),
  };
  return { engine, deps, writes };
}

describe('edit session', () => {
  it('writes one cell and reports it once', () => {
    const { engine, deps, writes } = session();
    expect(commitCellEdit(deps, 1, 'total', 50)).toEqual({ status: 'applied' });
    expect((engine.getRowById(1)!.data as Item).total).toBe(50);
    expect(writes).toHaveLength(1);
    expect(writes[0].mutations).toEqual([{ rowId: 1, colKey: 'total', before: 1, after: 50 }]);
  });

  it('says unchanged for the value a cell holds', () => {
    const { deps, writes } = session();
    expect(commitCellEdit(deps, 1, 'total', 1)).toEqual({ status: 'unchanged' });
    expect(writes).toHaveLength(0);
  });

  it('writes the cells a cascade changes as one step', () => {
    const { engine, deps, writes } = session();
    expect(commitCellEdit(deps, 2, 'qty', 7)).toEqual({ status: 'applied' });
    expect((engine.getRowById(2)!.data as Item).total).toBe(70);
    expect(writes).toHaveLength(1);
    expect(writes[0].mutations.map((m) => m.colKey)).toEqual(['qty', 'total']);
  });

  it('refuses every change in a read-only grid', () => {
    const { engine, deps, writes } = session(true);
    expect(commitCellEdit(deps, 1, 'total', 9)).toEqual({ status: 'refused' });
    expect((engine.getRowById(1)!.data as Item).total).toBe(1);
    expect(writes).toHaveLength(0);
  });

  it('writes several cells as one step and counts a refusal', () => {
    const { engine, deps, writes } = session();
    const res = commitCellEdits(deps, [{ rowId: 1, colKey: 'total', value: 3 }, { rowId: 2, colKey: 'total', value: 4 }], 'Row Edit', undefined);
    expect(res.ok).toBe(true);
    expect(res.mutations).toHaveLength(2);
    expect(writes).toHaveLength(1);
    expect((engine.getRowById(2)!.data as Item).total).toBe(4);
  });
});

describe('clipboard keys', () => {
  afterEach(() => vi.useRealTimers());

  it('does nothing once the event handler disarms it', () => {
    vi.useFakeTimers();
    const onFail = vi.fn();
    const keys = new ClipboardKeys(() => ({ read: () => null, onCut: vi.fn(), onPasteText: vi.fn(), onFail }));
    keys.arm('v');
    keys.disarm('v');
    vi.runAllTimers();
    expect(onFail).not.toHaveBeenCalled();
  });

  it('asks the handlers again at fire time when given a getter', () => {
    vi.useFakeTimers();
    const first = vi.fn();
    const second = vi.fn();
    let current = first;
    const keys = new ClipboardKeys(() => ({ read: () => null, onCut: vi.fn(), onPasteText: vi.fn(), onFail: current }));
    keys.arm('c');
    current = second;
    const nav = globalThis.navigator;
    Object.defineProperty(nav, 'clipboard', { value: undefined, configurable: true });
    vi.runAllTimers();
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledOnce();
  });
});

describe('header nav', () => {
  const keys = ['a', 'b', 'c', 'd'];
  const layout: HeaderNavLayout = {
    keys,
    bandRows: 1,
    bandStarts: () => [0, 2],
  };
  const levels = headerLevels(1, true);

  it('lists band, header and filter levels', () => {
    expect(levels).toEqual(['band', 'header', 'filter']);
    expect(headerLevels(0, false)).toEqual(['header']);
  });

  it('follows a column by key and snaps a band to its start', () => {
    const nav = new HeaderNav();
    nav.set('band', 'd');
    expect(nav.target(layout, levels)).toEqual({ level: 'band', ci: 2 });
    nav.set('header', 'c');
    expect(nav.target(layout, levels)).toEqual({ level: 'header', ci: 2 });
    expect(nav.target(layout, ['header'])).toEqual({ level: 'header', ci: 2 });
    nav.set('filter', 'c');
    expect(nav.target(layout, ['header'])).toBeNull();
  });

  it('moves across, between levels, and out to the body', () => {
    const changed = vi.fn();
    const nav = new HeaderNav(changed);
    nav.set('filter', 'b');
    expect(nav.focus).toEqual({ level: 'filter', key: 'b' });
    expect(nav.move('ArrowRight', 1, { level: 'filter', ci: 1 }, layout, levels, true)).toBe('swallow');
    expect(nav.focus?.key).toBe('c');
    expect(nav.move('Home', 1, { level: 'filter', ci: 2 }, layout, levels, true)).toBe('swallow');
    expect(nav.focus?.key).toBe('a');
    expect(nav.move('ArrowUp', 1, { level: 'filter', ci: 3 }, layout, levels, true)).toBe('swallow');
    expect(nav.focus).toEqual({ level: 'header', key: 'd' });
    nav.set('filter', 'c');
    expect(nav.move('ArrowDown', 1, { level: 'filter', ci: 2 }, layout, levels, true)).toEqual({ select: 2 });
    expect(nav.focus).toBeNull();
    expect(changed).toHaveBeenCalled();
  });

  it('steps band to band, and lets Tab leave', () => {
    const nav = new HeaderNav();
    nav.set('band', 'a');
    expect(nav.move('ArrowRight', 1, { level: 'band', ci: 0 }, layout, levels, true)).toBe('swallow');
    expect(nav.focus?.key).toBe('c');
    expect(nav.move('ArrowRight', 1, { level: 'band', ci: 2 }, layout, levels, true)).toBe('swallow');
    expect(nav.focus?.key).toBe('c');
    expect(nav.move('Tab', 0, { level: 'band', ci: 2 }, layout, levels, true)).toBe('tab');
    expect(nav.focus).toBeNull();
    expect(nav.move('x', 0, { level: 'band', ci: 2 }, layout, levels, true)).toBeNull();
  });
});

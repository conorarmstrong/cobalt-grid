import { describe, expect, it } from 'vitest';
import { GridEngine } from '../grid-engine.js';

type Rec = Record<string, unknown>;
const cols = [{ key: 'name', title: 'name' }];

describe('auto row ids', () => {
  it('never collide after a repeated object in a nested tree', () => {
    const dup = { name: 'x' };
    const e = new GridEngine<Rec>({
      columns: cols,
      rows: [{ name: 'a', children: [dup, dup] }, { name: 'b' }],
      treeData: { enabled: true, childrenField: 'children' },
    });
    e.addRow({ name: 'c' });
    const all = e.getState().rawRows.map((r) => r.id);
    expect(new Set(all).size).toBe(all.length);
  });

  it('skip explicit ids already taken', () => {
    const e = new GridEngine<Rec>({
      columns: cols,
      rows: [{ id: 'row-1', name: 'p', children: [{ name: 'kid' }] }],
      treeData: { enabled: true, childrenField: 'children' },
    });
    const all = e.getState().rawRows.map((r) => r.id);
    expect(new Set(all).size).toBe(all.length);
  });

  it('addRow skips an explicit id that matches the next auto id', () => {
    const e = new GridEngine<Rec>({ columns: cols, rows: [{ id: 'row-1', name: 'a' }] });
    e.addRow({ name: 'b' });
    const all = e.getState().rawRows.map((r) => r.id);
    expect(new Set(all).size).toBe(2);
  });
});

describe('setTreeData atomicity', () => {
  it('restores state when a strict duplicate throws, so a retry works', () => {
    const e = new GridEngine<Rec>({
      columns: cols,
      rows: [{ id: 'p', name: 'p', children: [{ id: 'a', name: '1' }, { id: 'a', name: '2' }] }],
      strictRowKeys: true,
    });
    const cfg = { enabled: true, childrenField: 'children' };
    expect(() => e.setTreeData(cfg)).toThrow();
    expect(e.getState().treeData.enabled).toBe(false);
    expect(e.getState().rawRows.length).toBe(1);
    expect(() => e.setTreeData(cfg)).toThrow();
  });
});

describe('setRows selection', () => {
  it('drops selected ids that no longer exist', () => {
    const e = new GridEngine<Rec>({
      columns: cols,
      rows: [{ id: 'a', name: 'a' }, { id: 'b', name: 'b' }],
      maxSelectedRows: 1,
    });
    e.toggleRowSelection('a', true);
    let notified = 0;
    e.subscribe(() => notified++);
    e.setRows([{ id: 'c', name: 'c' }]);
    expect(e.getState().selectedRowIds.size).toBe(0);
    expect(notified).toBeGreaterThan(0);
    e.toggleRowSelection('c', true);
    expect(e.getState().selectedRowIds.has('c')).toBe(true);
  });

  it('keeps selected ids that survive', () => {
    const e = new GridEngine<Rec>({ columns: cols, rows: [{ id: 'a', name: 'a' }, { id: 'b', name: 'b' }] });
    e.toggleRowSelection('a', true);
    e.setRows([{ id: 'a', name: 'a2' }]);
    expect(e.getState().selectedRowIds.has('a')).toBe(true);
  });
});

describe('auto ids skip explicit keys later in the same batch', () => {
  it('flat rows', () => {
    const e = new GridEngine<Record<string, unknown>>({
      rows: [{ name: 'auto' }, { id: 'row-0', name: 'explicit' }],
      columns: [{ key: 'name', title: 'Name' }],
    });
    const ids = e.getState().rawRows.map((r) => r.id);
    expect(new Set(ids).size).toBe(2);
    expect(ids).toContain('row-0');
  });

  it('nested tree rows', () => {
    const e = new GridEngine<Record<string, unknown>>({
      rows: [{ name: 'p', children: [{ name: 'auto' }] }, { id: 'row-1', name: 'explicit' }],
      columns: [{ key: 'name', title: 'Name' }],
      treeData: { enabled: true, childrenField: 'children' },
    });
    const ids = e.getState().rawRows.map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('review fix: nested expansion skips explicit keys later in the walk', () => {
  it('setTreeData on keyless and explicit children gives unique ids', () => {
    const e = new GridEngine<Record<string, unknown>>({
      rows: [{ id: 'p', name: 'p', children: [{ name: 'auto' }, { id: 'row-1', name: 'explicit' }] }],
      columns: [{ key: 'name', title: 'Name' }],
    });
    e.setTreeData({ enabled: true, childrenField: 'children' });
    const ids = e.getState().rawRows.map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('core index still exports startExport', () => {
  it('is exported', async () => {
    const core = await import('../index.js');
    expect(typeof (core as Record<string, unknown>).startExport).toBe('function');
  });
});

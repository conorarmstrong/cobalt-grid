import { describe, expect, it } from 'vitest';
import { GridEngine, HistoryManager, type CellMutation, type ColumnDef } from '@cobalt-grid/core';
import { SyncClient, type ConflictChoice, type SyncClientOptions, type SyncEvent } from '../client.js';
import { ReferenceServer } from './reference-server.js';
import { Sim, SimTransport, seeded } from './sim.js';

const COLUMNS: ColumnDef[] = [
  { key: 'name', title: 'Name', editable: true },
  { key: 'qty', title: 'Qty', editable: true },
  { key: 'note', title: 'Note', editable: true },
  { key: 'code', title: 'Code' },
];

/**
 * One person with a grid. It does what the React grid and `useCobaltGrid` do around a
 * real GridEngine: open and close the editor, commit an edit through history, undo.
 */
class Person {
  readonly engine = new GridEngine({ columns: COLUMNS, rows: [], strictRowKeys: true });
  readonly history = new HistoryManager();
  readonly client: SyncClient;
  readonly events: SyncEvent[] = [];

  constructor(name: string, server: ReferenceServer, sim: Sim, options: Partial<SyncClientOptions> = {}) {
    this.client = new SyncClient({
      transport: new SimTransport(server, sim, seeded(7), { push: true }),
      table: server.table,
      engine: this.engine,
      clientId: name,
      timers: sim.timers,
      random: () => 0.5,
      pollIntervalMs: 1000,
      ...options,
    });
    this.client.subscribe((e) => this.events.push(e));
  }

  cell(key: string, col: string): unknown {
    return (this.engine.getRowById(key)?.data as Record<string, unknown> | undefined)?.[col];
  }

  open(key: string, col: string): void {
    this.engine.setEditingCell({ rowIndex: 0, colIndex: 0, rowId: key, colKey: col });
  }

  /** The editor closes, then the value is committed, as `commitEdit` does. */
  commit(key: string, col: string, value: unknown): void {
    const before = this.cell(key, col) ?? null;
    this.engine.setEditingCell(null);
    this.edit(key, col, before, value);
  }

  /** An edit that did not come from an open editor. */
  edit(key: string, col: string, before: unknown, value: unknown): void {
    this.engine.updateCell(key, col, value);
    const mutation: CellMutation = { rowId: key, colKey: col, before, after: value };
    const entry = this.history.push('Cell Edit', [mutation]);
    if (entry) entry.stamp = this.engine.trackExternalChanges([mutation]);
    this.client.applyLocalChanges([mutation], 'edit');
  }

  /** The same steps as `undo` in `useCobaltGrid`. */
  undo(): void {
    const entry = this.history.undo((m, e) => e.stamp !== undefined && this.engine.changedExternallySince(m.rowId, m.colKey, e.stamp));
    if (!entry) return;
    for (const m of entry.dropped ?? []) {
      this.engine.rejectChange({ rowId: m.rowId, colKey: m.colKey }, { code: 'undo_dropped', message: 'dropped' });
    }
    if (entry.mutations.length === 0) return;
    this.engine.updateCells(entry.mutations.map((m) => ({ rowId: m.rowId, colKey: m.colKey, value: m.before })));
    entry.stamp = this.engine.trackExternalChanges(entry.mutations);
    this.client.applyLocalChanges(entry.mutations, 'undo');
  }

  rejections(): string[] {
    return Object.values(this.engine.getState().pendingChanges.rejections).map((r) => r.code ?? '');
  }
}

async function setup(optionsA: Partial<SyncClientOptions> = {}, optionsB: Partial<SyncClientOptions> = {}) {
  const sim = new Sim();
  const server = new ReferenceServer({ rows: 3 });
  const a = new Person('a', server, sim, { generateKey: () => 'ka', ...optionsA });
  const b = new Person('b', server, sim, { generateKey: () => 'kb', ...optionsB });
  const started = [a.client.start(), b.client.start()];
  await sim.runFor(500);
  await Promise.all(started);
  return { sim, server, a, b };
}

const serverName = (s: ReferenceServer, key = 'r001') => s.rows.find((r) => r.key === key)!.values;

describe('an open editor', () => {
  it('keeps its text and remembers the pushed value and version', async () => {
    const { sim, a, b } = await setup();
    a.open('r001', 'name');
    b.edit('r001', 'name', 'Row 1', 'Theirs');
    await sim.runFor(500);
    expect(b.cell('r001', 'name')).toBe('Theirs');
    expect(a.cell('r001', 'name')).toBe('Row 1');
    expect(a.engine.getChangedElsewhere({ rowId: 'r001', colKey: 'name' })).toMatchObject({ value: 'Theirs', version: 2 });
    expect(a.engine.getState().pendingChanges.elsewhere['r001::name']).toBeDefined();
    // Other cells of the same row are not held back.
    b.edit('r001', 'qty', 1, 9);
    await sim.runFor(500);
    expect(a.cell('r001', 'qty')).toBe(9);
  });

  it('shows the pushed value when the edit is cancelled', async () => {
    const { sim, a, b } = await setup();
    a.open('r001', 'name');
    b.edit('r001', 'name', 'Row 1', 'Theirs');
    await sim.runFor(500);
    a.engine.setEditingCell(null);
    await Promise.resolve();
    expect(a.cell('r001', 'name')).toBe('Theirs');
    expect(a.engine.getState().pendingChanges.elsewhere).toEqual({});
  });

  it('last-write-wins by default: the commit is sent against the latest version', async () => {
    const { sim, server, a, b } = await setup();
    a.open('r001', 'name');
    b.edit('r001', 'name', 'Row 1', 'Theirs');
    await sim.runFor(500);
    a.commit('r001', 'name', 'Mine');
    await sim.runFor(1);
    await sim.runFor(500);
    expect(serverName(server).name).toBe('Mine');
    expect(a.cell('r001', 'name')).toBe('Mine');
    expect(b.cell('r001', 'name')).toBe('Mine');
    expect(a.events.some((e) => e.type === 'rejected')).toBe(false);
    expect(a.engine.getState().pendingChanges.elsewhere).toEqual({});
  });

  it('ask: the resolver gets mine, theirs and base and its answer is kept', async () => {
    const seen: ConflictChoice[] = [];
    const { sim, server, a, b } = await setup({
      conflictPolicy: 'ask',
      resolveConflict: (c) => {
        seen.push(c);
        return `${String(c.theirs)}+${String(c.mine)}`;
      },
    });
    a.open('r001', 'name');
    b.edit('r001', 'name', 'Row 1', 'Theirs');
    await sim.runFor(500);
    a.commit('r001', 'name', 'Mine');
    await sim.runFor(1);
    await sim.runFor(500);
    expect(seen).toEqual([{ key: 'r001', column: 'name', mine: 'Mine', theirs: 'Theirs', base: 'Row 1' }]);
    expect(serverName(server).name).toBe('Theirs+Mine');
    expect(a.cell('r001', 'name')).toBe('Theirs+Mine');
    expect(b.cell('r001', 'name')).toBe('Theirs+Mine');
  });

  it('ask: an answer of theirs sends nothing and shows their value', async () => {
    const { sim, server, a, b } = await setup({
      conflictPolicy: 'ask',
      resolveConflict: async (c) => c.theirs,
    });
    a.open('r001', 'name');
    b.edit('r001', 'name', 'Row 1', 'Theirs');
    await sim.runFor(500);
    a.commit('r001', 'name', 'Mine');
    await sim.runFor(1);
    await sim.runFor(500);
    expect(server.rows[0].version).toBe(2);
    expect(serverName(server).name).toBe('Theirs');
    expect(a.cell('r001', 'name')).toBe('Theirs');
    expect(a.client.pendingCount).toBe(0);
  });

  it('ask: a conflict the server finds is resolved the same way', async () => {
    const seen: ConflictChoice[] = [];
    const { sim, server, a } = await setup({
      conflictPolicy: 'ask',
      resolveConflict: (c) => {
        seen.push(c);
        return c.mine;
      },
    });
    // The edit goes out before the push for the other change reaches this client.
    server.external((api) => api.set('r001', 'name', 'Theirs'));
    a.edit('r001', 'name', 'Row 1', 'Mine');
    await sim.runFor(1);
    await sim.runFor(500);
    expect(seen).toEqual([{ key: 'r001', column: 'name', mine: 'Mine', theirs: 'Theirs', base: 'Row 1' }]);
    expect(serverName(server).name).toBe('Mine');
  });

  it('refuses a policy of ask without a resolver', () => {
    const sim = new Sim();
    const server = new ReferenceServer({ rows: 1 });
    expect(() => new Person('x', server, sim, { conflictPolicy: 'ask' })).toThrow(/resolveConflict/);
  });
});

describe('per-field version checks', () => {
  it('lets two people edit different columns of one row', async () => {
    const { sim, server, a, b } = await setup();
    a.edit('r001', 'name', 'Row 1', 'A name');
    b.edit('r001', 'qty', 1, 42);
    await sim.runFor(1);
    await sim.runFor(1);
    await sim.runFor(1000);
    expect(serverName(server)).toMatchObject({ name: 'A name', qty: 42 });
    for (const p of [a, b]) {
      expect(p.cell('r001', 'name')).toBe('A name');
      expect(p.cell('r001', 'qty')).toBe(42);
      expect(p.events.some((e) => e.type === 'rejected')).toBe(false);
    }
  });
});

describe('undo', () => {
  it('sends a new edit with a version check, and pushed changes never enter the stack', async () => {
    const { sim, server, a, b } = await setup();
    const sent: unknown[] = [];
    const original = (a.client as unknown as { transport: SimTransport }).transport.sendMutation.bind(
      (a.client as unknown as { transport: SimTransport }).transport
    );
    (a.client as unknown as { transport: SimTransport }).transport.sendMutation = (m) => {
      sent.push(m.operations[0]);
      return original(m);
    };
    a.edit('r001', 'qty', 1, 5);
    await sim.runFor(500);
    b.edit('r001', 'name', 'Row 1', 'Theirs');
    await sim.runFor(500);
    expect(a.history.getUndoCount()).toBe(1);
    a.undo();
    await sim.runFor(1);
    await sim.runFor(500);
    expect(sent[1]).toMatchObject({ op: 'set', column: 'qty', value: 1, before: 5, baseVersion: 3 });
    expect(serverName(server)).toMatchObject({ qty: 1, name: 'Theirs' });
    expect(b.cell('r001', 'qty')).toBe(1);
  });

  it('drops a step whose cell was changed by someone else, with a notice', async () => {
    const { sim, server, a, b } = await setup();
    a.edit('r001', 'name', 'Row 1', 'Mine');
    await sim.runFor(500);
    b.edit('r001', 'name', 'Mine', 'Theirs');
    await sim.runFor(500);
    const version = server.rows[0].version;
    a.undo();
    await sim.runFor(1);
    await sim.runFor(500);
    expect(server.rows[0].version).toBe(version);
    expect(serverName(server).name).toBe('Theirs');
    expect(a.cell('r001', 'name')).toBe('Theirs');
    expect(a.rejections()).toEqual(['undo_dropped']);
    expect(a.history.canUndo()).toBe(false);
    expect(a.history.canRedo()).toBe(false);
  });

  it('is not resent when the server finds the conflict', async () => {
    const { sim, server, a } = await setup();
    a.edit('r001', 'name', 'Row 1', 'Mine');
    await sim.runFor(500);
    // The other change has not reached this client yet when it undoes.
    server.external((api) => api.set('r001', 'name', 'Theirs'));
    a.undo();
    await sim.runFor(1);
    await sim.runFor(500);
    expect(serverName(server).name).toBe('Theirs');
    expect(a.cell('r001', 'name')).toBe('Theirs');
    expect(a.events.filter((e) => e.type === 'rejected')).toHaveLength(1);
    expect(a.client.pendingCount).toBe(0);
  });

  it('undoes the cells of a step that nobody changed and drops the rest', async () => {
    const { sim, server, a, b } = await setup();
    const steps: CellMutation[] = [
      { rowId: 'r001', colKey: 'name', before: 'Row 1', after: 'N' },
      { rowId: 'r001', colKey: 'note', before: null, after: 'M' },
    ];
    for (const m of steps) a.engine.updateCell(m.rowId, m.colKey, m.after);
    const entry = a.history.push('Paste', steps)!;
    entry.stamp = a.engine.trackExternalChanges(steps);
    a.client.applyLocalChanges(steps, 'paste');
    await sim.runFor(500);
    b.edit('r001', 'name', 'N', 'Theirs');
    await sim.runFor(500);
    a.undo();
    await sim.runFor(1);
    await sim.runFor(500);
    expect(serverName(server)).toMatchObject({ name: 'Theirs', note: null });
    expect(a.rejections()).toEqual(['undo_dropped']);
  });
});

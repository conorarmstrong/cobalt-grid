import { describe, expect, it } from 'vitest';
import { GridEngine, type ColumnDef } from '@cobalt-grid/core';
import { SyncClient } from '../client.js';
import { MockServer, MockTransport } from '../../../../examples/starters/react-live/src/mock-server.js';

const columns: ColumnDef[] = [
  { key: 'title', title: 'Title', editable: true },
  { key: 'owner', title: 'Owner', editable: true },
  { key: 'status', title: 'Status', editable: true },
];

const until = async (check: () => boolean, ms = 3000) => {
  const end = Date.now() + ms;
  while (!check() && Date.now() < end) await new Promise((r) => setTimeout(r, 20));
  return check();
};

describe('react-live starter mock server', () => {
  it('keeps two clients in step with edits and with changes from another user', async () => {
    const server = new MockServer();
    const make = () => {
      const engine = new GridEngine({ columns, rows: [], strictRowKeys: true });
      const client = new SyncClient({ table: 'tasks', engine, transport: new MockTransport(server) });
      return { engine, client };
    };
    const a = make();
    const b = make();
    await Promise.all([a.client.start(), b.client.start()]);
    const cell = (e: GridEngine, key: string, col: string) =>
      (e.getRowById(key)?.data as Record<string, unknown> | undefined)?.[col];
    expect(a.engine.getState().rawRows).toHaveLength(12);

    const before = cell(a.engine, 't1', 'title');
    a.engine.updateCell('t1', 'title', 'Renamed');
    a.client.applyLocalChanges([{ rowId: 't1', colKey: 'title', before, after: 'Renamed' }], 'edit');
    expect(await until(() => cell(b.engine, 't1', 'title') === 'Renamed')).toBe(true);

    // A second edit from the other grid must not hit a stale version.
    b.engine.updateCell('t1', 'title', 'Again');
    b.client.applyLocalChanges([{ rowId: 't1', colKey: 'title', before: 'Renamed', after: 'Again' }], 'edit');
    expect(await until(() => cell(a.engine, 't1', 'title') === 'Again')).toBe(true);

    server.simulateOtherUser();
    const same = () =>
      a.engine.getState().rawRows.every((r) => cell(b.engine, String(r.id), 'status') === (r.data as Record<string, unknown>).status);
    expect(await until(same)).toBe(true);
    a.client.stop();
    b.client.stop();
  });
});

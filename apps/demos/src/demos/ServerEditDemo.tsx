import React, { useMemo } from 'react';
import { CobaltGrid, type CobaltGridColumn } from '@cobalt-grid/react';
import type { ServerDataSource } from '@cobalt-grid/core';

interface Item {
  id: number;
  name: string;
  qty: number;
}

const COLUMNS: CobaltGridColumn<Item>[] = [
  { key: 'id', title: 'ID', width: 90 },
  { key: 'name', title: 'Name', width: 200, editable: true },
  { key: 'qty', title: 'Quantity', width: 140, dataType: 'number', editable: true },
];

const LATENCY = 150;
const later = <V,>(value: V): Promise<V> => new Promise((done) => setTimeout(() => done(value), LATENCY));

/**
 * A small server held in memory. It does not say how many rows it has. It refuses a negative
 * quantity, to show a rolled back edit.
 */
export const ServerEditDemo: React.FC = () => {
  const dataSource = useMemo<ServerDataSource<Item>>(() => {
    const rows: Item[] = Array.from({ length: 95 }, (_, i) => ({ id: i + 1, name: `Item ${i + 1}`, qty: i + 1 }));
    return {
      blockSize: 20,
      getRows: async ({ startRow, endRow }) =>
        later({ rows: rows.slice(startRow, endRow).map((r) => ({ ...r })), hasMore: endRow < rows.length }),
      updateRows: async (changes) => {
        await later(null);
        const rejected = [];
        for (const c of changes) {
          const at = rows.find((r) => r.id === c.id);
          if (!at) continue;
          if (typeof c.changes.qty === 'number' && c.changes.qty < 0) {
            rejected.push({ id: c.id, colKey: 'qty', message: 'Quantity cannot be negative' });
            continue;
          }
          Object.assign(at, c.changes);
        }
        return { rejected };
      },
      addRows: async (added) => {
        await later(null);
        for (const r of added) rows.push({ ...r, id: rows.length + 1, name: 'New item', qty: 0 });
        return {};
      },
      removeRows: async (ids) => {
        await later(null);
        for (const id of ids) rows.splice(rows.findIndex((r) => r.id === id), 1);
        return {};
      },
    };
  }, []);

  return (
    <div style={{ padding: 16 }}>
      <CobaltGrid<Item> theme="obsidian" columns={COLUMNS} serverSide={dataSource} height={420} />
    </div>
  );
};

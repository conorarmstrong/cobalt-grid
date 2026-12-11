import React, { useMemo, useState } from 'react';
import { CobaltGrid, type CobaltGridColumn } from '@cobalt-grid/react';

interface Row {
  id: number;
  name: string;
  q1Net: number;
  q1Tax: number;
  q2Net: number;
  seen: string;
  at: string;
  ref: bigint;
  meta: object;
}

const ROWS: Row[] = Array.from({ length: 200 }, (_, i) => ({
  id: i + 1,
  name: `Account ${i + 1}`,
  q1Net: 1000 + ((i * 37) % 900),
  q1Tax: 100 + ((i * 11) % 90),
  q2Net: 1200 + ((i * 53) % 700),
  seen: `2026-03-${String((i % 27) + 1).padStart(2, '0')}T${String((i * 7) % 24).padStart(2, '0')}:${String((i * 13) % 60).padStart(2, '0')}`,
  at: `${String((i * 5) % 24).padStart(2, '0')}:${String((i * 17) % 60).padStart(2, '0')}`,
  ref: 9007199254740990n + BigInt(i),
  meta: { tier: i % 3, tags: ['a', 'b'].slice(0, (i % 2) + 1) },
}));

/**
 * Nested column groups, column types, the new cell types, row actions and fit to width. The page the
 * browser tests use for these features.
 */
export function ColumnTypesDemo() {
  const [last, setLast] = useState('');
  // ?dir=rtl mirrors the grid and ?fit=width scales the columns to the grid, for the browser tests
  const query = useMemo(() => new URLSearchParams(window.location.search), []);
  const columns = useMemo<CobaltGridColumn<Row>[]>(
    () => [
      { key: 'id', title: 'ID', dataType: 'number', width: 70, pinned: 'left' },
      { key: 'name', title: 'Name', width: 150 },
      { key: 'q1Net', title: 'Net', type: 'money', groupHeader: ['Sales', 'Q1'] },
      { key: 'q1Tax', title: 'Tax', type: 'money', groupHeader: ['Sales', 'Q1'] },
      { key: 'q2Net', title: 'Net', type: 'money', groupHeader: ['Sales', 'Q2'] },
      { key: 'seen', title: 'Seen', dataType: 'datetime', width: 170, editable: true },
      { key: 'at', title: 'At', dataType: 'time', width: 100, editable: true },
      { key: 'ref', title: 'Reference', dataType: 'bigint', width: 220, editable: true },
      { key: 'meta', title: 'Meta', dataType: 'object', width: 200 },
      {
        key: 'ops',
        title: 'Actions',
        dataType: 'actions',
        width: 220,
        pinned: 'right',
        actions: (row) => [
          { key: 'edit', label: 'Edit', onSelect: (r) => setLast(`edit ${r.id}`) },
          { key: 'open', label: 'Open', href: `#/columns?row=${row.id}` },
          { key: 'del', label: 'Delete', inMenu: true, onSelect: (r) => setLast(`delete ${r.id}`) },
        ],
      },
    ],
    []
  );
  return (
    <div>
      <div data-testid="last-action">{last}</div>
      <CobaltGrid<Row>
        rows={ROWS}
        columns={columns}
        getRowId={(d) => d.id}
        height={520}
        defaultColumn={{ resizable: true }}
        columnTypes={{ money: { dataType: 'currency', currency: 'EUR', width: 110 } }}
        sortCycle={['desc', 'asc', null]}
        dir={query.get('dir') === 'rtl' ? 'rtl' : 'ltr'}
        fitColumns={query.get('fit') === 'width' ? 'width' : undefined}
      />
    </div>
  );
}

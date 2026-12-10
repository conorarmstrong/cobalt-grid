import React, { useMemo } from 'react';
import { CobaltGrid, type CobaltGridColumn } from '@cobalt-grid/react';

interface NoteRow {
  id: number;
  owner: string;
  note: string;
  summary: string;
}

const WORDS = ['ledger', 'review', 'pending', 'approval', 'invoice', 'supplier', 'contract', 'renewal', 'audit'];
const OWNERS = ['Ada', 'Grace', 'Alan', 'Edsger', 'Barbara'];

/** Deterministic text whose length depends on the row, so heights vary. */
function sentence(i: number, seed: number): string {
  const count = 3 + ((i * seed) % 23);
  const out: string[] = [];
  for (let k = 0; k < count; k++) out.push(WORDS[(i + k * seed) % WORDS.length]);
  return `${out.join(' ')}.`;
}

function makeRows(count: number): NoteRow[] {
  return Array.from({ length: count }, (_, i) => ({
    id: i + 1,
    owner: OWNERS[i % OWNERS.length],
    note: sentence(i, 7),
    summary: sentence(i, 3),
  }));
}

const COLUMNS: CobaltGridColumn<NoteRow>[] = [
  { key: 'id', title: 'ID', dataType: 'number', width: 80, pinned: 'left', valueFormatter: (v) => String(v) },
  { key: 'owner', title: 'Owner', width: 110 },
  { key: 'note', title: 'Note', width: 260, wrapText: true, autoHeight: true },
  { key: 'summary', title: 'Summary', width: 220, wrapText: true },
];

/** Wrapped text with automatic row height. `?rows=` sets the row count (default 3,000). */
export function WrapTextDemo() {
  const rows = useMemo(() => {
    const asked = Number(new URLSearchParams(window.location.search).get('rows'));
    return makeRows(Number.isFinite(asked) && asked > 0 ? Math.min(asked, 2_000_000) : 3000);
  }, []);
  return <CobaltGrid<NoteRow> rows={rows} columns={COLUMNS} getRowId={(d) => d.id} rowHeight={36} height={560} />;
}

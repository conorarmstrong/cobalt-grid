import React, { useRef, useState } from 'react';
import { CobaltGrid, type CobaltGridApi, type CobaltGridColumn } from '@cobalt-grid/react';

interface Row {
  id: number;
  name: string;
  team: string;
  budget: number;
}

const ROWS: Row[] = Array.from({ length: 20 }, (_, i) => ({
  id: i + 1,
  name: `Person ${i + 1}`,
  team: ['Platform', 'Design', 'Finance'][i % 3],
  budget: (i + 1) * 100,
}));

const COLUMNS: CobaltGridColumn<Row>[] = [
  { key: 'id', title: 'ID', dataType: 'number', width: 70 },
  { key: 'name', title: 'Name', width: 160, editable: true },
  {
    key: 'team',
    title: 'Team',
    width: 140,
    editable: true,
    dataType: 'select',
    options: ['Platform', 'Design', 'Finance'].map((t) => ({ label: t, value: t })),
  },
  { key: 'budget', title: 'Budget', dataType: 'number', width: 120, editable: true, validators: [(v) => (typeof v === 'number' && v < 0 ? 'No negatives' : true)] },
];

/** Held edits, a check that takes time, and the record form. Reached at `#/records`. */
export function RecordsDemo() {
  const api = useRef<CobaltGridApi<Row> | null>(null);
  const [saved, setSaved] = useState(0);
  return (
    <div style={{ padding: 16 }}>
      <p data-testid="saved">{saved}</p>
      <CobaltGrid<Row>
        rows={ROWS}
        columns={COLUMNS}
        getRowId={(r) => r.id}
        height={420}
        apiRef={api}
        holdEdits
        onSaveEdits={async ({ changes }) => {
          await new Promise((r) => setTimeout(r, 150));
          setSaved((n) => n + changes.length);
        }}
        checkEdits={async ({ changes }) => {
          await new Promise((r) => setTimeout(r, 250));
          return changes.some((c) => c.newValue === 'taken') ? 'That name is taken' : undefined;
        }}
        toolbarExtras={
          <>
            <button type="button" className="cg-btn" onClick={() => api.current?.editRecord(1)}>
              Edit first
            </button>
            <button type="button" className="cg-btn" onClick={() => api.current?.addRecord({ id: 100 })}>
              Add one
            </button>
          </>
        }
      />
    </div>
  );
}

// A page for the browser tests in e2e/sheet-tools.spec.ts. It is not part of the demos.
import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import '@cobalt-grid/react/styles.css';
import { CobaltGrid } from '@cobalt-grid/react';
import type { CellMerge, CellNote, ConditionalFormat } from '@cobalt-grid/core';

type Row = { id: number; a: number; b: number; c: string };
const rows: Row[] = Array.from({ length: 30 }, (_, i) => ({ id: i + 1, a: i + 1, b: (i + 1) * 10, c: '' }));
const params = new URLSearchParams(location.search);

function Page() {
  const dir = params.get('dir') === 'rtl' ? 'rtl' : 'ltr';
  const zoom = Number(params.get('zoom') ?? 1);
  const [notes, setNotes] = useState<CellNote[]>([]);
  const [merges, setMerges] = useState<CellMerge[]>([]);
  const [formats, setFormats] = useState<ConditionalFormat[]>([]);
  return (
    <div style={{ width: 700 }}>
      <CobaltGrid<Row>
        rows={rows}
        columns={[
          { key: 'a', title: 'A', dataType: 'number', width: 140, editable: true },
          { key: 'b', title: 'B', dataType: 'number', width: 140, editable: true },
          { key: 'c', title: 'C', width: 140, editable: true },
        ]}
        getRowId={(r) => r.id}
        dir={dir}
        zoom={zoom}
        height={420}
        rowHeight={30}
        namedRanges={{ Totals: 'B1:B5' }}
        cellNotes={notes}
        onCellNotesChange={(next) => setNotes(next)}
        enableCellNotes
        mergedCells={merges}
        onMergedCellsChange={(next) => setMerges(next)}
        enableMergeCells
        enableCellFormatting={params.has('format')}
        conditionalFormats={formats}
        onConditionalFormatsChange={({ formats: next }) => setFormats(next)}
        enableConditionalFormatting
      />
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<Page />);

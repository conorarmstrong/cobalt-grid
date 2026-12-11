import React, { useMemo } from 'react';
import { CobaltGrid, type CobaltGridColumn } from '@cobalt-grid/react';

interface Row {
  id: number;
  name: string;
  team: string;
  budget: number;
  start: string;
  notes: string;
  level: number;
  tags: string[];
}

const NAMES = ['Layla', 'Omar', 'Noor', 'Yusuf', 'Mariam', 'Khaled'];
const TEAMS = ['Platform', 'Design', 'Support', 'Finance', 'Sales'];

const ROWS: Row[] = Array.from({ length: 60 }, (_, i) => ({
  id: i + 1,
  name: NAMES[i % NAMES.length],
  team: TEAMS[i % TEAMS.length],
  budget: (i + 1) * 100,
  start: '2025-01-15',
  notes: 'First line',
  level: 20,
  tags: i % 2 ? ['Platform'] : [],
}));

const OPTIONS = TEAMS.map((t) => ({ label: t, value: t }));

const COLUMNS: CobaltGridColumn<Row>[] = [
  { key: 'id', title: 'ID', dataType: 'number', width: 70, valueFormatter: (v) => String(v) },
  { key: 'name', title: 'Name', width: 160, editable: true },
  { key: 'team', title: 'Team', width: 180, editable: true, searchable: true, options: OPTIONS },
  {
    key: 'remote',
    title: 'Remote team',
    width: 180,
    editable: true,
    loadOptions: async (query) => {
      await new Promise((r) => setTimeout(r, 120));
      return OPTIONS.filter((o) => o.label.toLowerCase().includes(query.toLowerCase()));
    },
    valueGetter: (r) => r.data.team,
  },
  {
    key: 'budget',
    title: 'Budget',
    dataType: 'number',
    width: 140,
    editable: true,
    validators: [(v) => (typeof v === 'number' && v < 0 ? 'The budget cannot be negative' : true)],
    valueParser: (text) => {
      const m = /^(\d+(?:\.\d+)?)\s*k$/i.exec(text.trim());
      return m ? Number(m[1]) * 1000 : undefined;
    },
  },
  { key: 'start', title: 'Start', dataType: 'date', width: 140, editable: true },
];

// Columns for the ready-made editors, shown with `extra=1`
const EXTRA: CobaltGridColumn<Row>[] = [
  { key: 'notes', title: 'Notes', width: 160, editable: true, editor: 'largeText' },
  { key: 'level', title: 'Level', dataType: 'number', width: 160, editable: true, editor: 'slider', min: 0, max: 100, step: 10 },
  { key: 'tags', title: 'Tags', dataType: 'object', width: 200, editable: true, editor: 'multiSelect', options: OPTIONS },
];

/**
 * Editing options on one grid. Query: `dir=rtl`, `zoom=1.5`, `mode=row`, `invalid=block|revert`,
 * `trigger=click|secondClick|keyboard`, `enter=right|stay`, `tab=down|stay`, `blur=cancel`, `extra=1`, `range=1` (Ctrl+Enter fills the selection).
 */
export function EditingDemo() {
  const params = useMemo(() => new URLSearchParams(window.location.search), []);
  const invalid = params.get('invalid');
  return (
    <CobaltGrid<Row>
      rows={ROWS}
      columns={params.get('extra') ? [...COLUMNS, ...EXTRA] : COLUMNS}
      fillSelectionOnCtrlEnter={params.get('range') === '1'}
      editTrigger={(params.get('trigger') as 'click' | 'secondClick' | 'keyboard' | null) ?? undefined}
      editEnterMoves={(params.get('enter') as 'right' | 'stay' | null) ?? undefined}
      editTabMoves={(params.get('tab') as 'down' | 'stay' | null) ?? undefined}
      editBlur={params.get('blur') === 'cancel' ? 'cancel' : undefined}
      getRowId={(d) => d.id}
      dir={params.get('dir') === 'rtl' ? 'rtl' : 'ltr'}
      zoom={params.get('zoom') ? Number(params.get('zoom')) : undefined}
      editMode={params.get('mode') === 'row' ? 'row' : 'cell'}
      invalidEdits={invalid === 'block' || invalid === 'revert' ? invalid : undefined}
      height={420}
    />
  );
}

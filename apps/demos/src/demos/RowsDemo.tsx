import React, { useMemo } from 'react';
import { CobaltGrid, type CobaltGridColumn } from '@cobalt-grid/react';

interface Item {
  id: number;
  name: string;
  team: string;
  qty: number;
  locked: boolean;
}

const TEAMS = ['Red', 'Green', 'Blue'];

const COLUMNS: CobaltGridColumn<Item>[] = [
  { key: 'name', title: 'Name', width: 160 },
  { key: 'team', title: 'Team', width: 110 },
  { key: 'qty', title: 'Quantity', dataType: 'number', width: 110 },
];

/**
 * Row features in one page. Choose with `?v=`: `click` (select by click), `numbers` (row numbers),
 * `drag` (row drag, resize, pinning, density), `heights` (getRowHeight and spacing), `groupselect` (groups that select their rows), `fill` (editable cells for the fill handle), `auto` (height="auto"), `autohuge` (auto with 200,000 rows).
 * Add `&dir=rtl` for right to left, `&zoom=2` for a zoomed sheet, `&rows=` for a row count.
 */
export function RowsDemo() {
  const q = new URLSearchParams(window.location.search);
  const variant = q.get('v') ?? 'click';
  const dir = q.get('dir') === 'rtl' ? 'rtl' : 'ltr';
  const zoom = Number(q.get('zoom')) || 1;
  const count = Number(q.get('rows')) || (variant === 'autohuge' ? 200_000 : 40);
  const rows = useMemo<Item[]>(
    () =>
      Array.from({ length: count }, (_, i) => ({
        id: i + 1,
        name: `Item ${i + 1}`,
        team: TEAMS[i % 3],
        qty: (i * 37) % 500,
        locked: i % 7 === 3,
      })),
    [count]
  );
  const common = { rows, columns: COLUMNS, getRowId: (d: Item) => d.id, dir, zoom } as const;

  if (variant === 'numbers') {
    return (
      <CobaltGrid<Item>
        {...common}
        height={460}
        rowNumbers
        pinnedTopRows={[{ id: 'top', data: { id: 0, name: 'Pinned', team: '', qty: 0, locked: false } }]}
        pagination={q.get('page') ? { enabled: true, pageSize: 10 } : undefined}
        showFloatingFilters
        enableRowSelection
        enableFillHandle={false}
      />
    );
  }
  if (variant === 'groupselect') {
    return (
      <CobaltGrid<Item>
        {...common}
        height={460}
        enableRowSelection
        groupSelectsChildren
        grouping={{ columns: ['team'], expandedGroups: {}, defaultExpanded: q.get('open') !== '0' }}
      />
    );
  }
  if (variant === 'fill') {
    const editable = COLUMNS.map((c) => ({ ...c, editable: true }));
    // Fill up, right and left have no key until the app gives them one
    return <CobaltGrid<Item> {...common} columns={editable} height={460} keyboardShortcuts={{ fillUp: 'Mod+Shift+D', fillRight: 'Mod+R', fillLeft: 'Mod+Shift+R' }} />;
  }
  if (variant === 'drag') {
    return (
      <div style={{ display: 'flex', gap: 12 }}>
        <div style={{ flex: 1 }} id="grid-a">
          <CobaltGrid<Item>
            {...common}
            rows={rows.slice(0, 12)}
            height={420}
            rowHeight={30}
            enableRowDrag
            enableRowSelection
            rowDragMultiple
            rowDragGroup="demo"
            rowDragEntireRow={q.get('whole') === '1'}
            enableRowResize
            enableRowPinning
            showDensityToggle
            isRowLocked={(r) => (r.data as Item).locked}
          />
        </div>
        <div style={{ flex: 1 }} id="grid-b">
          <CobaltGrid<Item>
            {...common}
            rows={rows.slice(20, 23).map((r) => ({ ...r, id: r.id + 1000 }))}
            getRowId={(d: Item) => d.id}
            height={420}
            rowHeight={30}
            enableRowDrag
            rowDragGroup="demo"
          />
        </div>
      </div>
    );
  }
  if (variant === 'heights') {
    return (
      <CobaltGrid<Item>
        {...common}
        height={460}
        rowHeight={30}
        rowSpacing={Number(q.get('gap') ?? 6)}
        getRowHeight={(r) => ((r.data as Item).team === 'Blue' ? 54 : undefined)}
        getRowClass={(r) => ((r.data as Item)?.locked ? 'demo-locked' : undefined)}
        getRowStyle={(r) => ((r.data as Item)?.team === 'Red' ? { fontStyle: 'italic' } : undefined)}
      />
    );
  }
  if (variant === 'auto' || variant === 'autohuge') {
    return (
      <div style={{ padding: 12 }}>
        <CobaltGrid<Item> {...common} height="auto" minHeight={q.get('min') ? Number(q.get('min')) : undefined} maxHeight={q.get('max') ? Number(q.get('max')) : undefined} />
        <p id="after-grid">After the grid</p>
      </div>
    );
  }
  return (
    <CobaltGrid<Item>
      {...common}
      height={460}
      selectRowOnClick
      selectionMode={q.get('mode') === 'single' ? 'single' : 'multiple'}
      isRowSelectable={(r) => !(r.data as Item).locked}
      getRowClass={(r) => ((r.data as Item)?.locked ? 'demo-locked' : undefined)}
    />
  );
}

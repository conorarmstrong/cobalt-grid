import { useMemo } from 'react';
import { BrowserRouter, useSearchParams } from 'react-router-dom';
import { CobaltGrid, type CobaltGridColumn } from '@cobalt-grid/react';
import type { ColumnFilter, PaginationState, SortModelItem } from '@cobalt-grid/core';
import '@cobalt-grid/react/styles.css';

interface Account {
  id: number;
  company: string;
  region: string;
  arr: number;
}

const regions = ['North', 'South', 'East', 'West'];
const rows: Account[] = Array.from({ length: 120 }, (_, i) => ({
  id: i + 1,
  company: `Company ${i + 1}`,
  region: regions[i % regions.length],
  arr: ((i * 7919) % 90000) + 5000,
}));

const columns: CobaltGridColumn<Account>[] = [
  { key: 'company', title: 'Company', flex: 1 },
  { key: 'region', title: 'Region' },
  { key: 'arr', title: 'ARR', dataType: 'number' },
];

const PAGE_SIZE = 15;

// The address holds the grid's view: ?sort=arr:desc,company:asc&q=text&region=East&page=3
function readView(params: URLSearchParams) {
  const sortModel: SortModelItem[] = (params.get('sort') ?? '')
    .split(',')
    .filter(Boolean)
    .map((part) => {
      const [colKey, direction] = part.split(':');
      return { colKey, direction: direction === 'desc' ? ('desc' as const) : ('asc' as const) };
    });
  const filters: ColumnFilter[] = [];
  const region = params.get('region');
  if (region) filters.push({ colKey: 'region', operator: 'equals', value: region });
  const pageIndex = Math.max(0, Number(params.get('page') ?? 1) - 1) || 0;
  return { sortModel, filters, quickSearch: params.get('q') ?? '', pageIndex };
}

function Grid() {
  const [params, setParams] = useSearchParams();
  const search = params.toString();
  // Parsed again only when the address changes, so the grid is not told a new value on every render
  const view = useMemo(() => readView(new URLSearchParams(search)), [search]);

  // `replace` keeps the Back button for real navigation. Each edit of the view would otherwise add an entry.
  const update = (change: (next: URLSearchParams) => void) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        change(next);
        return next;
      },
      { replace: true },
    );
  const setOrDelete = (next: URLSearchParams, key: string, value: string | null) => (value ? next.set(key, value) : next.delete(key));

  return (
    <CobaltGrid<Account>
      rows={rows}
      columns={columns}
      theme="alpine"
      height={420}
      showFloatingFilters
      sortModel={view.sortModel}
      onSortModelChange={(model) =>
        update((next) => {
          setOrDelete(next, 'sort', model.map((m) => `${m.colKey}:${m.direction}`).join(','));
          next.delete('page');
        })
      }
      filters={view.filters}
      onFiltersChange={(filters) =>
        update((next) => {
          const value = filters.find((f) => f.colKey === 'region')?.value;
          setOrDelete(next, 'region', typeof value === 'string' ? value : null);
          next.delete('page');
        })
      }
      quickSearch={view.quickSearch}
      onQuickSearchChange={(q) =>
        update((next) => {
          setOrDelete(next, 'q', q);
          next.delete('page');
        })
      }
      pagination={{ enabled: true, pageIndex: view.pageIndex, pageSize: PAGE_SIZE }}
      onPaginationChange={(p: PaginationState) => update((next) => setOrDelete(next, 'page', p.pageIndex > 0 ? String(p.pageIndex + 1) : null))}
    />
  );
}

export function App() {
  return (
    <BrowserRouter>
      <p>The address follows the grid. Sort, search, filter the region or turn the page, then reload or use Back.</p>
      <Grid />
    </BrowserRouter>
  );
}

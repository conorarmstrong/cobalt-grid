import React, { Suspense, lazy, useEffect, useState } from 'react';
import { OverviewDemo } from './demos/OverviewDemo';

interface DemoEntry {
  id: string;
  label: string;
  blurb: string;
  /** Reached by its address only. For the browser tests. */
  hidden?: boolean;
  component: React.LazyExoticComponent<React.ComponentType>;
}

interface DemoSection {
  title: string;
  demos: DemoEntry[];
}

const load = <K extends string>(
  importer: () => Promise<Record<K, React.ComponentType>>,
  name: K
) => lazy(() => importer().then((m) => ({ default: m[name] })));

const SECTIONS: DemoSection[] = [
  {
    title: 'Performance',
    demos: [
      {
        id: 'trading',
        label: 'Live trading desk',
        blurb: 'Thousands of streaming updates per second',
        component: load(() => import('./demos/TradingDemo'), 'TradingDemo'),
      },
      {
        id: 'million',
        label: 'One million rows',
        blurb: 'Sort, filter and group in the browser',
        component: load(() => import('./demos/MillionRowsDemo'), 'MillionRowsDemo'),
      },
      {
        id: 'server',
        label: 'Server-side rows',
        blurb: 'Ten million rows, fetched as you scroll',
        component: load(() => import('./demos/ServerSideDemo'), 'ServerSideDemo'),
      },
      {
        id: 'server-edit',
        label: 'Server-side editing',
        blurb: 'Edit, add and remove rows on a server',
        component: load(() => import('./demos/ServerEditDemo'), 'ServerEditDemo'),
      },
      {
        id: 'totals',
        label: 'Group and grand totals',
        blurb: 'Totals rows for open groups and the whole grid',
        component: load(() => import('./demos/TotalsDemo'), 'TotalsDemo'),
      },
      {
        id: 'wrap',
        label: 'Wrapped text',
        blurb: 'Rows sized to fit their content',
        component: load(() => import('./demos/WrapTextDemo'), 'WrapTextDemo'),
      },
      {
        id: 'rows',
        hidden: true,
        label: 'Row features',
        blurb: 'Row numbers, click to select, row heights and auto height',
        component: load(() => import('./demos/RowsDemo'), 'RowsDemo'),
      },
      {
        id: 'rtl',
        label: 'Right to left',
        blurb: 'Mirrored layout with pinned columns',
        component: load(() => import('./demos/RtlDemo'), 'RtlDemo'),
      },
      {
        id: 'columns',
        label: 'Column groups and types',
        blurb: 'Nested headers, date and time, row actions',
        component: load(() => import('./demos/ColumnTypesDemo'), 'ColumnTypesDemo'),
      },
    ],
  },
  {
    title: 'Spreadsheet',
    demos: [
      {
        id: 'spreadsheet',
        label: 'Formulas',
        blurb: 'A live financial model, 206 functions',
        component: load(() => import('./demos/SpreadsheetDemo'), 'SpreadsheetDemo'),
      },
      {
        id: 'import-export',
        label: 'Excel in, Excel out',
        blurb: 'Read and write .xlsx with no dependencies',
        component: load(() => import('./demos/ImportExportDemo'), 'ImportExportDemo'),
      },
      {
        id: 'workbook',
        label: 'Workbook tabs',
        blurb: 'Several sheets, rename, reorder, xlsx',
        component: load(() => import('./demos/WorkbookDemo'), 'WorkbookDemo'),
      },
      {
        id: 'editing',
        label: 'Editing',
        blurb: 'Drop-downs you can search, row editing, checks',
        component: load(() => import('./demos/EditingDemo'), 'EditingDemo'),
      },
      {
        id: 'records',
        hidden: true,
        label: 'Records and held edits',
        blurb: 'A form for one record, edits held until saved, checks that wait',
        component: load(() => import('./demos/RecordsDemo'), 'RecordsDemo'),
      },
    ],
  },
  {
    title: 'Analysis',
    demos: [
      {
        id: 'pivot',
        label: 'Pivot, group and chart',
        blurb: 'Multi-level groups, pivots, charts',
        component: load(() => import('./demos/PivotChartsDemo'), 'PivotChartsDemo'),
      },
      {
        id: 'pivot-panel',
        label: 'Pivot panel',
        blurb: 'Drag fields, subtotals, closable groups',
        component: load(() => import('./demos/PivotPanelDemo'), 'PivotPanelDemo'),
      },
      {
        id: 'tree',
        label: 'Tree and master-detail',
        blurb: 'Hierarchies and nested grids',
        component: load(() => import('./demos/TreeMasterDetailDemo'), 'TreeMasterDetailDemo'),
      },
      {
        id: 'mail',
        label: 'Mail',
        blurb: 'Folder tree, grouped list, reading pane',
        component: load(() => import('./demos/MailDemo'), 'MailDemo'),
      },
      {
        id: 'multiview',
        label: 'Kanban, Gantt, calendar',
        blurb: 'One dataset, four synced views',
        component: load(() => import('./demos/MultiViewStudioDemo'), 'MultiViewStudioDemo'),
      },
    ],
  },
  {
    title: 'Platform',
    demos: [
      {
        id: 'themes',
        label: 'Themes and Web Component',
        blurb: 'Seven themes, any framework',
        component: load(() => import('./demos/ThemesWebComponentDemo'), 'ThemesWebComponentDemo'),
      },
      {
        id: 'theme-builder',
        label: 'Theme builder',
        blurb: 'Edit variables, check contrast, export',
        component: load(() => import('./demos/ThemeBuilderDemo'), 'ThemeBuilderDemo'),
      },
      {
        id: 'ai',
        label: 'AI audit and migration',
        blurb: 'Governed edits, AG Grid and MUI adapters',
        component: load(() => import('./demos/AIGovernanceMigrationDemo'), 'AIGovernanceMigrationDemo'),
      },
      {
        id: 'touch',
        hidden: true,
        label: 'Touch and pen',
        blurb: 'Resize, move, select and fill by finger',
        component: load(() => import('./demos/TouchDemo'), 'TouchDemo'),
      },
    ],
  },
];

const ALL_DEMOS = SECTIONS.flatMap((s) => s.demos);

function readRoute(): string {
  if (typeof window === 'undefined') return '';
  return window.location.hash.replace(/^#\/?/, '');
}

const Logo: React.FC = () => (
  <svg className="brand-mark" viewBox="0 0 32 32" aria-hidden="true">
    <rect width="32" height="32" rx="7" fill="var(--brand)" />
    <path d="M8 8h16v16H8zM8 13.5h16M8 18.5h16M13.5 8v16" fill="none" stroke="#fff" strokeWidth="2" />
    <rect x="14.5" y="14.5" width="9" height="3.5" fill="#fff" />
  </svg>
);

export const App: React.FC = () => {
  const [route, setRoute] = useState(readRoute);

  useEffect(() => {
    const onHash = () => setRoute(readRoute());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const active = ALL_DEMOS.find((d) => d.id === route);
  const ActiveDemo = active?.component;

  useEffect(() => {
    document.title = active ? `${active.label} | Cobalt Grid` : 'Cobalt Grid: live demos';
  }, [active]);

  return (
    <div className="shell">
      <aside className="sidebar">
        <a className="brand" href="#/">
          <Logo />
          <span>
            <strong>Cobalt Grid</strong>
            <small>MIT licensed</small>
          </span>
        </a>
        <nav aria-label="Demos">
          <a className={`nav-link${!active ? ' active' : ''}`} href="#/">
            <span className="nav-label">Overview</span>
          </a>
          {SECTIONS.map((section) => (
            <div key={section.title} className="nav-section">
              <h3>{section.title}</h3>
              {section.demos.filter((demo) => !demo.hidden).map((demo) => (
                <a
                  key={demo.id}
                  className={`nav-link${route === demo.id ? ' active' : ''}`}
                  href={`#/${demo.id}`}
                  aria-current={route === demo.id ? 'page' : undefined}
                >
                  <span className="nav-label">{demo.label}</span>
                  <span className="nav-blurb">{demo.blurb}</span>
                </a>
              ))}
            </div>
          ))}
        </nav>
      </aside>

      <main className="content">
        {ActiveDemo ? (
          <Suspense fallback={<div className="demo-card demo-loading">Loading demo</div>}>
            <ActiveDemo key={route} />
          </Suspense>
        ) : (
          <OverviewDemo demos={ALL_DEMOS.filter((d) => !d.hidden).map(({ id, label, blurb }) => ({ id, label, blurb }))} />
        )}
      </main>
    </div>
  );
};

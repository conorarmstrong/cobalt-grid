import React, { useCallback, useMemo, useState, useSyncExternalStore } from 'react';
import { CobaltGrid, type CobaltGridApi } from '@cobalt-grid/react';
import type { ColumnDef, GridEngine, GridState, SelectOption } from '@cobalt-grid/core';
import { daysUntil } from './daysUntil';
import {
  buildAccounts,
  buildOrgTree,
  ordersForAccount,
  type AccountOrder,
  type AccountRecord,
  type OrgNode,
} from './sample-data';

type Tab = 'tree' | 'detail';

const MUTED = '#94a3b8';
const LEVEL_LABELS = ['Company', 'Division', 'Department', 'Team', 'Person'];

const money = (n: number): string => `$${Math.round(n).toLocaleString('en-US')}`;

function useEngineSelect<T, R>(engine: GridEngine<T> | null, select: (s: GridState<T>) => R, fallback: R): R {
  const subscribe = useCallback(
    (onChange: () => void) => (engine ? engine.subscribe(() => onChange()) : () => undefined),
    [engine]
  );
  const getSnapshot = (): R => (engine ? select(engine.getState()) : fallback);
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

// ==================== TREE TAB ====================

const LEVEL_BUTTONS: Array<{ level: number; label: string }> = [
  { level: 1, label: 'Divisions' },
  { level: 2, label: 'Departments' },
  { level: 3, label: 'Teams' },
  { level: 4, label: 'Everyone' },
];

const OrgTreeTab: React.FC = () => {
  const nodes = useMemo(() => buildOrgTree(), []);
  const parentIds = useMemo(() => {
    const withChildren = new Set<string>();
    for (const n of nodes) if (n.parentId !== null) withChildren.add(n.parentId);
    return nodes.filter((n) => withChildren.has(n.id));
  }, [nodes]);

  /** Expand every group above the given level and collapse the rest */
  const expandedFor = useCallback(
    (level: number): Record<string, boolean> => {
      const out: Record<string, boolean> = {};
      for (const n of parentIds) out[n.id] = n.level < level;
      return out;
    },
    [parentIds]
  );

  const [engine, setEngine] = useState<GridEngine<OrgNode> | null>(null);
  const [level, setLevel] = useState(3);
  // snippet:start
  const initialTree = useMemo(
    () => ({ enabled: true, idField: 'id' as const, parentIdField: 'parentId' as const, defaultExpanded: false, expandedIds: expandedFor(3) }),
    [expandedFor]
  );
  // snippet:end
  const onReady = useCallback((api: CobaltGridApi<OrgNode>) => setEngine(api.engine), []);
  const visibleCount = useEngineSelect(engine, (s) => s.visibleRows.length, 0);

  const showLevel = (next: number): void => {
    setLevel(next);
    engine?.setTreeData({ defaultExpanded: false, expandedIds: expandedFor(next) });
  };

  const columns = useMemo<Array<ColumnDef<OrgNode>>>(() => {
    const strong = (_v: unknown, row: { data: OrgNode }) => (row.data.level < 4 ? { fontWeight: 600 } : undefined);
    return [
      { key: 'name', title: 'Organisation', width: 320, cellStyle: strong },
      { key: 'role', title: 'Role', width: 190, cellStyle: (_v, row) => (row.data.level < 4 ? { color: 'var(--cg-text-muted)' } : undefined) },
      { key: 'location', title: 'Main office', width: 130 },
      { key: 'headcount', title: 'Headcount', dataType: 'number', width: 120, cellStyle: strong },
      { key: 'budget', title: 'Annual cost', dataType: 'currency', decimals: 0, width: 160, cellStyle: strong },
      { key: 'joined', title: 'Joined', dataType: 'date', width: 120 },
    ];
  }, []);

  const company = nodes[0];

  return (
    <>
      <div className="controls-bar" style={{ marginBottom: 12 }}>
        <span style={{ fontSize: 12, color: MUTED }}>Show down to</span>
        {LEVEL_BUTTONS.map((b) => (
          <button
            key={b.level}
            type="button"
            className={`ctrl-btn ${level === b.level ? 'active' : ''}`}
            onClick={() => showLevel(b.level)}
          >
            {b.label}
          </button>
        ))}
      </div>
      <div className="pill-row" style={{ marginBottom: 12 }}>
        <span className="pill">{nodes.length.toLocaleString()} nodes</span>
        <span className="pill">{LEVEL_LABELS.length} levels</span>
        <span className="pill">{company.headcount.toLocaleString()} people</span>
        <span className="pill">{visibleCount.toLocaleString()} rows showing</span>
        <span className="pill">Annual cost {money(company.budget)}</span>
      </div>
      <CobaltGrid<OrgNode>
        theme="obsidian"
        rows={nodes}
        columns={columns}
        treeData={initialTree}
        showToolbar={false}
        enableCharts={false}
        enableColumnMenu={false}
        onGridReady={onReady}
        height={560}
      />
      <ul style={{ margin: '14px 0 0', paddingLeft: 18, color: MUTED, fontSize: 12.5, lineHeight: 1.7 }}>
        <li>Rows link to their parent by id, so the tree builds from a flat list. Headcount and cost are rolled up on every group.</li>
        <li>Click a column header to sort. Siblings sort inside their own branch and the hierarchy stays intact.</li>
        <li>Use the chevrons to open one branch, or the level buttons to open every branch to a depth.</li>
      </ul>
    </>
  );
};

// ==================== MASTER-DETAIL TAB ====================

const DETAIL_HEIGHT = 300;
const DETAIL_PADDING = 24;

const TIER_OPTIONS: SelectOption[] = [
  { label: 'Enterprise', value: 'Enterprise', color: '#a855f7' },
  { label: 'Business', value: 'Business', color: '#38bdf8' },
  { label: 'Starter', value: 'Starter', color: '#94a3b8' },
];

const STATUS_OPTIONS: SelectOption[] = [
  { label: 'Active', value: 'Active', color: '#22c55e' },
  { label: 'At risk', value: 'At risk', color: '#f59e0b' },
  { label: 'Onboarding', value: 'Onboarding', color: '#38bdf8' },
];

const ORDER_STATUS_OPTIONS: SelectOption[] = [
  { label: 'Paid', value: 'Paid', color: '#22c55e' },
  { label: 'Open', value: 'Open', color: '#38bdf8' },
  { label: 'Overdue', value: 'Overdue', color: '#ef4444' },
];

const ORDER_COLUMNS: Array<ColumnDef<AccountOrder>> = [
  { key: 'id', title: 'Order', width: 120 },
  { key: 'orderDate', title: 'Date', dataType: 'date', width: 110 },
  { key: 'product', title: 'Product', width: 180 },
  { key: 'qty', title: 'Qty', dataType: 'number', width: 70 },
  { key: 'unitPrice', title: 'Unit price', dataType: 'currency', decimals: 0, width: 110 },
  { key: 'amount', title: 'Amount', dataType: 'currency', decimals: 0, width: 120 },
  { key: 'status', title: 'Status', dataType: 'badge', options: ORDER_STATUS_OPTIONS, width: 100 },
];

/** Keeps pointer, key and clipboard events inside the nested grid so the outer grid ignores them */
const isolate = {
  onMouseDown: (e: React.SyntheticEvent) => e.stopPropagation(),
  onClick: (e: React.SyntheticEvent) => e.stopPropagation(),
  onDoubleClick: (e: React.SyntheticEvent) => e.stopPropagation(),
  onContextMenu: (e: React.SyntheticEvent) => e.stopPropagation(),
  onKeyDown: (e: React.SyntheticEvent) => e.stopPropagation(),
  onCopy: (e: React.SyntheticEvent) => e.stopPropagation(),
  onCut: (e: React.SyntheticEvent) => e.stopPropagation(),
  onPaste: (e: React.SyntheticEvent) => e.stopPropagation(),
};

const AccountDetail: React.FC<{ account: AccountRecord }> = ({ account }) => {
  const orders = ordersForAccount(account);
  const paid = orders.filter((o) => o.status === 'Paid').reduce((s, o) => s + o.amount, 0);
  const open = orders.filter((o) => o.status === 'Open').reduce((s, o) => s + o.amount, 0);
  const overdue = orders.filter((o) => o.status === 'Overdue').reduce((s, o) => s + o.amount, 0);
  const daysToRenewal = daysUntil(account.renewal);
  const facts: Array<[string, string]> = [
    ['Account', account.id],
    ['Owner', account.owner],
    ['Seats', account.seats.toLocaleString()],
    ['ARR per seat', money(account.arr / account.seats)],
    ['Renewal', daysToRenewal >= 0 ? `${account.renewal}, in ${daysToRenewal} days` : `${account.renewal}, ${-daysToRenewal} days ago`],
    ['Paid to date', money(paid)],
    ['Open invoices', money(open)],
    ['Overdue', money(overdue)],
  ];
  return (
    <div style={{ display: 'grid', gridTemplateColumns: '250px minmax(0, 1fr)', gap: 18, height: DETAIL_HEIGHT - DETAIL_PADDING - 2 }}>
      <div style={{ overflow: 'auto', fontSize: 12.5 }}>
        <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 2 }}>{account.name}</div>
        <div style={{ color: 'var(--cg-text-muted)', marginBottom: 10 }}>
          {account.industry}, {account.country}
        </div>
        <dl style={{ margin: 0, display: 'grid', gridTemplateColumns: 'auto 1fr', columnGap: 12, rowGap: 5 }}>
          {facts.map(([k, v]) => (
            <React.Fragment key={k}>
              <dt style={{ color: 'var(--cg-text-muted)' }}>{k}</dt>
              <dd style={{ margin: 0, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{v}</dd>
            </React.Fragment>
          ))}
        </dl>
      </div>
      <div {...isolate} style={{ minWidth: 0 }}>
        <CobaltGrid<AccountOrder>
          theme="obsidian"
          rows={orders}
          columns={ORDER_COLUMNS}
          showToolbar={false}
          showStatusBar={false}
          enableColumnMenu={false}
          enableContextMenu={false}
          enableFillHandle={false}
          enableCharts={false}
          rowHeight={30}
          height={DETAIL_HEIGHT - DETAIL_PADDING - 2}
        />
      </div>
    </div>
  );
};

const AccountsTab: React.FC = () => {
  const accounts = useMemo(() => buildAccounts(200), []);
  const [engine, setEngine] = useState<GridEngine<AccountRecord> | null>(null);
  const topAccountId = useMemo(() => accounts.reduce((a, b) => (b.arr > a.arr ? b : a)).id, [accounts]);

  const onReady = useCallback(
    (api: CobaltGridApi<AccountRecord>) => {
      setEngine(api.engine);
      if (!api.engine.getState().expandedMasterRows.has(topAccountId)) api.engine.toggleMasterRowExpanded(topAccountId);
    },
    [topAccountId]
  );
  const openCount = useEngineSelect(engine, (s) => s.expandedMasterRows.size, 1);

  const collapseAll = (): void => {
    if (!engine) return;
    engine.batch(() => {
      for (const id of Array.from(engine.getState().expandedMasterRows)) engine.toggleMasterRowExpanded(id);
    });
  };

  const columns = useMemo<Array<ColumnDef<AccountRecord>>>(
    () => [
      { key: 'name', title: 'Account', width: 250, cellStyle: () => ({ fontWeight: 600 }) },
      { key: 'industry', title: 'Industry', width: 160 },
      { key: 'tier', title: 'Tier', dataType: 'badge', options: TIER_OPTIONS, width: 120 },
      { key: 'country', title: 'Country', width: 140 },
      { key: 'owner', title: 'Owner', width: 160 },
      { key: 'seats', title: 'Seats', dataType: 'number', width: 90 },
      { key: 'arr', title: 'ARR', dataType: 'currency', decimals: 0, width: 130 },
      { key: 'health', title: 'Health', dataType: 'progress', width: 140 },
      { key: 'renewal', title: 'Renews', dataType: 'date', width: 120 },
      { key: 'status', title: 'Status', dataType: 'badge', options: STATUS_OPTIONS, width: 120 },
    ],
    []
  );

  const totalArr = useMemo(() => accounts.reduce((s, a) => s + a.arr, 0), [accounts]);

  return (
    <>
      <div className="controls-bar" style={{ marginBottom: 12 }}>
        <button type="button" className="ctrl-btn" onClick={collapseAll} disabled={openCount === 0}>
          Collapse all details
        </button>
      </div>
      <div className="pill-row" style={{ marginBottom: 12 }}>
        <span className="pill">{accounts.length} accounts</span>
        <span className="pill">ARR {money(totalArr)}</span>
        <span className="pill">{openCount} detail {openCount === 1 ? 'panel' : 'panels'} open</span>
      </div>
      <CobaltGrid<AccountRecord>
        theme="obsidian"
        rows={accounts}
        columns={columns}
        sortModel={[{ colKey: 'arr', direction: 'desc' }]}
        // snippet:start
        masterDetail={{ enabled: true, detailHeight: DETAIL_HEIGHT }}
        renderDetailRow={(row) => <AccountDetail account={row.data} />}
        // snippet:end
        enableCharts={false}
        onGridReady={onReady}
        height={640}
      />
      <ul style={{ margin: '14px 0 0', paddingLeft: 18, color: MUTED, fontSize: 12.5, lineHeight: 1.7 }}>
        <li>Open the chevron on any account. The panel holds account facts and a second grid with that customer's orders.</li>
        <li>Search, sort and filter the accounts. Open panels stay with their account.</li>
        <li>The nested grid is a normal grid with its toolbar and status bar switched off, so it stays light.</li>
      </ul>
    </>
  );
};

// ==================== DEMO ====================

export const TreeMasterDetailDemo: React.FC = () => {
  const [tab, setTab] = useState<Tab>('tree');
  return (
    <div className="demo-card">
      <div className="demo-header">
        <div>
          <h2>Tree data and master-detail</h2>
          <p>
            {tab === 'tree'
              ? 'An org chart in five levels, built from parent ids, with headcount and cost rolled up at every level.'
              : 'Two hundred customer accounts. Each row opens to account facts and a grid of that customer’s orders.'}
          </p>
        </div>
        <div className="controls-bar">
          <button type="button" className={`ctrl-btn ${tab === 'tree' ? 'active' : ''}`} onClick={() => setTab('tree')}>
            Tree
          </button>
          <button type="button" className={`ctrl-btn ${tab === 'detail' ? 'active' : ''}`} onClick={() => setTab('detail')}>
            Master-detail
          </button>
        </div>
      </div>
      {tab === 'tree' ? <OrgTreeTab /> : <AccountsTab />}
    </div>
  );
};

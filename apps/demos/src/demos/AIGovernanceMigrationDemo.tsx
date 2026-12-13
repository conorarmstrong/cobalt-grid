import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  AIPromptActionRegistry,
  fromAgGridColumns,
  fromMuiDataGridColumns,
  generateAISchema,
  type AgGridColDefLike,
  type AuditEntry,
  type ColumnDef,
  type GovernedProposal,
  type MuiGridColDefLike,
} from '@cobalt-grid/core';
import { CobaltGrid, type CobaltGridApi } from '@cobalt-grid/react';

interface PricingRow {
  id: string;
  plan: string;
  segment: string;
  seats: number;
  price: number;
  discount: number;
}

const INITIAL: PricingRow[] = [
  { id: 'p1', plan: 'Starter', segment: 'Small team', seats: 5, price: 49, discount: 0 },
  { id: 'p2', plan: 'Team', segment: 'Small team', seats: 15, price: 99, discount: 0.05 },
  { id: 'p3', plan: 'Growth', segment: 'Mid-market', seats: 50, price: 199, discount: 0.05 },
  { id: 'p4', plan: 'Business', segment: 'Mid-market', seats: 150, price: 399, discount: 0.1 },
  { id: 'p5', plan: 'Enterprise', segment: 'Enterprise', seats: 500, price: 899, discount: 0.12 },
  { id: 'p6', plan: 'Enterprise Plus', segment: 'Enterprise', seats: 2000, price: 1499, discount: 0.2 },
];

const PLAN_NAMES = new Map<string | number, string>(INITIAL.map((r) => [r.id, r.plan]));

const AG_INPUT: AgGridColDefLike[] = [
  { field: 'company', headerName: 'Company', pinned: 'left', width: 200, editable: true },
  { field: 'country', headerName: 'Country', hide: true },
  {
    headerName: 'Revenue',
    children: [
      { field: 'arr', headerName: 'ARR', type: 'numericColumn', aggFunc: 'sum', width: 130 },
      { field: 'mrr', headerName: 'MRR', type: 'numericColumn', aggFunc: 'avg', width: 130 },
    ],
  },
  { field: 'renewal', headerName: 'Renewal date', cellDataType: 'date', sortable: true },
  { field: 'active', headerName: 'Active', cellDataType: 'boolean', width: 100 },
];

const MUI_INPUT: MuiGridColDefLike[] = [
  { field: 'customer', headerName: 'Customer', flex: 1, minWidth: 160, editable: true },
  { field: 'revenue', headerName: 'Revenue', type: 'number', width: 140 },
  { field: 'signedAt', headerName: 'Signed', type: 'date', width: 130 },
  { field: 'active', headerName: 'Active', type: 'boolean', width: 100 },
  {
    field: 'tier',
    headerName: 'Tier',
    type: 'singleSelect',
    valueOptions: ['Free', 'Pro', { value: 'ent', label: 'Enterprise' }],
    width: 140,
  },
];

type MigrationSource = 'ag' | 'mui';

const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });

function formatTime(ts: number): string {
  return new Date(ts).toLocaleTimeString('en-GB');
}

function describeActor(e: AuditEntry): string {
  return e.actorLabel ?? e.actor;
}

export const AIGovernanceMigrationDemo: React.FC = () => {
  const apiRef = useRef<CobaltGridApi<PricingRow> | null>(null);
  const [proposals, setProposals] = useState<GovernedProposal[]>([]);
  const [log, setLog] = useState<AuditEntry[]>([]);
  const [schemaText, setSchemaText] = useState('');
  const [source, setSource] = useState<MigrationSource>('ag');

  const columns = useMemo<ColumnDef<PricingRow>[]>(
    () => [
      { key: 'plan', title: 'Plan', width: 160, editable: true },
      { key: 'segment', title: 'Segment', width: 130 },
      { key: 'seats', title: 'Seats', dataType: 'number', width: 100 },
      { key: 'price', title: 'Monthly price', dataType: 'currency', decimals: 0, width: 140, editable: true },
      { key: 'discount', title: 'Discount', dataType: 'percent', width: 110, editable: true },
    ],
    []
  );

  /**
   * A deterministic rule standing in for a model call. A real integration would send
   * the schema and prompt to an LLM and map its reply into the same `changes` shape.
   */
  const registry = useMemo(() => {
    // snippet:start
    const reg = new AIPromptActionRegistry<PricingRow>();
    reg.register({
      id: 'reprice',
      label: 'Repricing assistant',
      description: 'Raise list prices by 8%, skipping plans with a discount of 15% or more',
      run: ({ rows }) => {
        const eligible = rows.filter((r) => r.data.discount < 0.15);
        const skipped = rows.length - eligible.length;
        return {
          summary: `Raise list price 8% on ${eligible.length} plans, skip ${skipped} with a discount of 15% or more`,
          changes: eligible.map((r) => ({
            rowId: r.id,
            colKey: 'price',
            before: r.data.price,
            after: Math.round(r.data.price * 1.08),
          })),
        };
      },
    });
    // snippet:end
    return reg;
  }, []);

  const refresh = useCallback(() => {
    const api = apiRef.current;
    if (!api) return;
    const s = api.engine.getState();
    setProposals(api.audit.getProposals());
    setLog(api.audit.getLog());
    setSchemaText(JSON.stringify(generateAISchema(s.columns, s.rawRows).jsonSchema, null, 2));
  }, []);

  const runAgent = async () => {
    const api = apiRef.current;
    if (!api) return;
    const s = api.engine.getState();
    // snippet:start
    await registry.execute(
      'reprice',
      { prompt: 'Raise prices by 8%', rows: s.rawRows, columns: s.columns, selectedRowIds: s.selectedRowIds },
      api.audit
    );
    // snippet:end
    refresh();
  };

  const applyCell = (rowId: string | number, colKey: string, value: unknown) => {
    apiRef.current?.engine.updateCell(rowId, colKey, value);
  };

  // snippet:start
  const approve = (id: string) => {
    apiRef.current?.audit.approveProposal(id, applyCell);
    refresh();
  };
  const reject = (id: string) => {
    apiRef.current?.audit.rejectProposal(id);
    refresh();
  };
  const rollback = (id: string) => {
    apiRef.current?.audit.rollbackProposal(id, applyCell);
    refresh();
  };
  // snippet:end

  const migration = useMemo(() => {
    if (source === 'ag') {
      return {
        label: 'AG Grid columnDefs',
        input: JSON.stringify(AG_INPUT, null, 2),
        output: JSON.stringify(fromAgGridColumns(AG_INPUT), null, 2),
        call: 'fromAgGridColumns(columnDefs)',
      };
    }
    return {
      label: 'MUI DataGrid columns',
      input: JSON.stringify(MUI_INPUT, null, 2),
      output: JSON.stringify(fromMuiDataGridColumns(MUI_INPUT), null, 2),
      call: 'fromMuiDataGridColumns(columns)',
    };
  }, [source]);

  const small: React.CSSProperties = { fontSize: 12.5, color: 'var(--ink-2)' };

  return (
    <div>
      <div className="demo-card">
        <div className="demo-header">
          <div>
            <h2>Review AI changes before they land</h2>
            <p>
              The repricing assistant below is a plain local function, not a model call. It stands in
              for an LLM so the review flow is predictable. Run it, read the dry run, then approve,
              reject, or roll back an approved change. Edit a price yourself and that appears in the
              audit log too.
            </p>
          </div>
          <div className="controls-bar">
            <button type="button" className="ctrl-btn active" onClick={() => void runAgent()}>
              Run repricing assistant
            </button>
            <span className="pill">{log.length} audit entries</span>
          </div>
        </div>

        <CobaltGrid
          theme="obsidian"
          rows={INITIAL}
          columns={columns}
          showToolbar={false}
          height={250}
          onGridReady={(api) => {
            apiRef.current = api;
            refresh();
          }}
          onCellValueChanged={refresh}
        />

        {proposals.length > 0 && (
          <div style={{ marginTop: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
            {proposals.map((p) => (
              <div
                key={p.id}
                style={{
                  padding: '12px 14px',
                  borderRadius: 10,
                  background: 'var(--panel-2)',
                  border: '1px solid var(--line-strong)',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 12,
                    flexWrap: 'wrap',
                  }}
                >
                  <div>
                    <strong>{p.actorLabel}</strong>
                    <span style={{ ...small, marginLeft: 10 }}>{p.summary}</span>
                  </div>
                  <div className="controls-bar">
                    <span className="pill">{p.status}</span>
                    {p.status === 'pending' && (
                      <>
                        <button type="button" className="ctrl-btn active" onClick={() => approve(p.id)}>
                          Approve and apply
                        </button>
                        <button type="button" className="ctrl-btn" onClick={() => reject(p.id)}>
                          Reject
                        </button>
                      </>
                    )}
                    {p.status === 'approved' && (
                      <button type="button" className="ctrl-btn" onClick={() => rollback(p.id)}>
                        Roll back
                      </button>
                    )}
                  </div>
                </div>
                <table style={{ ...small, marginTop: 10, borderCollapse: 'collapse', minWidth: 320 }}>
                  <thead>
                    <tr style={{ textAlign: 'left', color: 'var(--ink-3)' }}>
                      <th style={{ padding: '2px 18px 2px 0', fontWeight: 560 }}>Plan</th>
                      <th style={{ padding: '2px 18px 2px 0', fontWeight: 560 }}>Before</th>
                      <th style={{ padding: '2px 0', fontWeight: 560 }}>After</th>
                    </tr>
                  </thead>
                  <tbody>
                    {p.changes.map((c) => (
                      <tr key={`${String(c.rowId)}:${c.colKey}`}>
                        <td style={{ padding: '2px 18px 2px 0' }}>{PLAN_NAMES.get(c.rowId) ?? String(c.rowId)}</td>
                        <td style={{ padding: '2px 18px 2px 0', fontVariantNumeric: 'tabular-nums' }}>
                          {money.format(Number(c.before))}
                        </td>
                        <td style={{ padding: '2px 0', fontVariantNumeric: 'tabular-nums' }}>
                          {money.format(Number(c.after))}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
          </div>
        )}

        <div style={{ marginTop: 16 }}>
          <div style={{ ...small, marginBottom: 6 }}>Audit log, newest first</div>
          <div className="code-box" style={{ maxHeight: 220, whiteSpace: 'pre' }}>
            {log.length === 0 ? (
              <span style={{ color: 'var(--ink-3)' }}>Nothing recorded yet.</span>
            ) : (
              log
                .slice()
                .reverse()
                .map((e) => (
                  <div key={e.id}>
                    {formatTime(e.timestamp)}  {e.actor.padEnd(6)} {describeActor(e)}: {e.summary}
                    {e.changes.length > 0 ? ` (${e.changes.length} cells)` : ''}
                  </div>
                ))
            )}
          </div>
        </div>
      </div>

      <div className="demo-card">
        <div className="demo-header">
          <div>
            <h2>The schema a model would see</h2>
            <p>
              <code>generateAISchema</code> reads the live columns and rows and returns a JSON Schema
              you can pass as a tool definition. It updates after every approved change.
            </p>
          </div>
        </div>
        <pre className="code-box" tabIndex={0}>
          <code>{schemaText || 'Loading grid.'}</code>
        </pre>
      </div>

      <div className="demo-card">
        <div className="demo-header">
          <div>
            <h2>Convert existing column definitions</h2>
            <p>
              Paste your current column config into <code>{migration.call}</code> and get Cobalt Grid
              column definitions back. Functions such as formatters and comparators are carried over
              but do not show in JSON.
            </p>
          </div>
          <div className="controls-bar">
            <button
              type="button"
              className={`ctrl-btn ${source === 'ag' ? 'active' : ''}`}
              aria-pressed={source === 'ag'}
              onClick={() => setSource('ag')}
            >
              AG Grid
            </button>
            <button
              type="button"
              className={`ctrl-btn ${source === 'mui' ? 'active' : ''}`}
              aria-pressed={source === 'mui'}
              onClick={() => setSource('mui')}
            >
              MUI DataGrid
            </button>
          </div>
        </div>
        <div className="split-grid">
          <div>
            <div style={{ ...small, marginBottom: 6 }}>Input: {migration.label}</div>
            <pre className="code-box" tabIndex={0} style={{ maxHeight: 420 }}>
              <code>{migration.input}</code>
            </pre>
          </div>
          <div>
            <div style={{ ...small, marginBottom: 6 }}>Output: Cobalt Grid ColumnDef[]</div>
            <pre className="code-box" tabIndex={0} style={{ maxHeight: 420 }}>
              <code>{migration.output}</code>
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
};

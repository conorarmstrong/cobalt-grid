import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  applyNaturalLanguageQuery,
  transposeGrid,
  type ColumnDef,
  type GanttLinkChange,
  type RowId,
} from '@cobalt-grid/core';
import {
  CalendarView,
  CobaltGrid,
  GanttView,
  KanbanView,
  type KanbanMove,
  type CobaltGridApi,
} from '@cobalt-grid/react';

interface ProjectTask {
  id: string;
  squad: string;
  title: string;
  stage: string;
  owner: string;
  startDate: string;
  endDate: string;
  progress: number;
  dependsOn?: string[];
  milestone?: boolean;
}

const TODAY = '2026-12-10';

type TaskSeed = [
  id: string,
  squad: string,
  title: string,
  owner: string,
  start: string,
  end: string,
  progress: number,
  deps?: string[],
  milestone?: boolean,
];

const SEEDS: TaskSeed[] = [
  ['P1', 'Platform', 'Auth service migration', 'Aoife Byrne', '2026-12-01', '2026-12-04', 100],
  ['P2', 'Platform', 'Rate limiting gateway', 'Tomas Rivera', '2026-12-07', '2026-12-16', 70, ['P1']],
  ['P3', 'Platform', 'Event bus upgrade', 'Aoife Byrne', '2026-12-07', '2026-12-23', 45, ['P1']],
  ['P4', 'Platform', 'Multi-region failover', 'Tomas Rivera', '2026-12-24', '2027-01-15', 0, ['P2', 'P3']],
  ['P5', 'Platform', 'Load test at 3x traffic', 'Aoife Byrne', '2027-01-18', '2027-01-27', 0, ['P4']],

  ['W1', 'Web', 'Design system tokens', 'Maya Lin', '2026-12-01', '2026-12-04', 100],
  ['W2', 'Web', 'Pricing page rebuild', 'Noah Patel', '2026-12-07', '2026-12-18', 60, ['W1']],
  ['W3', 'Web', 'Checkout flow v2', 'Maya Lin', '2026-12-10', '2027-01-08', 15, ['W1', 'P1']],
  ['W4', 'Web', 'Accessibility pass', 'Noah Patel', '2027-01-11', '2027-01-22', 0, ['W2', 'W3']],
  ['W5', 'Web', 'Localisation, six languages', 'Maya Lin', '2026-12-14', '2027-01-22', 0, ['W1']],

  ['A1', 'Mobile', 'Push notification service', 'Hannah Okafor', '2026-12-05', '2026-12-14', 90, ['P1']],
  ['A2', 'Mobile', 'Biometric sign-in', 'Jonas Lindqvist', '2026-12-07', '2026-12-21', 50, ['P1']],
  ['A3', 'Mobile', 'Offline mode', 'Hannah Okafor', '2026-12-22', '2027-01-15', 0, ['A2']],
  ['A4', 'Mobile', 'App store assets', 'Jonas Lindqvist', '2027-01-18', '2027-01-29', 0, ['A3']],
  ['A5', 'Mobile', 'Beta build via TestFlight', 'Hannah Okafor', '2027-01-18', '2027-01-22', 0, ['A3']],

  ['D1', 'Data', 'Event schema v2', 'Priya Nair', '2026-12-01', '2026-12-07', 100],
  ['D2', 'Data', 'Warehouse migration', 'Liam O’Connor', '2026-12-08', '2026-12-24', 35, ['D1']],
  ['D3', 'Data', 'Usage metering', 'Priya Nair', '2026-12-24', '2027-01-14', 0, ['D2', 'P3']],
  ['D4', 'Data', 'Billing reconciliation', 'Liam O’Connor', '2027-01-15', '2027-01-28', 0, ['D3']],
  ['D5', 'Data', 'Launch metrics dashboard', 'Priya Nair', '2027-01-11', '2027-01-29', 0, ['D2']],

  ['G1', 'Growth', 'Positioning and messaging', 'Sofia Marin', '2026-12-01', '2026-12-11', 85],
  ['G2', 'Growth', 'Beta waitlist emails', 'Daniel Brooks', '2026-12-14', '2027-01-08', 0, ['G1']],
  ['G3', 'Growth', 'Launch video', 'Sofia Marin', '2026-12-17', '2027-01-22', 0, ['G1']],
  ['G4', 'Growth', 'Press and analyst briefings', 'Daniel Brooks', '2027-01-25', '2027-02-05', 0, ['G3']],
  ['G5', 'Growth', 'Partner co-marketing', 'Sofia Marin', '2027-01-04', '2027-02-05', 0, ['G1']],

  ['L1', 'Launch', 'Support runbooks', 'Elena Petrova', '2026-12-14', '2027-01-15', 0],
  ['L2', 'Launch', 'Security review', 'Rohan Mehta', '2026-12-17', '2027-01-08', 0, ['P2']],
  ['L3', 'Launch', 'Staged rollout plan', 'Elena Petrova', '2027-01-18', '2027-01-29', 0, ['L1', 'L2']],
  ['L4', 'Launch', 'Hypercare rota', 'Rohan Mehta', '2027-02-09', '2027-02-26', 0, ['M3']],
  ['M1', 'Launch', 'Feature freeze', 'Elena Petrova', '2027-01-15', '2027-01-15', 0, ['P4', 'W3', 'A3'], true],
  ['M2', 'Launch', 'Beta go or no-go', 'Elena Petrova', '2027-02-01', '2027-02-01', 0, ['A5', 'P5', 'D4', 'W4'], true],
  ['M3', 'Launch', 'Public launch', 'Elena Petrova', '2027-02-09', '2027-02-09', 0, ['M2', 'G4', 'L3'], true],
];

function stageFor(progress: number): string {
  if (progress >= 100) return 'Done';
  if (progress >= 80) return 'Review';
  if (progress > 0) return 'In Progress';
  return 'Todo';
}

function buildTasks(): ProjectTask[] {
  return SEEDS.map(([id, squad, title, owner, startDate, endDate, progress, dependsOn, milestone]) => {
    const task: ProjectTask = {
      id,
      squad,
      title,
      stage: stageFor(progress),
      owner,
      startDate,
      endDate,
      progress,
    };
    if (dependsOn) task.dependsOn = dependsOn;
    if (milestone) task.milestone = true;
    return task;
  });
}

type ViewMode = 'gantt' | 'grid' | 'transpose' | 'kanban' | 'calendar';

const VIEWS: Array<[ViewMode, string]> = [
  ['gantt', 'Gantt'],
  ['grid', 'Grid'],
  ['transpose', 'Transposed'],
  ['kanban', 'Kanban'],
  ['calendar', 'Calendar'],
];

const NL_EXAMPLES = [
  'top 5 by progress',
  'filter squad contains platform and progress < 50',
  'group by squad then sort by start date',
  'clear',
];

const LANES = ['Todo', 'In Progress', 'Review', 'Done'];

function signature(list: ProjectTask[]): string {
  return JSON.stringify(list);
}

export const MultiViewStudioDemo: React.FC = () => {
  const [tasks, setTasks] = useState<ProjectTask[]>(buildTasks);
  const [view, setView] = useState<ViewMode>('gantt');
  const [autoMerge, setAutoMerge] = useState(true);
  const [gridApi, setGridApi] = useState<CobaltGridApi<ProjectTask> | null>(null);
  const [nlQuery, setNlQuery] = useState('');
  const [nlFeedback, setNlFeedback] = useState<string | null>(null);
  const [lastChange, setLastChange] = useState('No edits yet.');

  const tasksRef = useRef(tasks);
  tasksRef.current = tasks;

  // The grid keeps its own engine while mounted, so it is seeded once per visit.
  // Edits and row drags flow back into `tasks` through the engine subscription below.
  const gridSeed = useRef(tasks);
  if (view !== 'grid') gridSeed.current = tasks;

  const columns = useMemo<ColumnDef<ProjectTask>[]>(
    () => [
      { key: 'squad', title: 'Squad', width: 110, editable: true },
      { key: 'title', title: 'Task', width: 210, editable: true },
      {
        key: 'stage',
        title: 'Stage',
        dataType: 'badge',
        width: 125,
        editable: true,
        options: [
          { label: 'Todo', value: 'Todo', color: '#94a3b8' },
          { label: 'In Progress', value: 'In Progress', color: '#38bdf8' },
          { label: 'Review', value: 'Review', color: '#f59e0b' },
          { label: 'Done', value: 'Done', color: '#22c55e' },
        ],
      },
      { key: 'owner', title: 'Owner', width: 140, editable: true },
      { key: 'startDate', title: 'Start date', groupHeader: 'Schedule', dataType: 'date', width: 120, editable: true },
      { key: 'endDate', title: 'End date', groupHeader: 'Schedule', dataType: 'date', width: 120, editable: true },
      { key: 'progress', title: 'Progress', groupHeader: 'Schedule', dataType: 'progress', width: 140, editable: true },
    ],
    []
  );

  const normalizedRows = useMemo(
    () => tasks.map((t) => ({ id: t.id, data: t, kind: 'data' as const })),
    [tasks]
  );

  const transposed = useMemo(
    () => transposeGrid(normalizedRows, columns, 'title'),
    [normalizedRows, columns]
  );

  const titleOf = useCallback(
    (id: RowId) => tasksRef.current.find((t) => t.id === id)?.title ?? String(id),
    []
  );

  const handleMoveCard = (rowId: RowId, nextStage: string, move: KanbanMove) => {
    setLastChange(`Kanban: moved "${titleOf(rowId)}" to ${nextStage}.`);
    // The order of the list is the order in a lane: the card goes before the one the board names, or last
    setTasks((prev) => {
      const card = prev.find((t) => t.id === rowId);
      if (!card) return prev;
      const rest = prev.filter((t) => t.id !== rowId);
      const at = move.beforeId === null ? rest.length : rest.findIndex((t) => t.id === move.beforeId);
      return [...rest.slice(0, at), { ...card, stage: nextStage }, ...rest.slice(at)];
    });
  };

  const handleShiftTask = (rowId: RowId, nextStart: string, nextEnd?: string) => {
    setLastChange(`Gantt: "${titleOf(rowId)}" now runs ${nextStart} to ${nextEnd ?? nextStart}.`);
    setTasks((prev) =>
      prev.map((t) => (t.id === rowId ? { ...t, startDate: nextStart, ...(nextEnd !== undefined && { endDate: nextEnd }) } : t))
    );
  };

  const handleResizeTask = (rowId: RowId, nextStart: string, nextEnd: string, edge: 'start' | 'end') => {
    setLastChange(`Gantt: "${titleOf(rowId)}" now ${edge === 'start' ? `starts ${nextStart}` : `ends ${nextEnd}`}.`);
    setTasks((prev) => prev.map((t) => (t.id === rowId ? { ...t, startDate: nextStart, endDate: nextEnd } : t)));
  };

  const handleChangeLinks = (change: GanttLinkChange) => {
    setLastChange(`Gantt: ${change.action === 'add' ? 'linked' : 'unlinked'} "${titleOf(change.predecessorId)}" and "${titleOf(change.rowId)}".`);
    setTasks((prev) => prev.map((t) => (t.id === change.rowId ? { ...t, dependsOn: change.links.length ? change.value.split(', ') : undefined } : t)));
  };

  const handleEdit = (rowId: RowId, changes: Record<string, unknown>) => {
    setLastChange(`Changed "${titleOf(rowId)}".`);
    setTasks((prev) => prev.map((t) => (t.id === rowId ? { ...t, ...changes } : t)));
  };

  const nextId = useRef(1);
  const handleCreate = (values: Record<string, unknown>) => {
    const task: ProjectTask = {
      id: `N${nextId.current++}`,
      squad: 'Launch',
      title: '',
      stage: 'Todo',
      owner: '',
      startDate: TODAY,
      endDate: String(values.startDate ?? TODAY),
      progress: 0,
      ...values,
    };
    setLastChange(`Added "${task.title}".`);
    setTasks((prev) => [...prev, task]);
  };

  const handleDelete = (rowId: RowId) => {
    setLastChange(`Deleted "${titleOf(rowId)}".`);
    setTasks((prev) =>
      prev
        .filter((t) => t.id !== rowId)
        .map((t) => (t.dependsOn?.includes(String(rowId)) ? { ...t, dependsOn: t.dependsOn.filter((d) => d !== rowId) } : t))
    );
  };

  const editProps = { onEditItem: handleEdit, onCreateItem: handleCreate, onDeleteItem: handleDelete };

  // Pull grid edits and row drags back into the shared task list.
  useEffect(() => {
    if (!gridApi) return;
    const engine = gridApi.engine;
    return engine.subscribe(() => {
      const next = engine.getState().rawRows.map((r) => r.data);
      const prev = tasksRef.current;
      if (signature(next) === signature(prev)) return;
      const orderChanged = next.some((t, i) => t.id !== prev[i]?.id);
      setLastChange(orderChanged ? 'Grid: rows reordered by drag.' : 'Grid: cell edited.');
      setTasks(next);
    });
  }, [gridApi]);

  useEffect(() => {
    if (view !== 'grid') {
      setGridApi(null);
      setNlFeedback(null);
    }
  }, [view]);

  const runNL = (q: string) => {
    setNlQuery(q);
    if (!gridApi) return;
    setNlFeedback(applyNaturalLanguageQuery(gridApi.engine, q).summary);
  };

  const resetPlan = () => {
    setTasks(buildTasks());
    setLastChange('Plan reset to the original schedule.');
  };

  const done = tasks.filter((t) => t.stage === 'Done').length;
  const avg = Math.round(tasks.reduce((s, t) => s + t.progress, 0) / Math.max(1, tasks.length));

  return (
    <div className="demo-card">
      <div className="demo-header">
        <div>
          <h2>One plan, five views</h2>
          <p>
            A product launch plan with {tasks.length} tasks across six squads, from December 2026 to
            February 2027. Every view reads the same list. Drag a Gantt bar, a Kanban card or a
            calendar event to move it. Open one to change or delete it, or add your own, then switch
            views to see the change. Today is {TODAY}.
          </p>
        </div>
        <div className="controls-bar">
          {VIEWS.map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={`ctrl-btn ${view === id ? 'active' : ''}`}
              aria-pressed={view === id}
              onClick={() => setView(id)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="controls-bar" style={{ marginBottom: 12 }}>
        <span className="pill">{done} of {tasks.length} done</span>
        <span className="pill">{avg}% average progress</span>
        <span style={{ fontSize: 12.5, color: 'var(--ink-2)' }}>{lastChange}</span>
        <button type="button" className="ctrl-btn" onClick={resetPlan}>
          Reset plan
        </button>
      </div>

      {view === 'grid' && (
        <div style={{ marginBottom: 12 }}>
          <div className="controls-bar">
            <input
              type="text"
              className="cg-input"
              style={{ width: 340 }}
              aria-label="Ask the grid in plain English"
              placeholder="Ask in plain English, then press Enter"
              value={nlQuery}
              onChange={(e) => setNlQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') runNL(nlQuery);
              }}
            />
            <button type="button" className="ctrl-btn active" onClick={() => runNL(nlQuery)}>
              Run query
            </button>
            <button
              type="button"
              className={`ctrl-btn ${autoMerge ? 'active' : ''}`}
              aria-pressed={autoMerge}
              onClick={() => setAutoMerge((v) => !v)}
            >
              Merge repeated squads
            </button>
          </div>
          <div className="controls-bar" style={{ marginTop: 8 }}>
            {NL_EXAMPLES.map((q) => (
              <button key={q} type="button" className="ctrl-btn" onClick={() => runNL(q)}>
                {q}
              </button>
            ))}
          </div>
          <div style={{ marginTop: 8, fontSize: 12.5, color: 'var(--ink-2)', minHeight: 20 }} aria-live="polite">
            {nlFeedback ?? 'The parser reads sort, top N, filters, group and clear. Its reply appears here.'}
          </div>
        </div>
      )}

      {view === 'gantt' && (
        // snippet:start
        <GanttView
          rows={normalizedRows}
          titleField="title"
          startField="startDate"
          endField="endDate"
          progressField="progress"
          groupField="squad"
          ownerField="owner"
          dependencyField="dependsOn"
          milestoneField="milestone"
          todayDate={TODAY}
          onShiftTask={handleShiftTask}
          onResizeTask={handleResizeTask}
          onChangeLinks={handleChangeLinks}
          {...editProps}
        />
        // snippet:end
      )}

      {view === 'grid' && (
        <CobaltGrid
          theme="obsidian"
          rows={gridSeed.current}
          columns={columns}
          enableRowDrag
          autoMergeColumns={autoMerge ? ['squad'] : []}
          onGridReady={setGridApi}
          height={480}
        />
      )}

      {view === 'transpose' && (
        <CobaltGrid theme="obsidian" rows={transposed.rows} columns={transposed.columns} height={420} />
      )}

      {view === 'kanban' && (
        // snippet:start
        <KanbanView
          rows={normalizedRows}
          laneField="stage"
          titleField="title"
          subtitleField="owner"
          badgeField="squad"
          progressField="progress"
          lanes={LANES}
          onMoveCard={handleMoveCard}
          {...editProps}
        />
        // snippet:end
      )}

      {view === 'calendar' && (
        <>
          <p style={{ margin: '0 0 8px', fontSize: 12.5, color: 'var(--ink-3)' }}>
            Drag a task to another day, click it to change or delete it, or click a day to add one. Use
            Next to move into January and February.
          </p>
          <CalendarView
            rows={normalizedRows}
            titleField="title"
            dateField="startDate"
            endField="endDate"
            {...editProps}
            year={2026}
            month={11}
          />
        </>
      )}
    </div>
  );
};

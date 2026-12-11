'use client';

import React, { useMemo, useState } from 'react';
import { toWallClockMs, type ColumnKey, type GridRow, type RowId } from '@cobalt-grid/core';
import { createTranslator, type LocaleText } from './grid/locale.js';

/** Props the three views share for text and locale. */
export interface ViewLocaleProps {
  /** BCP 47 locale for month and weekday names, such as `'de-DE'`. Without it the names are English. */
  locale?: string;
  /** Overrides for the view's own text. */
  localeText?: Partial<LocaleText>;
}

/**
 * First day of the week, 0 for Sunday to 6 for Saturday. An explicit value wins,
 * then the locale's own week info where the browser has it. Undefined when neither is known.
 */
function resolveWeekStart(locale: string | undefined, weekStart: number | undefined): number | undefined {
  if (weekStart !== undefined && Number.isFinite(weekStart)) return ((Math.trunc(weekStart) % 7) + 7) % 7;
  if (!locale) return undefined;
  try {
    const l = new Intl.Locale(locale) as Intl.Locale & {
      getWeekInfo?: () => { firstDay: number };
      weekInfo?: { firstDay: number };
    };
    const info = typeof l.getWeekInfo === 'function' ? l.getWeekInfo() : l.weekInfo;
    return info ? info.firstDay % 7 : undefined;
  } catch {
    return undefined;
  }
}

/** A locale the browser accepts, or undefined. */
function safeLocale(locale: string | undefined): string | undefined {
  if (!locale) return undefined;
  try {
    return Intl.DateTimeFormat.supportedLocalesOf(locale).length > 0 ? locale : undefined;
  } catch {
    return undefined;
  }
}

/** Weekday names with Sunday first. */
function weekdayNames(locale: string | undefined): string[] {
  const f = new Intl.DateTimeFormat(safeLocale(locale) ?? 'en-US', { weekday: 'short', timeZone: 'UTC' });
  // 4 January 2015 is a Sunday
  return Array.from({ length: 7 }, (_, i) => f.format(new Date(Date.UTC(2015, 0, 4 + i))));
}

/** Colours for chips that sit on a bar or a tint. Theme variables, with the old fixed colours as fallbacks. */
const CHIP_BG = 'var(--cg-surface-elevated, rgba(0,0,0,0.28))';
const CHIP_TEXT = 'var(--cg-text, #fff)';

const LANE_COLORS: Record<string, string> = {
  Todo: '#94a3b8',
  Backlog: '#94a3b8',
  'In Progress': '#38bdf8',
  Review: '#f59e0b',
  Blocked: '#ef4444',
  Done: '#22c55e',
};

const BAR_PALETTE = [
  { solid: '#6366f1', soft: 'rgba(99, 102, 241, 0.28)', glow: 'rgba(99, 102, 241, 0.45)' },
  { solid: '#0ea5e9', soft: 'rgba(14, 165, 233, 0.28)', glow: 'rgba(14, 165, 233, 0.45)' },
  { solid: '#10b981', soft: 'rgba(16, 185, 129, 0.28)', glow: 'rgba(16, 185, 129, 0.45)' },
  { solid: '#f59e0b', soft: 'rgba(245, 158, 11, 0.28)', glow: 'rgba(245, 158, 11, 0.45)' },
  { solid: '#ec4899', soft: 'rgba(236, 72, 153, 0.28)', glow: 'rgba(236, 72, 153, 0.45)' },
  { solid: '#a855f7', soft: 'rgba(168, 85, 247, 0.28)', glow: 'rgba(168, 85, 247, 0.45)' },
];

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join('');
}

// ==================== STUDIO KANBAN BOARD VIEW ====================

export interface KanbanViewProps<T = Record<string, unknown>> extends ViewLocaleProps {
  rows: GridRow<T>[];
  laneField: ColumnKey;
  titleField: ColumnKey;
  subtitleField?: ColumnKey;
  badgeField?: ColumnKey;
  progressField?: ColumnKey;
  lanes?: string[];
  onMoveCard?: (rowId: RowId, nextLane: string) => void;
}

export function KanbanView<T = Record<string, unknown>>({
  rows,
  laneField,
  titleField,
  subtitleField,
  badgeField,
  progressField,
  lanes,
  onMoveCard,
  localeText,
}: KanbanViewProps<T>) {
  const t = useMemo(() => createTranslator(localeText), [localeText]);
  const [dragRowId, setDragRowId] = useState<RowId | null>(null);
  const [overLane, setOverLane] = useState<string | null>(null);
  const dataRows = rows.filter((r) => !r.kind || r.kind === 'data');

  // Lanes in the prop set the order. Any other lane value in the data is appended so no card is hidden.
  const discoveredLanes = Array.from(
    new Set([
      ...(lanes ?? []),
      ...dataRows.map((r) => String((r.data as Record<string, unknown>)[laneField] ?? 'Unassigned')),
    ])
  );

  return (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: `repeat(${Math.max(1, discoveredLanes.length)}, minmax(240px, 1fr))`,
        gap: 14,
        padding: 14,
        overflowX: 'auto',
      }}
    >
      {discoveredLanes.map((lane, laneIdx) => {
        const accent = LANE_COLORS[lane] ?? BAR_PALETTE[laneIdx % BAR_PALETTE.length].solid;
        const cards = dataRows.filter(
          (r) => String((r.data as Record<string, unknown>)[laneField] ?? 'Unassigned') === lane
        );
        const isOver = overLane === lane;
        return (
          <div
            key={lane}
            onDragOver={(e) => {
              e.preventDefault();
              setOverLane(lane);
            }}
            onDragLeave={() => setOverLane((prev) => (prev === lane ? null : prev))}
            onDrop={() => {
              if (dragRowId !== null) {
                onMoveCard?.(dragRowId, lane);
                setDragRowId(null);
              }
              setOverLane(null);
            }}
            style={{
              background: isOver ? 'rgba(99, 102, 241, 0.12)' : 'var(--cg-surface, #121724)',
              border: `1px solid ${isOver ? accent : 'var(--cg-border, rgba(148,163,184,0.18))'}`,
              borderTop: `3px solid ${accent}`,
              borderRadius: 12,
              padding: 12,
              minHeight: 320,
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
              transition: 'background 0.15s, border-color 0.15s',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: '50%',
                    background: accent,
                    boxShadow: `0 0 8px ${accent}`,
                  }}
                />
                <strong style={{ fontSize: 13 }}>{lane === 'Unassigned' ? t('kanbanUnassigned') : lane}</strong>
              </div>
              <span
                className="cg-badge"
                style={{ background: `${accent}26`, color: accent, fontWeight: 700 }}
              >
                {cards.length}
              </span>
            </div>

            {cards.map((row) => {
              const rec = row.data as Record<string, unknown>;
              const owner = subtitleField ? String(rec[subtitleField] ?? '') : '';
              const pct = progressField ? Math.max(0, Math.min(100, Number(rec[progressField]) || 0)) : null;
              return (
                <div
                  key={String(row.id)}
                  draggable
                  onDragStart={() => setDragRowId(row.id)}
                  onDragEnd={() => {
                    setDragRowId(null);
                    setOverLane(null);
                  }}
                  style={{
                    background: 'var(--cg-surface-elevated, #192133)',
                    border: '1px solid var(--cg-border, rgba(148,163,184,0.2))',
                    borderLeft: `3px solid ${accent}`,
                    borderRadius: 9,
                    padding: '11px 12px',
                    cursor: 'grab',
                    boxShadow: '0 4px 14px rgba(0, 0, 0, 0.24)',
                  }}
                >
                  <div style={{ fontWeight: 600, fontSize: 13, lineHeight: 1.35 }}>
                    {String(rec[titleField] ?? row.id)}
                  </div>

                  {pct !== null && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 8 }}>
                      <div
                        style={{
                          flex: 1,
                          height: 6,
                          borderRadius: 999,
                          background: 'rgba(148, 163, 184, 0.18)',
                          overflow: 'hidden',
                        }}
                      >
                        <div
                          style={{
                            width: `${pct}%`,
                            height: '100%',
                            background: accent,
                            borderRadius: 999,
                          }}
                        />
                      </div>
                      <span style={{ fontSize: 11, color: 'var(--cg-text-muted, #94a3b8)' }}>
                        {pct}%
                      </span>
                    </div>
                  )}

                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      marginTop: 9,
                    }}
                  >
                    {badgeField && rec[badgeField] != null ? (
                      <span className="cg-badge" style={{ fontSize: 10.5 }}>
                        {String(rec[badgeField])}
                      </span>
                    ) : (
                      <span />
                    )}
                    {owner && (
                      <span
                        title={owner}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 5,
                          fontSize: 11,
                          color: 'var(--cg-text-muted, #94a3b8)',
                        }}
                      >
                        <span
                          style={{
                            width: 22,
                            height: 22,
                            borderRadius: '50%',
                            background: `${accent}33`,
                            color: accent,
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            fontSize: 10,
                            fontWeight: 700,
                          }}
                        >
                          {initials(owner)}
                        </span>
                        {owner}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}

// ==================== STUDIO GANTT TIMELINE VIEW ====================

export type GanttZoom = 'day' | 'week' | 'month';

export interface GanttViewProps<T = Record<string, unknown>> extends ViewLocaleProps {
  rows: GridRow<T>[];
  titleField: ColumnKey;
  startField: ColumnKey;
  endField: ColumnKey;
  progressField?: ColumnKey;
  groupField?: ColumnKey;
  ownerField?: ColumnKey;
  dependencyField?: ColumnKey;
  milestoneField?: ColumnKey;
  todayDate?: string;
  /** First day of the week, 0 (Sunday) to 6. Default from `locale`, else Monday. */
  weekStart?: number;
  onShiftTask?: (rowId: RowId, nextStart: string, nextEnd: string) => void;
}

const DAY_MS = 86_400_000;

/** Midnight today on the user's calendar, as milliseconds whose UTC fields hold it. */
function localToday(): number {
  const d = new Date();
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
}

/**
 * Gantt timeline. The empty state is handled here so the timeline component
 * below always runs the same hooks in the same order.
 */
export function GanttView<T = Record<string, unknown>>(props: GanttViewProps<T>) {
  const t = useMemo(() => createTranslator(props.localeText), [props.localeText]);
  const hasData = props.rows.some((r) => !r.kind || r.kind === 'data');
  if (!hasData) {
    return (
      <div style={{ padding: 20, color: 'var(--cg-text-muted, #94a3b8)', fontSize: 13 }}>
        {t('ganttEmpty')}
      </div>
    );
  }
  return <GanttTimeline {...props} />;
}

function GanttTimeline<T = Record<string, unknown>>({
  rows,
  titleField,
  startField,
  endField,
  progressField,
  groupField,
  ownerField,
  dependencyField,
  milestoneField,
  todayDate = new Date(localToday()).toISOString().slice(0, 10),
  onShiftTask,
  locale,
  localeText,
  weekStart,
}: GanttViewProps<T>) {
  const t = useMemo(() => createTranslator(localeText), [localeText]);
  const weekFirst = resolveWeekStart(locale, weekStart) ?? 1;
  const dayNames = useMemo(
    () => (safeLocale(locale) ? weekdayNames(locale).map((n) => n.slice(0, 2)) : ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa']),
    [locale]
  );
  const [zoom, setZoom] = useState<GanttZoom>('day');
  const [showCriticalPath, setShowCriticalPath] = useState(true);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});

  const dataRows = useMemo(() => rows.filter((r) => !r.kind || r.kind === 'data'), [rows]);

  const parsed = useMemo(() => {
    const groupColorIdx = new Map<string, number>();
    return dataRows.map((row, idx) => {
      const rec = row.data as Record<string, unknown>;
      const startMs = toWallClockMs(rec[startField]);
      const endMs = toWallClockMs(rec[endField]);
      // A row with no readable start has no place on the timeline, so it gets no bar
      const dated = startMs !== null;
      const sMs = startMs === null ? 0 : startMs;
      const eMs = endMs === null ? sMs + DAY_MS * 4 : Math.max(sMs, endMs);
      const groupName = groupField ? String(rec[groupField] ?? t('ganttGeneral')) : 'Tasks';
      if (!groupColorIdx.has(groupName)) {
        groupColorIdx.set(groupName, groupColorIdx.size);
      }
      const palette = BAR_PALETTE[(groupColorIdx.get(groupName) ?? idx) % BAR_PALETTE.length];
      const depsRaw = dependencyField ? rec[dependencyField] : undefined;
      const deps: string[] = Array.isArray(depsRaw)
        ? depsRaw.map(String)
        : typeof depsRaw === 'string' && depsRaw
          ? depsRaw.split(',').map((s) => s.trim())
          : [];
      const isMilestone = dated && (milestoneField ? Boolean(rec[milestoneField]) : sMs === eMs);

      return {
        row,
        id: String(row.id),
        title: String(rec[titleField] ?? row.id),
        groupName,
        owner: ownerField ? String(rec[ownerField] ?? '') : '',
        dated,
        startMs: sMs,
        endMs: eMs,
        progress: progressField ? Math.max(0, Math.min(100, Number(rec[progressField]) || 0)) : 100,
        palette,
        deps,
        isMilestone,
      };
    });
  }, [dataRows, startField, endField, titleField, groupField, ownerField, progressField, dependencyField, milestoneField, t]);

  // Build display list with phase summary rows when groupField is provided
  const displayItems = useMemo(() => {
    if (!groupField) return parsed.map((p) => ({ kind: 'task' as const, task: p }));
    const byGroup = new Map<string, typeof parsed>();
    for (const item of parsed) {
      const list = byGroup.get(item.groupName) ?? [];
      list.push(item);
      byGroup.set(item.groupName, list);
    }
    const out: Array<
      | {
          kind: 'phase';
          groupName: string;
          dated: boolean;
          startMs: number;
          endMs: number;
          progress: number;
          count: number;
          palette: (typeof BAR_PALETTE)[number];
        }
      | { kind: 'task'; task: (typeof parsed)[number] }
    > = [];

    for (const [groupName, items] of byGroup.entries()) {
      const datedItems = items.filter((i) => i.dated);
      const startMs = Math.min(...datedItems.map((i) => i.startMs));
      const endMs = Math.max(...datedItems.map((i) => i.endMs));
      const avgProg = Math.round(items.reduce((s, i) => s + i.progress, 0) / items.length);
      out.push({
        kind: 'phase',
        groupName,
        dated: datedItems.length > 0,
        startMs,
        endMs,
        progress: avgProg,
        count: items.length,
        palette: items[0].palette,
      });
      if (!collapsedGroups[groupName]) {
        for (const t of items) out.push({ kind: 'task', task: t });
      }
    }
    return out;
  }, [parsed, groupField, collapsedGroups]);

  const datedTasks = useMemo(() => parsed.filter((p) => p.dated), [parsed]);
  const minMs = (datedTasks.length ? Math.min(...datedTasks.map((p) => p.startMs)) : localToday()) - DAY_MS * 2;
  const maxMs = (datedTasks.length ? Math.max(...datedTasks.map((p) => p.endMs)) : localToday()) + DAY_MS * 3;
  const totalDays = Math.max(7, Math.ceil((maxMs - minMs) / DAY_MS));
  const pxPerDay = zoom === 'day' ? 34 : zoom === 'week' ? 20 : 11;
  const timelineW = totalDays * pxPerDay;
  const rowH = 40;
  const todayMs = Date.parse(todayDate);
  const todayX = !Number.isNaN(todayMs) ? ((todayMs - minMs) / DAY_MS) * pxPerDay : null;

  // Build day columns for header & weekend shading
  const days = useMemo(() => {
    const list: Array<{ date: Date; x: number; isWeekend: boolean; label: string }> = [];
    for (let i = 0; i < totalDays; i++) {
      const d = new Date(minMs + i * DAY_MS);
      const dow = d.getUTCDay();
      list.push({
        date: d,
        x: i * pxPerDay,
        isWeekend: dow === 0 || dow === 6,
        label: String(d.getUTCDate()),
      });
    }
    return list;
  }, [minMs, totalDays, pxPerDay]);

  // Map visible task IDs to their (rowIndex, xStart, xEnd) for SVG dependency arrows
  const taskCoords = useMemo(() => {
    const map = new Map<string, { rowIdx: number; x1: number; x2: number; y: number }>();
    displayItems.forEach((item, idx) => {
      if (item.kind !== 'task' || !item.task.dated) return;
      const x1 = ((item.task.startMs - minMs) / DAY_MS) * pxPerDay;
      const x2 = Math.max(x1 + 14, ((item.task.endMs - minMs) / DAY_MS) * pxPerDay);
      map.set(item.task.id, { rowIdx: idx, x1, x2, y: idx * rowH + rowH / 2 });
    });
    return map;
  }, [displayItems, minMs, pxPerDay]);

  // Identify critical path tasks (tasks with dependencies or ending latest)
  const latestEnd = Math.max(...datedTasks.map((p) => p.endMs));
  const criticalIds = useMemo(() => {
    const set = new Set<string>();
    for (const task of datedTasks) {
      if (task.endMs >= latestEnd - DAY_MS || task.deps.length > 0) {
        set.add(task.id);
        task.deps.forEach((d) => set.add(d));
      }
    }
    return set;
  }, [datedTasks, latestEnd]);

  const shiftByDays = (task: (typeof parsed)[number], deltaDays: number) => {
    if (!onShiftTask || deltaDays === 0) return;
    const nextStart = new Date(task.startMs + deltaDays * DAY_MS).toISOString().slice(0, 10);
    const nextEnd = new Date(task.endMs + deltaDays * DAY_MS).toISOString().slice(0, 10);
    onShiftTask(task.row.id, nextStart, nextEnd);
  };

  const handleBarDragStart = (e: React.MouseEvent, task: (typeof parsed)[number]) => {
    if (!onShiftTask || (e.target as HTMLElement).tagName === 'BUTTON') return;
    e.preventDefault();
    const startX = e.clientX;
    const onUp = (ev: MouseEvent) => {
      window.removeEventListener('mouseup', onUp);
      const deltaDays = Math.round((ev.clientX - startX) / pxPerDay);
      if (deltaDays !== 0) shiftByDays(task, deltaDays);
    };
    window.addEventListener('mouseup', onUp);
  };

  return (
    <div
      style={{
        border: '1px solid var(--cg-border, rgba(148,163,184,0.2))',
        borderRadius: 10,
        overflow: 'hidden',
        background: 'var(--cg-bg, #0c0f17)',
      }}
    >
      {/* Gantt Studio Toolbar */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          padding: '8px 12px',
          background: 'var(--cg-surface, #121724)',
          borderBottom: '1px solid var(--cg-border, rgba(148,163,184,0.16))',
          flexWrap: 'wrap',
          gap: 8,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12 }}>
          <strong style={{ color: 'var(--cg-text)' }}>{t('ganttScale')}</strong>
          {(['day', 'week', 'month'] as GanttZoom[]).map((z) => (
            <button
              key={z}
              type="button"
              className={`cg-btn ${zoom === z ? 'cg-btn-primary' : ''}`}
              onClick={() => setZoom(z)}
            >
              {t(z === 'day' ? 'ganttZoomDay' : z === 'week' ? 'ganttZoomWeek' : 'ganttZoomMonth')}
            </button>
          ))}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 11.5 }}>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={showCriticalPath}
              onChange={(e) => setShowCriticalPath(e.target.checked)}
            />
            <span>{t('ganttCritical')}</span>
          </label>
          <span style={{ color: 'var(--cg-danger, #f43f5e)', fontWeight: 600 }}>│ {t('ganttToday', { date: todayDate })}</span>
        </div>
      </div>

      {/* Synchronized Split-Pane: Left Task Table + Right Virtualized Timeline */}
      <div style={{ display: 'flex', maxHeight: 460, overflow: 'hidden' }}>
        {/* Left Task Spreadsheet Pane */}
        <div
          style={{
            width: 310,
            flexShrink: 0,
            borderRight: '2px solid var(--cg-border-strong, rgba(148,163,184,0.28))',
            background: 'var(--cg-surface, #121724)',
            overflowY: 'auto',
          }}
        >
          <div
            style={{
              height: 44,
              display: 'grid',
              gridTemplateColumns: '1fr 62px 54px',
              alignItems: 'center',
              padding: '0 10px',
              fontSize: 11.5,
              fontWeight: 700,
              background: 'var(--cg-header-bg, #141a29)',
              borderBottom: '1px solid var(--cg-border-strong)',
              position: 'sticky',
              top: 0,
              zIndex: 5,
            }}
          >
            <span>{t('ganttTaskPhase')}</span>
            <span style={{ textAlign: 'center' }}>{t('ganttOwner')}</span>
            <span style={{ textAlign: 'right' }}>{t('ganttDone')}</span>
          </div>

          {displayItems.map((item) => {
            if (item.kind === 'phase') {
              const isCollapsed = collapsedGroups[item.groupName];
              return (
                <div
                  key={`phase-${item.groupName}`}
                  role="button"
                  tabIndex={0}
                  aria-expanded={!isCollapsed}
                  onClick={() =>
                    setCollapsedGroups((prev) => ({
                      ...prev,
                      [item.groupName]: !prev[item.groupName],
                    }))
                  }
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setCollapsedGroups((prev) => ({
                        ...prev,
                        [item.groupName]: !prev[item.groupName],
                      }));
                    }
                  }}
                  style={{
                    height: rowH,
                    display: 'grid',
                    gridTemplateColumns: '1fr 62px 54px',
                    alignItems: 'center',
                    padding: '0 10px',
                    background: `${item.palette.solid}1a`,
                    borderBottom: '1px solid var(--cg-border)',
                    cursor: 'pointer',
                    fontWeight: 700,
                    fontSize: 12.5,
                  }}
                >
                  <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span style={{ color: item.palette.solid }}>{isCollapsed ? '▸' : '▾'}</span>
                    <span>{item.groupName}</span>
                    <span style={{ fontSize: 10.5, color: 'var(--cg-text-muted)' }}>
                      ({item.count})
                    </span>
                  </span>
                  <span />
                  <span style={{ textAlign: 'right', color: 'var(--cg-text-muted)' }}>
                    {item.progress}%
                  </span>
                </div>
              );
            }

            const { task } = item;
            return (
              <div
                key={task.id}
                style={{
                  height: rowH,
                  display: 'grid',
                  gridTemplateColumns: '1fr 62px 54px',
                  alignItems: 'center',
                  padding: '0 10px 0 22px',
                  borderBottom: '1px solid var(--cg-border)',
                  fontSize: 12,
                }}
              >
                <span
                  style={{
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                  }}
                  title={task.title}
                >
                  {task.isMilestone && (
                    <span style={{ color: 'var(--cg-warning, #f59e0b)', fontSize: 11 }} title={t('ganttMilestone')}>
                      ◆
                    </span>
                  )}
                  <span>{task.title}</span>
                  {!task.dated && (
                    <span className="cg-badge" style={{ fontSize: 10 }}>
                      {t('ganttNoDates')}
                    </span>
                  )}
                </span>
                <span style={{ textAlign: 'center' }}>
                  {task.owner && (
                    <span
                      style={{
                        display: 'inline-block',
                        padding: '2px 6px',
                        borderRadius: 999,
                        fontSize: 10.5,
                        background: task.palette.soft,
                        color: CHIP_TEXT,
                      }}
                    >
                      {initials(task.owner)}
                    </span>
                  )}
                </span>
                <span style={{ textAlign: 'right', color: 'var(--cg-text-muted)', fontVariantNumeric: 'tabular-nums' }}>
                  {task.progress}%
                </span>
              </div>
            );
          })}
        </div>

        {/* Right Timeline Canvas */}
        <div style={{ flex: 1, overflow: 'auto', position: 'relative' }}>
          <div style={{ width: timelineW, minWidth: '100%', position: 'relative' }}>
            {/* Date Header */}
            <div
              style={{
                height: 44,
                position: 'sticky',
                top: 0,
                zIndex: 6,
                background: 'var(--cg-header-bg, #141a29)',
                borderBottom: '1px solid var(--cg-border-strong)',
                display: 'flex',
              }}
            >
              {days.map((d, i) => (
                <div
                  key={i}
                  style={{
                    width: pxPerDay,
                    flexShrink: 0,
                    borderRight: '1px solid var(--cg-border)',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontSize: 10.5,
                    color: d.isWeekend ? 'var(--cg-text-muted)' : 'var(--cg-text)',
                    background: d.isWeekend ? 'rgba(148, 163, 184, 0.08)' : 'transparent',
                  }}
                >
                  {zoom === 'day' && (
                    <span style={{ fontSize: 9, opacity: 0.65 }}>
                      {dayNames[d.date.getUTCDay()]}
                    </span>
                  )}
                  {(zoom === 'day' || d.date.getUTCDay() === weekFirst || d.date.getUTCDate() === 1) && (
                    <strong>{d.label}</strong>
                  )}
                </div>
              ))}
            </div>

            {/* Grid Background + Weekend Columns + Bars + Dependency SVG */}
            <div style={{ position: 'relative', height: displayItems.length * rowH }}>
              {/* Weekend vertical shading */}
              {days.map(
                (d, i) =>
                  d.isWeekend && (
                    <div
                      key={`wk-${i}`}
                      style={{
                        position: 'absolute',
                        left: d.x,
                        top: 0,
                        bottom: 0,
                        width: pxPerDay,
                        background: 'rgba(148, 163, 184, 0.055)',
                        pointerEvents: 'none',
                      }}
                    />
                  )
              )}

              {/* Today Marker Line */}
              {todayX !== null && todayX >= 0 && todayX <= timelineW && (
                <div
                  style={{
                    position: 'absolute',
                    left: todayX,
                    top: 0,
                    bottom: 0,
                    width: 2,
                    background: '#f43f5e',
                    boxShadow: '0 0 10px rgba(244, 63, 94, 0.7)',
                    zIndex: 4,
                    pointerEvents: 'none',
                  }}
                />
              )}

              {/* SVG Dependency Connectors */}
              <svg
                width={timelineW}
                height={displayItems.length * rowH}
                style={{ position: 'absolute', inset: 0, pointerEvents: 'none', zIndex: 3 }}
              >
                <defs>
                  <marker
                    id="cg-arrow"
                    markerWidth="7"
                    markerHeight="7"
                    refX="6"
                    refY="3.5"
                    orient="auto"
                  >
                    <path d="M0,0 L7,3.5 L0,7 Z" fill="#f59e0b" />
                  </marker>
                </defs>
                {displayItems.map((item) => {
                  if (item.kind !== 'task') return null;
                  const to = taskCoords.get(item.task.id);
                  if (!to) return null;
                  return item.task.deps.map((depId) => {
                    const from = taskCoords.get(depId);
                    if (!from) return null;
                    const midX = Math.max(from.x2 + 10, to.x1 - 10);
                    const path = `M ${from.x2} ${from.y} L ${midX} ${from.y} L ${midX} ${to.y} L ${to.x1 - 2} ${to.y}`;
                    return (
                      <path
                        key={`${depId}->${item.task.id}`}
                        d={path}
                        fill="none"
                        stroke={showCriticalPath ? '#f59e0b' : 'rgba(148,163,184,0.45)'}
                        strokeWidth={showCriticalPath ? 1.8 : 1.2}
                        markerEnd="url(#cg-arrow)"
                      />
                    );
                  });
                })}
              </svg>

              {/* Task & Phase Bars */}
              {displayItems.map((item, idx) => {
                const top = idx * rowH;

                if (item.kind === 'phase' && !item.dated) return null;

                if (item.kind === 'phase') {
                  const left = ((item.startMs - minMs) / DAY_MS) * pxPerDay;
                  const width = Math.max(20, ((item.endMs - item.startMs) / DAY_MS) * pxPerDay);
                  return (
                    <div
                      key={`bar-phase-${item.groupName}`}
                      style={{
                        position: 'absolute',
                        top,
                        left: 0,
                        right: 0,
                        height: rowH,
                        borderBottom: '1px solid var(--cg-border)',
                      }}
                    >
                      <div
                        style={{
                          position: 'absolute',
                          left,
                          width,
                          top: 14,
                          height: 10,
                          borderRadius: 999,
                          background: item.palette.soft,
                          border: `1.5px solid ${item.palette.solid}`,
                        }}
                      >
                        <div
                          style={{
                            width: `${item.progress}%`,
                            height: '100%',
                            background: item.palette.solid,
                            borderRadius: 999,
                          }}
                        />
                      </div>
                    </div>
                  );
                }

                const { task } = item;
                if (!task.dated) {
                  return (
                    <div
                      key={`bar-${task.id}`}
                      style={{
                        position: 'absolute',
                        top,
                        left: 0,
                        right: 0,
                        height: rowH,
                        borderBottom: '1px solid var(--cg-border)',
                        display: 'flex',
                        alignItems: 'center',
                        paddingInlineStart: 10,
                        fontSize: 11,
                        fontStyle: 'italic',
                        color: 'var(--cg-text-muted, #94a3b8)',
                      }}
                    >
                      {t('ganttNoDates')}
                    </div>
                  );
                }
                const left = ((task.startMs - minMs) / DAY_MS) * pxPerDay;
                const width = Math.max(18, ((task.endMs - task.startMs) / DAY_MS) * pxPerDay);
                const durationDays = Math.max(1, Math.round((task.endMs - task.startMs) / DAY_MS));
                const isCritical = showCriticalPath && criticalIds.has(task.id);

                return (
                  <div
                    key={`bar-${task.id}`}
                    style={{
                      position: 'absolute',
                      top,
                      left: 0,
                      right: 0,
                      height: rowH,
                      borderBottom: '1px solid var(--cg-border)',
                    }}
                  >
                    {task.isMilestone ? (
                      <div
                        title={`${t('ganttMilestone')}: ${task.title}`}
                        style={{
                          position: 'absolute',
                          left: left - 8,
                          top: 11,
                          width: 16,
                          height: 16,
                          transform: 'rotate(45deg)',
                          background: 'linear-gradient(135deg, #fbbf24, #f97316)',
                          border: '2px solid #fff',
                          boxShadow: '0 0 12px rgba(245, 158, 11, 0.7)',
                          zIndex: 5,
                        }}
                      />
                    ) : (
                      <div
                        title={t('ganttBarTitle', { title: task.title, days: t('ganttDays', { n: durationDays }), pct: task.progress })}
                        onMouseDown={(e) => handleBarDragStart(e, task)}
                        style={{
                          position: 'absolute',
                          left,
                          width,
                          top: 7,
                          height: 26,
                          borderRadius: 7,
                          cursor: onShiftTask ? 'grab' : 'default',
                          background: task.palette.soft,
                          border: `1.5px solid ${isCritical ? '#f59e0b' : task.palette.solid}`,
                          boxShadow: isCritical
                            ? '0 0 14px rgba(245, 158, 11, 0.4)'
                            : `0 4px 12px ${task.palette.glow}`,
                          overflow: 'hidden',
                          display: 'flex',
                          alignItems: 'center',
                          zIndex: 4,
                        }}
                      >
                        <div
                          style={{
                            position: 'absolute',
                            inset: 0,
                            width: `${task.progress}%`,
                            background: `linear-gradient(90deg, ${task.palette.solid}, ${task.palette.solid}cc)`,
                          }}
                        />
                        <div
                          style={{
                            position: 'relative',
                            zIndex: 2,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            width: '100%',
                            padding: '0 7px',
                            fontSize: 11,
                            fontWeight: 600,
                            color: CHIP_TEXT,
                            textShadow: '0 1px 2px rgba(0,0,0,0.45)',
                          }}
                        >
                          <span
                            style={{
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                              background: CHIP_BG,
                              borderRadius: 4,
                              padding: '0 5px',
                            }}
                          >
                            {task.title} ({t('ganttDays', { n: durationDays })})
                          </span>
                          {onShiftTask && width > 85 && (
                            <span style={{ display: 'inline-flex', gap: 2 }}>
                              <button
                                type="button"
                                onClick={() => shiftByDays(task, -1)}
                                title={t('ganttShiftEarlier')}
                                aria-label={t('ganttShiftEarlier')}
                                style={{
                                  background: CHIP_BG,
                                  border: 'none',
                                  color: CHIP_TEXT,
                                  borderRadius: 3,
                                  cursor: 'pointer',
                                  fontSize: 10,
                                  padding: '0 4px',
                                }}
                              >
                                ‹
                              </button>
                              <button
                                type="button"
                                onClick={() => shiftByDays(task, 1)}
                                title={t('ganttShiftLater')}
                                aria-label={t('ganttShiftLater')}
                                style={{
                                  background: CHIP_BG,
                                  border: 'none',
                                  color: CHIP_TEXT,
                                  borderRadius: 3,
                                  cursor: 'pointer',
                                  fontSize: 10,
                                  padding: '0 4px',
                                }}
                              >
                                ›
                              </button>
                            </span>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// ==================== STUDIO CALENDAR / SCHEDULER VIEW ====================

export interface CalendarViewProps<T = Record<string, unknown>> extends ViewLocaleProps {
  rows: GridRow<T>[];
  titleField: ColumnKey;
  dateField: ColumnKey;
  year: number;
  month: number; // 0-indexed (0 = Jan)
  /** First day of the week, 0 (Sunday) to 6. Default from `locale`, else Sunday. */
  weekStart?: number;
}

export function CalendarView<T = Record<string, unknown>>({
  rows,
  titleField,
  dateField,
  year,
  month,
  locale,
  localeText,
  weekStart,
}: CalendarViewProps<T>) {
  const t = useMemo(() => createTranslator(localeText), [localeText]);
  const first = resolveWeekStart(locale, weekStart) ?? 0;
  const names = weekdayNames(locale);
  const [curYear, setCurYear] = useState(year);
  const [curMonth, setCurMonth] = useState(month);

  const firstDay = (new Date(Date.UTC(curYear, curMonth, 1)).getUTCDay() - first + 7) % 7;
  const daysInMonth = new Date(Date.UTC(curYear, curMonth + 1, 0)).getUTCDate();
  const dataRows = rows.filter((r) => !r.kind || r.kind === 'data');

  const eventsByDay = new Map<number, Array<{ title: string; color: string }>>();
  const undated: string[] = [];
  dataRows.forEach((row, idx) => {
    const rec = row.data as Record<string, unknown>;
    const ms = toWallClockMs(rec[dateField]);
    const d = new Date(ms ?? NaN);
    if (ms === null) {
      undated.push(String(rec[titleField] ?? row.id));
    } else if (d.getUTCFullYear() === curYear && d.getUTCMonth() === curMonth) {
      const day = d.getUTCDate();
      const list = eventsByDay.get(day) ?? [];
      list.push({
        title: String(rec[titleField] ?? row.id),
        color: BAR_PALETTE[idx % BAR_PALETTE.length].solid,
      });
      eventsByDay.set(day, list);
    }
  });

  const cells: Array<number | null> = [
    ...Array.from({ length: firstDay }, () => null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ];

  const monthName = new Date(Date.UTC(curYear, curMonth, 1)).toLocaleString(safeLocale(locale) ?? 'en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });

  const stepMonth = (delta: number) => {
    const d = new Date(Date.UTC(curYear, curMonth + delta, 1));
    setCurYear(d.getUTCFullYear());
    setCurMonth(d.getUTCMonth());
  };

  return (
    <div style={{ padding: 12 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
        <strong style={{ fontSize: 15 }}>{monthName}</strong>
        <div style={{ display: 'flex', gap: 6 }}>
          <button type="button" className="cg-btn" onClick={() => stepMonth(-1)}>
            ‹ {t('calPrev')}
          </button>
          <button type="button" className="cg-btn" onClick={() => stepMonth(1)}>
            {t('calNext')} ›
          </button>
        </div>
      </div>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(7, 1fr)',
          gap: 6,
          marginBottom: 6,
          fontSize: 11.5,
          fontWeight: 600,
          color: 'var(--cg-text-muted, #94a3b8)',
          textAlign: 'center',
        }}
      >
        {Array.from({ length: 7 }, (_, i) => names[(first + i) % 7]).map((d, i) => (
          <div key={i}>{d}</div>
        ))}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 6 }}>
        {cells.map((day, idx) => (
          <div
            key={idx}
            style={{
              minHeight: 82,
              padding: 7,
              borderRadius: 8,
              background: day ? 'var(--cg-surface, #121724)' : 'transparent',
              border: day ? '1px solid var(--cg-border, rgba(148,163,184,0.16))' : 'none',
            }}
          >
            {day && (
              <>
                <div style={{ fontSize: 11.5, fontWeight: 700, marginBottom: 5 }}>{day}</div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  {(eventsByDay.get(day) ?? []).map((ev, i) => (
                    <div
                      key={i}
                      style={{
                        fontSize: 10.5,
                        padding: '3px 6px',
                        borderRadius: 5,
                        background: `${ev.color}2b`,
                        borderLeft: `3px solid ${ev.color}`,
                        color: 'var(--cg-text, #f8fafc)',
                        fontWeight: 500,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {ev.title}
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        ))}
      </div>
      {undated.length > 0 && (
        <div style={{ marginTop: 12 }}>
          <div style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--cg-text-muted, #94a3b8)', marginBottom: 4 }}>
            {t('calUndated')}
          </div>
          <ul style={{ margin: 0, paddingInlineStart: 18, fontSize: 11.5, color: 'var(--cg-text, #f8fafc)' }}>
            {undated.map((title, i) => (
              <li key={i}>{title}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

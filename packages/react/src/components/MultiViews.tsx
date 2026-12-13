'use client';

import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  addWorkingMinutes,
  baselineVariance,
  hasWorkHours,
  isWorkingDay,
  parseLinks,
  parseResources,
  snapToWorkingTime,
  toWallClockMs,
  workingMinutesBetween,
  workingMinutesPerDay,
  type ColumnKey,
  type GridRow,
  type ResourceAssignment,
  type RowId,
  type WorkCalendar,
} from '@cobalt-grid/core';
import type { CalendarTimeGridProps } from './CalendarTimeGrid.js';
import { endMoment, planGantt, type ScheduleChange } from './ganttPlan.js';
import { planOccurrenceChange, planOccurrenceDelete, ScopeDialog, type OccurrenceRef, type OccurrenceScope, type SeriesAction, type SeriesFields } from './recurringEdit.js';
import { DAY_MS as CAL_DAY, formatLike, hasTime, occurrencesIn, wallToLocalText, type Occurrence } from './calendarTime.js';
import { addLocaleText, createTranslator, type LocalePack, type LocaleCode, type Translate, useLocaleText } from './grid/locale.js';
import { LAZY_LOCALE_TEXT } from './grid/localeLazy.js';
import { ItemEditor, type EditorField } from './ItemEditor.js';

// These components show strings the grid itself does not, so they bring them
addLocaleText(LAZY_LOCALE_TEXT);

const DAY_MS = 86_400_000;

export type { ScheduleChange } from './ganttPlan.js';

// The resource load loads when a Gantt asks for it
const GanttResources = lazy(() => import('./GanttResources.js'));
// So does the day and week calendar
const CalendarTimeGrid = lazy(() => import('./CalendarTimeGrid.js')) as unknown as <U>(props: CalendarTimeGridProps<U>) => React.ReactElement;

/** Props the three views share for text and locale. */
export interface ViewLocaleProps {
  /** BCP 47 locale for month and weekday names, such as `'de-DE'`. Without it the names are English. */
  locale?: string;
  /** Overrides for the view's own text. */
  localeText?: LocalePack | LocaleCode;
}

/**
 * Props the three views share for changing items. A view does not change your data: it says what the
 * user asked for, and you update `rows`. Leave a prop out and the user cannot do that.
 */
export interface ViewEditProps {
  /**
   * The user changed an item. `changes` holds the fields that differ. A `Date` or
   * ISO date comes back in the form it had, so a time of day is kept. Another form of date comes back
   * as `YYYY-MM-DD`. A field the user emptied is `null`.
   */
  onEditItem?: (rowId: RowId, changes: Record<string, unknown>) => void;
  /** The user added an item. `values` holds the fields they filled in. You give it an id. */
  onCreateItem?: (values: Record<string, unknown>) => void;
  /** The user deleted an item, and confirmed it. */
  onDeleteItem?: (rowId: RowId) => void;
  /** Labels for the edit box, by field. Without one the field's name is used, as `Start date` for `startDate`. */
  fieldLabels?: Record<string, string>;
}

type Rec = Record<string, unknown>;

function labelFor(field: string, labels: Record<string, string> | undefined): string {
  if (labels?.[field]) return labels[field];
  const words = field.replace(/[_-]+/g, ' ').replace(/([a-z0-9])([A-Z])/g, '$1 $2').trim().toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** The day a value falls on, as milliseconds. Null when it is not a date. */
function dayOf(value: unknown): number | null {
  const ms = toWallClockMs(value);
  return ms === null ? null : Math.floor(ms / DAY_MS) * DAY_MS;
}

function isoDay(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/** A date some days later, in the form it was given, so its time of day is kept. */
function moveDate(value: unknown, days: number): unknown {
  if (value instanceof Date) {
    if (value.getTime() % DAY_MS === 0) return new Date(value.getTime() + days * DAY_MS);
    const d = new Date(value);
    d.setDate(d.getDate() + days);
    return d;
  }
  const text = String(value).trim();
  const iso = /^(\d{4}-\d{2}-\d{2})([T ].*)?$/.exec(text);
  if (iso) return isoDay(Date.parse(iso[1]) + days * DAY_MS) + (iso[2] ?? '');
  const day = dayOf(value);
  return day === null ? value : isoDay(day + days * DAY_MS);
}

type FieldSpec = { field: ColumnKey | undefined; type: EditorField['type']; required?: boolean; options?: EditorField['options'] };

function editorFields(specs: FieldSpec[], rec: Rec, labels: Record<string, string> | undefined): EditorField[] {
  return specs.flatMap(({ field, ...rest }) => {
    if (!field) return [];
    const raw = rec[field];
    let value = raw === null || raw === undefined ? '' : String(raw);
    if (rest.type === 'date') {
      const day = dayOf(raw);
      value = day === null ? '' : isoDay(day);
    } else if (rest.type === 'datetime-local') {
      const ms = toWallClockMs(raw);
      value = ms === null ? '' : wallToLocalText(ms);
    }
    return [{ key: field, label: labelFor(field, labels), value, ...rest }];
  });
}

/** What an editor's text means, for the fields that differ from what it opened with. */
function editorChanges(fields: EditorField[], text: Record<string, string>, rec: Rec): Rec {
  const out: Rec = {};
  for (const f of fields) {
    if (text[f.key] === f.value) continue;
    const now = f.type === 'text' ? text[f.key].trim() : text[f.key];
    if (now === '') out[f.key] = null;
    else if (f.type === 'number') out[f.key] = Math.max(0, Math.min(100, Number(now) || 0));
    else if (f.type === 'datetime-local') out[f.key] = formatLike(rec[f.key] ?? now, Date.parse(`${now}Z`));
    else if (f.type === 'date' && f.value) out[f.key] = moveDate(rec[f.key], Math.round((Date.parse(now) - Date.parse(f.value)) / DAY_MS));
    else out[f.key] = now;
  }
  return out;
}

/** Which item the edit box is open on. No row means a new item, with the values it starts from. */
type EditTarget<T> = { row: GridRow<T>; occ?: OccurrenceRef } | { row?: undefined; occ?: undefined; values: Rec };

interface ViewEditorProps<T> extends ViewEditProps {
  target: EditTarget<T> | null;
  specs: FieldSpec[];
  range?: [string, string];
  t: Translate;
  onClose: () => void;
  /** Deletes a repeating event from an occurrence, which may ask which ones. */
  onDeleteOccurrence?: (row: GridRow<T>, occ: OccurrenceRef) => void;
}

function ViewEditor<T>({ target, specs, range, t, onClose, onEditItem, onCreateItem, onDeleteItem, onDeleteOccurrence, fieldLabels }: ViewEditorProps<T>) {
  if (!target) return null;
  const row = target.row;
  const rec = row ? (row.data as Rec) : target.values;
  const fields = editorFields(specs, rec, fieldLabels);
  return (
    <ItemEditor
      key={row ? `edit-${String(row.id)}` : 'new'}
      heading={t(row ? 'itemEdit' : 'itemAdd')}
      fields={fields}
      range={range}
      t={t}
      onClose={onClose}
      onSave={row && !onEditItem ? undefined : (text) => {
        onClose();
        if (row) {
          const changes = editorChanges(fields, text, rec);
          if (Object.keys(changes).length > 0) onEditItem?.(row.id, changes);
          return;
        }
        // Everything filled in, with what the item started from
        const typed = editorChanges(fields.map((f) => ({ ...f, value: '' })), text, {});
        onCreateItem?.(Object.fromEntries(Object.entries(typed).filter(([, v]) => v !== null)));
      }}
      onDelete={
        row && onDeleteItem
          ? () => {
              onClose();
              if (target.occ && onDeleteOccurrence) onDeleteOccurrence(row, target.occ);
              else onDeleteItem(row.id);
            }
          : undefined
      }
    />
  );
}

/** The step an arrow key takes along a row, which is mirrored in right-to-left text. */
function arrowStep(e: React.KeyboardEvent): number {
  const rtl = e.currentTarget instanceof HTMLElement && getComputedStyle(e.currentTarget).direction === 'rtl';
  return (e.key === 'ArrowRight' ? 1 : -1) * (rtl ? -1 : 1);
}

/** After a move by keyboard the item is drawn somewhere else, so focus is put back on it. */
function useRefocus(root: React.RefObject<HTMLElement | null>): (rowId: RowId) => void {
  const wanted = useRef<string | null>(null);
  useEffect(() => {
    if (wanted.current === null) return;
    const active = document.activeElement;
    if (active instanceof HTMLElement && active !== document.body && active.dataset.itemId !== wanted.current) {
      // The user has gone somewhere else meanwhile
      wanted.current = null;
      return;
    }
    const items = root.current?.querySelectorAll<HTMLElement>('[data-item-id][tabindex="0"]') ?? [];
    const el = Array.from(items).find((i) => i.dataset.itemId === wanted.current);
    if (!el) return;
    wanted.current = null;
    el.focus();
  });
  return (rowId) => {
    wanted.current = String(rowId);
  };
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

export interface KanbanViewProps<T = Record<string, unknown>> extends ViewLocaleProps, ViewEditProps {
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
  onEditItem,
  onCreateItem,
  onDeleteItem,
  fieldLabels,
  localeText,
}: KanbanViewProps<T>) {
  const pack = useLocaleText(localeText);
  const t = useMemo(() => createTranslator(pack), [pack]);
  const [dragRowId, setDragRowId] = useState<RowId | null>(null);
  const [overLane, setOverLane] = useState<string | null>(null);
  const [editing, setEditing] = useState<EditTarget<T> | null>(null);
  const canOpen = Boolean(onEditItem || onDeleteItem);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const refocus = useRefocus(rootRef);
  const dataRows = rows.filter((r) => !r.kind || r.kind === 'data');

  // Lanes in the prop set the order. Any other lane value in the data is appended so no card is hidden.
  const discoveredLanes = Array.from(
    new Set([
      ...(lanes ?? []),
      ...dataRows.map((r) => String((r.data as Record<string, unknown>)[laneField] ?? 'Unassigned')),
    ])
  );

  /** A lane chosen in the edit box as the data holds it, which need not be text */
  const withLane = (values: Rec): Rec => {
    if (typeof values[laneField] !== 'string') return values;
    const held = dataRows.map((r) => (r.data as Rec)[laneField]).find((v) => String(v) === values[laneField]);
    return { ...values, [laneField]: held ?? values[laneField] };
  };
  const laneName = (lane: string) => (lane === 'Unassigned' ? t('kanbanUnassigned') : lane);

  return (
    <>
    <div
      ref={rootRef}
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
                <strong style={{ fontSize: 13 }}>{laneName(lane)}</strong>
              </div>
              <span
                className="cg-badge"
                style={{ background: `${accent}26`, color: accent, fontWeight: 700 }}
              >
                {cards.length}
              </span>
              {onCreateItem && (
                <button
                  type="button"
                  className="cg-btn cg-btn-icon"
                  title={t('itemAdd')}
                  aria-label={`${t('itemAdd')}: ${laneName(lane)}`}
                  onClick={() => setEditing({ values: lane === 'Unassigned' ? {} : { [laneField]: lane } })}
                >
                  +
                </button>
              )}
            </div>

            {cards.map((row) => {
              const rec = row.data as Record<string, unknown>;
              const owner = subtitleField ? String(rec[subtitleField] ?? '') : '';
              const pct = progressField ? Math.max(0, Math.min(100, Number(rec[progressField]) || 0)) : null;
              return (
                <div
                  key={String(row.id)}
                  draggable
                  data-item-id={String(row.id)}
                  {...(canOpen
                    ? {
                        role: 'button',
                        tabIndex: 0,
                        onClick: () => setEditing({ row }),
                        onKeyDown: (e: React.KeyboardEvent) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setEditing({ row });
                          } else if (e.altKey && onMoveCard && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
                            e.preventDefault();
                            const next = discoveredLanes[laneIdx + arrowStep(e)];
                            if (next === undefined) return;
                            refocus(row.id);
                            onMoveCard(row.id, next);
                          }
                        },
                      }
                    : null)}
                  onDragStart={(e) => {
                    setDragRowId(row.id);
                    e.dataTransfer?.setData('text/plain', String(rec[titleField] ?? row.id));
                  }}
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
    <ViewEditor<T>
      target={editing}
      t={t}
      onClose={() => setEditing(null)}
      specs={[
        { field: titleField, type: 'text', required: true },
        { field: laneField, type: 'select', options: discoveredLanes.map((l) => ({ value: l === 'Unassigned' ? '' : l, label: laneName(l) })) },
        { field: subtitleField, type: 'text' },
        { field: badgeField, type: 'text' },
        { field: progressField, type: 'number' },
      ]}
      onEditItem={onEditItem && ((id, changes) => onEditItem(id, withLane(changes)))}
      onCreateItem={onCreateItem && ((values) => onCreateItem(withLane(values)))}
      onDeleteItem={onDeleteItem}
      fieldLabels={fieldLabels}
    />
    </>
  );
}

// ==================== STUDIO GANTT TIMELINE VIEW ====================

export type GanttZoom = 'day' | 'week' | 'month';

export interface GanttViewProps<T = Record<string, unknown>> extends ViewLocaleProps, ViewEditProps {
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
  /** Which days are worked. Without it the weekends are only shaded, and no duration counts working days. */
  calendar?: WorkCalendar;
  /**
   * Plan the dates from the links: a task with predecessors starts as soon as they allow, on a working
   * day, and the critical path is worked out. The view draws the plan and does not change your rows.
   */
  autoSchedule?: boolean;
  /** Holds the constraint of a task: `asap`, `snet`, `fnet`, `snlt`, `fnlt`, `mso` or `mfo`. Used with `autoSchedule`. */
  constraintField?: ColumnKey;
  /** Holds the date a constraint refers to. */
  constraintDateField?: ColumnKey;
  /** Holds the planned start the task had when the baseline was set. Drawn as a thin bar under the task. */
  baselineStartField?: ColumnKey;
  /** Holds the planned end the task had when the baseline was set. */
  baselineEndField?: ColumnKey;
  /** Holds the people or things a task needs: `Ann, Bob:50%`, or an array. Used by `showResourceLoad`. */
  resourceField?: ColumnKey;
  /** Draw the load of each resource, a day at a time, below the timeline. */
  showResourceLoad?: boolean;
  /** Called when the user applies the plan, with the tasks whose dates differ from the rows. Shows the button only when given. */
  onSchedule?: (changes: ScheduleChange[]) => void;
}

/** What a repeating event's occurrence is, for writing a change to part of its series. */
function occRef<T>(o: Occurrence<T>): OccurrenceRef {
  return { startMs: o.startMs, allDay: o.allDay, rowStartMs: o.rowStartMs, rowEndMs: o.rowEndMs };
}

function signed(n: number): string {
  return n > 0 ? `+${n}` : String(n);
}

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
  const pack = useLocaleText(props.localeText);
  const t = useMemo(() => createTranslator(pack), [pack]);
  const [editing, setEditing] = useState<EditTarget<T> | null>(null);
  const hasData = props.rows.some((r) => !r.kind || r.kind === 'data');
  const groups = props.groupField
    ? Array.from(new Set(props.rows.map((r) => (r.data as Rec | undefined)?.[props.groupField as string]).filter(Boolean).map(String)))
    : [];
  const add = props.onCreateItem && (
    <button
      type="button"
      className="cg-btn"
      onClick={() => setEditing({ values: { [props.startField]: isoDay(localToday()), [props.endField]: isoDay(localToday() + 4 * DAY_MS) } })}
    >
      + {t('itemAdd')}
    </button>
  );
  return (
    <>
      {hasData ? (
        <GanttTimeline {...props} addButton={add} onOpen={props.onEditItem || props.onDeleteItem ? (row) => setEditing({ row }) : undefined} />
      ) : (
        <div style={{ padding: 20, color: 'var(--cg-text-muted, #94a3b8)', fontSize: 13 }}>
          {t('ganttEmpty')} {add}
        </div>
      )}
      <ViewEditor<T>
        target={editing}
        t={t}
        onClose={() => setEditing(null)}
        range={[props.startField, props.endField]}
        specs={[
          { field: props.titleField, type: 'text', required: true },
          { field: props.startField, type: 'date' },
          { field: props.endField, type: 'date' },
          { field: props.groupField, type: 'text', options: groups.map((g) => ({ value: g, label: g })) },
          { field: props.ownerField, type: 'text' },
          { field: props.progressField, type: 'number' },
        ]}
        onEditItem={props.onEditItem}
        onCreateItem={props.onCreateItem}
        onDeleteItem={props.onDeleteItem}
        fieldLabels={props.fieldLabels}
      />
    </>
  );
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
  calendar,
  autoSchedule,
  constraintField,
  constraintDateField,
  baselineStartField,
  baselineEndField,
  resourceField,
  showResourceLoad,
  onSchedule,
  locale,
  localeText,
  weekStart,
  addButton,
  onOpen,
}: GanttViewProps<T> & { addButton?: React.ReactNode; onOpen?: (row: GridRow<T>) => void }) {
  const pack = useLocaleText(localeText);
  const t = useMemo(() => createTranslator(pack), [pack]);
  const weekFirst = resolveWeekStart(locale, weekStart) ?? 1;
  const dayNames = useMemo(
    () => (safeLocale(locale) ? weekdayNames(locale).map((n) => n.slice(0, 2)) : ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa']),
    [locale]
  );
  const [zoom, setZoom] = useState<GanttZoom>('day');
  const [showCriticalPath, setShowCriticalPath] = useState(true);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});

  const dataRows = useMemo(() => rows.filter((r) => !r.kind || r.kind === 'data'), [rows]);

  const plan = useMemo(
    () =>
      autoSchedule
        ? planGantt(dataRows, { startField, endField, dependencyField, milestoneField, constraintField, constraintDateField }, calendar)
        : null,
    [autoSchedule, dataRows, startField, endField, dependencyField, milestoneField, constraintField, constraintDateField, calendar]
  );
  const planned = plan?.result ?? null;
  const timedPlan = plan?.timed ?? null;
  const hoursMode = hasWorkHours(calendar);

  const parsed = useMemo(() => {
    const groupColorIdx = new Map<string, number>();
    const known = new Set(dataRows.map((r) => String(r.id)));
    return dataRows.map((row, idx) => {
      const rec = row.data as Record<string, unknown>;
      const sched = planned?.byId.get(String(row.id));
      const timed = timedPlan?.byId.get(String(row.id));
      const rawStart = toWallClockMs(rec[startField]);
      const rawEnd = toWallClockMs(rec[endField]);
      // With working hours a bar starts when work next starts and ends when it last stops
      const startMs = timed
        ? timed.start
        : sched
          ? sched.start * DAY_MS
          : hoursMode && rawStart !== null
            ? snapToWorkingTime(rawStart, 'forward', calendar)
            : rawStart;
      // A planned task covers its last day, so its bar ends at the end of that day
      const endMs = timed
        ? timed.finish
        : sched
          ? (sched.duration === 0 ? sched.start : sched.finish + 1) * DAY_MS
          : hoursMode && rawEnd !== null
            ? snapToWorkingTime(endMoment(rawEnd), 'back', calendar)
            : rawEnd;
      // A row with no readable start has no place on the timeline, so it gets no bar
      const dated = startMs !== null;
      const sMs = startMs === null ? 0 : startMs;
      const eMs = endMs === null ? sMs + DAY_MS * 4 : Math.max(sMs, endMs);
      const groupName = groupField ? String(rec[groupField] ?? t('ganttGeneral')) : 'Tasks';
      if (!groupColorIdx.has(groupName)) {
        groupColorIdx.set(groupName, groupColorIdx.size);
      }
      const palette = BAR_PALETTE[(groupColorIdx.get(groupName) ?? idx) % BAR_PALETTE.length];
      const links = dependencyField ? parseLinks(rec[dependencyField], known) : [];
      const deps = links.map((l) => l.id);
      const isMilestone = dated && (milestoneField ? Boolean(rec[milestoneField]) : sched || timed ? false : sMs === eMs);
      const lastMs = sched ? sched.finish * DAY_MS : eMs;
      const bStart = baselineStartField ? toWallClockMs(rec[baselineStartField]) : null;
      const bEnd = baselineEndField ? toWallClockMs(rec[baselineEndField]) : null;
      const baseline =
        dated && bStart !== null
          ? hoursMode
            ? { startMs: snapToWorkingTime(bStart, 'forward', calendar), endMs: snapToWorkingTime(endMoment(bEnd ?? bStart), 'back', calendar) }
            : { startMs: Math.floor(bStart / DAY_MS) * DAY_MS, endMs: (sched ? Math.floor((bEnd ?? bStart) / DAY_MS) + 1 : Math.floor((bEnd ?? bStart) / DAY_MS)) * DAY_MS }
          : null;
      const variance = baseline
        ? baselineVariance(
            { start: baseline.startMs / DAY_MS, finish: Math.max(baseline.startMs, baseline.endMs - (sched ? DAY_MS : 0)) / DAY_MS },
            { start: sMs / DAY_MS, finish: Math.max(sMs, lastMs) / DAY_MS },
            calendar
          )
        : null;
      const resources = resourceField ? parseResources(rec[resourceField]) : [];

      return {
        row,
        id: String(row.id),
        title: String(rec[titleField] ?? row.id),
        groupName,
        owner: ownerField ? String(rec[ownerField] ?? '') : '',
        dated,
        startMs: sMs,
        endMs: eMs,
        lastMs,
        baseline,
        variance,
        resources,
        critical: sched?.critical ?? timed?.critical ?? false,
        conflict: plan?.conflicts.some((c) => c.id === String(row.id)) ?? false,
        progress: progressField ? Math.max(0, Math.min(100, Number(rec[progressField]) || 0)) : 100,
        palette,
        deps,
        links,
        isMilestone,
      };
    });
  }, [dataRows, planned, timedPlan, hoursMode, plan, startField, endField, titleField, groupField, ownerField, progressField, dependencyField, milestoneField, baselineStartField, baselineEndField, resourceField, calendar, t]);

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
  const firstMs = (datedTasks.length ? Math.min(...datedTasks.map((p) => p.startMs)) : localToday()) - DAY_MS * 2;
  const minMs = hoursMode ? Math.floor(firstMs / DAY_MS) * DAY_MS : firstMs;
  const maxMs = (datedTasks.length ? Math.max(...datedTasks.map((p) => p.endMs)) : localToday()) + DAY_MS * 3;
  const totalDays = Math.max(7, Math.ceil((maxMs - minMs) / DAY_MS));
  const pxPerDay = zoom === 'day' ? 34 : zoom === 'week' ? 20 : 11;
  const timelineW = totalDays * pxPerDay;
  const rowH = 40;
  // With working hours a day column shows the working time of the day, so a bar is as wide as the work in it
  const xOf = useCallback(
    (ms: number) => {
    if (!hoursMode) return ((ms - minMs) / DAY_MS) * pxPerDay;
    const day = Math.floor((ms - minMs) / DAY_MS);
    const dayStart = minMs + day * DAY_MS;
    const frac = isWorkingDay(dayStart / DAY_MS, calendar) ? workingMinutesBetween(dayStart, ms, calendar) / workingMinutesPerDay(calendar) : 0;
    return (day + frac) * pxPerDay;
    },
    [hoursMode, minMs, pxPerDay, calendar]
  );
  const todayMs = Date.parse(todayDate);
  const todayX = !Number.isNaN(todayMs) ? xOf(todayMs) : null;

  // Build day columns for header & weekend shading
  const days = useMemo(() => {
    const list: Array<{ date: Date; x: number; isWeekend: boolean; label: string }> = [];
    for (let i = 0; i < totalDays; i++) {
      const d = new Date(minMs + i * DAY_MS);
      const dow = d.getUTCDay();
      list.push({
        date: d,
        x: i * pxPerDay,
        isWeekend: calendar ? !isWorkingDay(minMs / DAY_MS + i, calendar) : dow === 0 || dow === 6,
        label: String(d.getUTCDate()),
      });
    }
    return list;
  }, [minMs, totalDays, pxPerDay, calendar]);

  // Map visible task IDs to their (rowIndex, xStart, xEnd) for SVG dependency arrows
  const taskCoords = useMemo(() => {
    const map = new Map<string, { rowIdx: number; x1: number; x2: number; y: number }>();
    displayItems.forEach((item, idx) => {
      if (item.kind !== 'task' || !item.task.dated) return;
      const x1 = xOf(item.task.startMs);
      const x2 = Math.max(x1 + 14, xOf(item.task.endMs));
      map.set(item.task.id, { rowIdx: idx, x1, x2, y: idx * rowH + rowH / 2 });
    });
    return map;
  }, [displayItems, xOf]);

  // Identify critical path tasks (tasks with dependencies or ending latest)
  const latestEnd = Math.max(...datedTasks.map((p) => p.endMs));
  const criticalIds = useMemo(() => {
    const set = new Set<string>();
    if (planned || timedPlan) {
      for (const task of datedTasks) if (task.critical) set.add(task.id);
      return set;
    }
    for (const task of datedTasks) {
      if (task.endMs >= latestEnd - DAY_MS || task.deps.length > 0) {
        set.add(task.id);
        task.deps.forEach((d) => set.add(d));
      }
    }
    return set;
  }, [datedTasks, latestEnd, planned, timedPlan]);

  const resourceAssignments = useMemo<ResourceAssignment[]>(
    () =>
      showResourceLoad
        ? datedTasks.flatMap((task) =>
            task.resources.map((r) => ({
              resource: r.name,
              start: hoursMode ? Math.floor(task.startMs / DAY_MS) : Math.round(task.startMs / DAY_MS),
              finish: hoursMode ? Math.floor(Math.max(task.startMs, task.lastMs - 1) / DAY_MS) : Math.round(Math.max(task.startMs, task.lastMs) / DAY_MS),
              units: r.units,
            }))
          )
        : [],
    [datedTasks, showResourceLoad, hoursMode]
  );

  const shiftByDays = (task: (typeof parsed)[number], deltaDays: number) => {
    if (!onShiftTask || deltaDays === 0) return;
    if (hoursMode) {
      // Keep the working time the task takes and move its start to the next working time
      const minutes = workingMinutesBetween(task.startMs, task.endMs, calendar);
      const start = snapToWorkingTime(task.startMs + deltaDays * DAY_MS, 'forward', calendar);
      const end = task.isMilestone || minutes <= 0 ? start : addWorkingMinutes(start, minutes, calendar);
      onShiftTask(task.row.id, new Date(start).toISOString().slice(0, 16), new Date(end).toISOString().slice(0, 16));
      return;
    }
    const nextStart = new Date(task.startMs + deltaDays * DAY_MS).toISOString().slice(0, 10);
    const nextEnd = new Date(task.lastMs + deltaDays * DAY_MS).toISOString().slice(0, 10);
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
          {addButton}
          {onSchedule && plan && plan.changes.length > 0 && (
            <button type="button" className="cg-btn" onClick={() => onSchedule(plan.changes)}>
              {t('ganttApplySchedule', { n: plan.changes.length })}
            </button>
          )}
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

      {plan?.cycle && (
        <div role="alert" style={{ padding: '6px 12px', fontSize: 12, color: 'var(--cg-danger, #f43f5e)' }}>
          {t('ganttCycle', { path: plan.cycle.map((id) => parsed.find((p) => p.id === id)?.title ?? id).join(' → ') })}
        </div>
      )}
      {plan && plan.conflicts.length > 0 && (
        <div role="status" style={{ padding: '6px 12px', fontSize: 12, color: 'var(--cg-warning, #f59e0b)' }}>
          {t('ganttConflicts', { n: plan.conflicts.length, tasks: plan.conflicts.map((c) => parsed.find((p) => p.id === c.id)?.title ?? c.id).join(', ') })}
        </div>
      )}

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
                  {onOpen ? (
                    <button
                      type="button"
                      data-item-id={task.id}
                      onClick={() => onOpen(task.row)}
                      style={{
                        all: 'unset',
                        cursor: 'pointer',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        outline: 'revert',
                      }}
                    >
                      {task.title}
                    </button>
                  ) : (
                    <span>{task.title}</span>
                  )}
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
                  return item.task.links.map((link) => {
                    const depId = link.id;
                    const from = taskCoords.get(depId);
                    if (!from) return null;
                    const fromEnd = link.type === 'FS' || link.type === 'FF';
                    const toEnd = link.type === 'FF' || link.type === 'SF';
                    const fx = fromEnd ? from.x2 : from.x1;
                    const tx = toEnd ? to.x2 : to.x1;
                    const out = fromEnd ? 1 : -1;
                    const into = toEnd ? 1 : -1;
                    const p1 = fx + out * 10;
                    const p2 = tx + into * 10;
                    const vx = out > 0 ? Math.max(p1, p2) : Math.min(p1, p2);
                    const path = `M ${fx} ${from.y} L ${vx} ${from.y} L ${vx} ${to.y} L ${tx + into * 2} ${to.y}`;
                    const both = !(planned || timedPlan) || (criticalIds.has(depId) && item.task.critical);
                    return (
                      <path
                        key={`${depId}->${item.task.id}`}
                        data-link={`${depId}>${item.task.id}`}
                        data-link-type={link.type}
                        d={path}
                        fill="none"
                        stroke={showCriticalPath && both ? '#f59e0b' : 'rgba(148,163,184,0.45)'}
                        strokeWidth={showCriticalPath && both ? 1.8 : 1.2}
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
                  const left = xOf(item.startMs);
                  const width = Math.max(20, xOf(item.endMs) - left);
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
                const left = xOf(task.startMs);
                const width = Math.max(18, xOf(task.endMs) - left);
                const durationDays = hoursMode
                  ? Math.max(1, Math.round(workingMinutesBetween(task.startMs, task.endMs, calendar) / workingMinutesPerDay(calendar)))
                  : Math.max(1, Math.round((task.endMs - task.startMs) / DAY_MS));
                const isCritical = showCriticalPath && criticalIds.has(task.id);
                const base = task.baseline;
                const late = task.variance ? Math.max(task.variance.start, task.variance.finish) : 0;
                const varianceText = task.variance
                  ? t('ganttVariance', { start: signed(task.variance.start), finish: signed(task.variance.finish) })
                  : '';

                return (
                  <div
                    key={`bar-${task.id}`}
                    data-task-bar={task.id}
                    data-critical={criticalIds.has(task.id) ? 'true' : undefined}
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
                        onDoubleClick={() => onOpen?.(task.row)}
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
                        data-conflict={task.conflict ? 'true' : undefined}
                        title={t('ganttBarTitle', { title: task.title, days: t('ganttDays', { n: durationDays }), pct: task.progress }) + (varianceText ? `. ${varianceText}` : '')}
                        onMouseDown={(e) => handleBarDragStart(e, task)}
                        onDoubleClick={(e) => {
                          if ((e.target as HTMLElement).tagName !== 'BUTTON') onOpen?.(task.row);
                        }}
                        style={{
                          position: 'absolute',
                          left,
                          width,
                          top: 7,
                          height: 26,
                          borderRadius: 7,
                          cursor: onShiftTask ? 'grab' : 'default',
                          background: task.palette.soft,
                          border: `1.5px solid ${task.conflict ? 'var(--cg-danger, #f43f5e)' : isCritical ? '#f59e0b' : task.palette.solid}`,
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
                    {base && (
                      <div
                        data-baseline={task.id}
                        title={`${t('ganttBaseline')}${varianceText ? `: ${varianceText}` : ''}`}
                        style={{
                          position: 'absolute',
                          left: xOf(base.startMs),
                          width: Math.max(4, xOf(base.endMs) - xOf(base.startMs)),
                          top: 34,
                          height: 4,
                          borderRadius: 2,
                          background: 'var(--cg-text-muted, #94a3b8)',
                          opacity: 0.7,
                          pointerEvents: 'none',
                        }}
                      />
                    )}
                    {base && late !== 0 && (
                      <span
                        data-variance={task.id}
                        style={{
                          position: 'absolute',
                          left: left + width + 6,
                          top: 12,
                          fontSize: 10.5,
                          fontWeight: 600,
                          whiteSpace: 'nowrap',
                          color: late > 0 ? 'var(--cg-danger, #f43f5e)' : 'var(--cg-success, #22c55e)',
                          pointerEvents: 'none',
                        }}
                      >
                        {t('ganttDays', { n: signed(late) })}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
      {showResourceLoad && resourceField && (
        <Suspense fallback={null}>
          <GanttResources
            assignments={resourceAssignments}
            calendar={calendar}
            minMs={minMs}
            totalDays={totalDays}
            pxPerDay={pxPerDay}
            t={t}
          />
        </Suspense>
      )}
    </div>
  );
}

// ==================== STUDIO CALENDAR / SCHEDULER VIEW ====================

export interface CalendarViewProps<T = Record<string, unknown>> extends ViewLocaleProps, ViewEditProps {
  rows: GridRow<T>[];
  titleField: ColumnKey;
  dateField: ColumnKey;
  /** Last day of an event. With it an event is drawn on every day it covers. */
  endField?: ColumnKey;
  year: number;
  month: number; // 0-indexed (0 = Jan)
  /** First day of the week, 0 (Sunday) to 6. Default from `locale`, else Sunday. */
  weekStart?: number;
  /** The view it opens in. Default `'month'`. */
  view?: CalendarMode;
  /** The views the user can switch between. Default only `view`, with no switcher. */
  views?: CalendarMode[];
  /** The day the week and day views open on, as `YYYY-MM-DD`. Default the first of `month`. */
  date?: string;
  /** Minutes in one slot of the week and day views. Events snap to it. Default 30. */
  slotMinutes?: number;
  /** First hour shown in the week and day views, 0 to 23. Default 0. */
  dayStartHour?: number;
  /** Last hour shown in the week and day views, 1 to 24. Default 24. */
  dayEndHour?: number;
  /** Holds the resource of an event, such as a person or a room. The day view gets a column for each. */
  resourceField?: ColumnKey;
  /** The resources, in the order of their columns. Default those the events name, in the order met. */
  resources?: string[];
  /** Holds a repeat rule as RRULE text, as `FREQ=WEEKLY;BYDAY=MO,WE`. */
  recurrenceField?: ColumnKey;
  /** Holds the occurrences of a repeating event to leave out, as an array or a comma separated string of dates. */
  exceptionField?: ColumnKey;
  /**
   * Which occurrences a move, a resize or a delete of one occurrence of a repeating event reaches:
   * `'one'`, `'following'` or `'all'`, or `'ask'` to let the user choose. Default `'ask'`.
   */
  occurrenceScope?: 'ask' | OccurrenceScope;
}

export type CalendarMode = 'month' | 'week' | 'day';

interface CalEvent<T> {
  row: GridRow<T>;
  title: string;
  color: string;
  start: number;
  end: number;
  recurring?: boolean;
  /** For one occurrence of a repeating event. */
  occ?: OccurrenceRef;
}

export function CalendarView<T = Record<string, unknown>>({
  rows,
  titleField,
  dateField,
  endField,
  year,
  month,
  locale,
  localeText,
  weekStart,
  view = 'month',
  views,
  date,
  slotMinutes = 30,
  dayStartHour = 0,
  dayEndHour = 24,
  resourceField,
  resources,
  recurrenceField,
  exceptionField,
  occurrenceScope = 'ask',
  onEditItem,
  onCreateItem,
  onDeleteItem,
  fieldLabels,
}: CalendarViewProps<T>) {
  const pack = useLocaleText(localeText);
  const t = useMemo(() => createTranslator(pack), [pack]);
  const first = resolveWeekStart(locale, weekStart) ?? 0;
  const modes = views && views.length > 0 ? views : [view];
  const [mode, setMode] = useState<CalendarMode>(view);
  const [cursor, setCursor] = useState(() => dayOf(date) ?? Date.UTC(year, month, 1));
  const names = weekdayNames(locale);
  const [curYear, setCurYear] = useState(year);
  const [curMonth, setCurMonth] = useState(month);
  const [editing, setEditing] = useState<EditTarget<T> | null>(null);
  const [drag, setDrag] = useState<{ row: GridRow<T>; from: number | null; occ?: OccurrenceRef } | null>(null);
  const [scopeAsk, setScopeAsk] = useState<{ kind: 'edit' | 'delete'; canOne: boolean; canFollow: boolean; run: (scope: OccurrenceScope) => void } | null>(null);
  const [overDay, setOverDay] = useState<number | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const refocus = useRefocus(rootRef);
  const canOpen = Boolean(onEditItem || onDeleteItem);
  // Times are edited in the week and day views, for an event that has one
  const editRec = editing ? (editing.row ? (editing.row.data as Rec) : editing.values) : null;
  const timeEdit = mode !== 'month' && editRec !== null && (!editing?.row || hasTime(editRec[dateField]));
  const resourceNames = resourceField
    ? (resources ?? Array.from(new Set(rows.map((r) => String((r.data as Rec)?.[resourceField] ?? '').trim()).filter(Boolean))))
    : [];

  const monthStart = Date.UTC(curYear, curMonth, 1);
  const daysInMonth = new Date(Date.UTC(curYear, curMonth + 1, 0)).getUTCDate();
  const monthEnd = monthStart + (daysInMonth - 1) * DAY_MS;
  const firstDay = (new Date(monthStart).getUTCDay() - first + 7) % 7;
  const dataRows = rows.filter((r) => !r.kind || r.kind === 'data');

  const events: CalEvent<T>[] = [];
  const undated: CalEvent<T>[] = [];
  dataRows.forEach((row, idx) => {
    const rec = row.data as Rec;
    const start = dayOf(rec[dateField]);
    const end = endField ? dayOf(rec[endField]) : null;
    const event = {
      row,
      title: String(rec[titleField] ?? row.id),
      color: BAR_PALETTE[idx % BAR_PALETTE.length].solid,
      start: start ?? 0,
      end: Math.max(start ?? 0, end ?? 0),
    };
    if (start === null) undated.push(event);
    else if (recurrenceField && String(rec[recurrenceField] ?? '').trim()) {
      // A repeating event is drawn on each day it falls on in this month
      const length = event.end - event.start;
      const found = occurrencesIn([row], { dateField, endField, recurrenceField, exceptionField }, monthStart, monthEnd + CAL_DAY);
      for (const o of found) {
        const day = Math.floor(o.startMs / CAL_DAY) * CAL_DAY;
        events.push({ ...event, start: day, end: day + length, recurring: o.recurring, occ: o.recurring ? occRef(o) : undefined });
      }
    } else events.push(event);
  });
  events.sort((a, b) => a.start - b.start);

  // Each day's events by line. An event keeps its line across a week, so its days join up.
  const weekCount = Math.ceil((firstDay + daysInMonth) / 7);
  const linesOf = new Map<number, Array<CalEvent<T> | undefined>>();
  for (let w = 0; w < weekCount; w++) {
    const from = Math.max(monthStart, monthStart + (w * 7 - firstDay) * DAY_MS);
    const to = Math.min(monthEnd, monthStart + (w * 7 - firstDay + 6) * DAY_MS);
    for (const ev of events) {
      const s = Math.max(ev.start, from);
      const e = Math.min(ev.end, to);
      if (s > e) continue;
      let line = 0;
      const taken = (n: number): boolean => {
        for (let d = s; d <= e; d += DAY_MS) if (linesOf.get(d)?.[n]) return true;
        return false;
      };
      while (taken(line)) line++;
      for (let d = s; d <= e; d += DAY_MS) {
        const lines = linesOf.get(d) ?? [];
        lines[line] = ev;
        linesOf.set(d, lines);
      }
    }
  }

  const dateText = (ms: number) =>
    new Date(ms).toLocaleDateString(safeLocale(locale) ?? 'en-US', { dateStyle: 'long', timeZone: 'UTC' });
  const monthName = new Date(monthStart).toLocaleString(safeLocale(locale) ?? 'en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });

  const showMonthOf = (ms: number) => {
    const d = new Date(ms);
    setCurYear(d.getUTCFullYear());
    setCurMonth(d.getUTCMonth());
  };
  const stepMonth = (delta: number) => showMonthOf(Date.UTC(curYear, curMonth + delta, 1));
  const step = (delta: number) => (mode === 'month' ? stepMonth(delta) : setCursor((c) => c + delta * (mode === 'week' ? 7 : 1) * DAY_MS));
  const switchTo = (next: CalendarMode) => {
    if (next === mode) return;
    if (next === 'month') showMonthOf(cursor);
    else if (mode === 'month') {
      // A day of the month shown: today when it is in it, else the first
      const today = localToday();
      setCursor(today >= monthStart && today <= monthEnd ? today : monthStart);
    }
    setMode(next);
  };
  const goToday = () => {
    setCursor(localToday());
    showMonthOf(localToday());
  };
  const weekFirstDay = cursor - ((new Date(cursor).getUTCDay() - first + 7) % 7) * DAY_MS;
  const heading =
    mode === 'month'
      ? monthName
      : mode === 'day'
        ? dateText(cursor)
        : `${dateText(weekFirstDay)} - ${dateText(weekFirstDay + 6 * DAY_MS)}`;

  const series: SeriesFields | null = recurrenceField ? { dateField, endField, recurrenceField, exceptionField } : null;
  /** Writes what a plan says, as the callbacks the user gave. */
  const runAction = (row: GridRow<T>, action: SeriesAction) => {
    if (action.remove) onDeleteItem?.(row.id);
    if (action.edit) onEditItem?.(row.id, action.edit);
    if (action.create) onCreateItem?.(action.create);
  };
  /** Takes the scope from the prop, or asks. A scope the callbacks cannot write becomes the whole series. */
  const chooseScope = (kind: 'edit' | 'delete', run: (scope: OccurrenceScope) => void) => {
    const canFollow = kind === 'edit' ? Boolean(onEditItem && onCreateItem) : Boolean(onEditItem || onDeleteItem);
    const canOne = kind === 'edit' ? Boolean(onEditItem && onCreateItem && exceptionField) : Boolean(onEditItem && exceptionField);
    if (!series || (!canOne && !canFollow)) return run('all');
    if (occurrenceScope !== 'ask') return run(occurrenceScope === 'one' && !canOne ? 'all' : occurrenceScope === 'following' && !canFollow ? 'all' : occurrenceScope);
    setScopeAsk({ kind, canOne, canFollow, run });
  };
  /** A change to one occurrence of a repeating event. `all` is what writing it to the series row looks like. */
  const changeOccurrence = (row: GridRow<T>, occ: OccurrenceRef, next: { startMs: number; endMs: number }, all: Rec) => {
    chooseScope('edit', (scope) => {
      const plan =
        scope !== 'all' && series
          ? planOccurrenceChange(
              row.data as Rec,
              series,
              occ,
              { ...next, extra: Object.fromEntries(Object.entries(all).filter(([k]) => k !== dateField && k !== endField)) },
              scope
            )
          : null;
      if (plan) runAction(row, plan);
      else onEditItem?.(row.id, all);
    });
  };
  const deleteOccurrence = (row: GridRow<T>, occ: OccurrenceRef) => {
    chooseScope('delete', (scope) => {
      if (scope === 'all' || !series) onDeleteItem?.(row.id);
      else runAction(row, planOccurrenceDelete(row.data as Rec, series, occ, scope));
    });
  };

  /** Moves an event by whole days. One with no date is put on `day`. */
  const move = (row: GridRow<T>, days: number, day: number, ev?: CalEvent<T>) => {
    const rec = row.data as Rec;
    if (dayOf(rec[dateField]) === null) {
      onEditItem?.(row.id, { [dateField]: isoDay(day) });
      return;
    }
    if (days === 0) return;
    if (ev && ev.occ) return moveOccurrence(row, ev.occ, days);
    const changes: Rec = { [dateField]: moveDate(rec[dateField], days) };
    if (endField && dayOf(rec[endField]) !== null) changes[endField] = moveDate(rec[endField], days);
    onEditItem?.(row.id, changes);
  };

  /** Moves one occurrence of a repeating event by whole days. */
  const moveOccurrence = (row: GridRow<T>, occ: OccurrenceRef, days: number) => {
    const rec = row.data as Rec;
    const all: Rec = { [dateField]: moveDate(rec[dateField], days) };
    if (endField && dayOf(rec[endField]) !== null) all[endField] = moveDate(rec[endField], days);
    changeOccurrence(row, occ, { startMs: occ.startMs + days * DAY_MS, endMs: occ.startMs + (occ.rowEndMs - occ.rowStartMs) + days * DAY_MS }, all);
  };

  const drop = (day: number) => {
    if (drag) {
      const days = drag.from === null ? 0 : Math.round((day - drag.from) / DAY_MS);
      if (drag.occ && days !== 0) moveOccurrence(drag.row, drag.occ, days);
      else move(drag.row, days, day);
    }
    setDrag(null);
    setOverDay(null);
  };

  const onEventKey = (e: React.KeyboardEvent, ev: CalEvent<T>, day: number | null) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      setEditing({ row: ev.row, occ: ev.occ });
      return;
    }
    if (!e.altKey || !onEditItem || day === null || !e.key.startsWith('Arrow')) return;
    e.preventDefault();
    const days = e.key === 'ArrowUp' ? -7 : e.key === 'ArrowDown' ? 7 : arrowStep(e);
    refocus(ev.row.id);
    // Where the day in hand ends up, as an event can begin in another month
    const to = day + days * DAY_MS;
    if (to < monthStart || to > monthEnd) showMonthOf(to);
    move(ev.row, days, to, ev);
  };

  /** What makes an event one the user can open and drag. `day` is the day it is drawn on, if any. */
  const handles = (ev: CalEvent<T>, day: number | null, reach: boolean) => ({
    'data-item-id': String(ev.row.id),
    'data-recurring': ev.recurring ? 'true' : undefined,
    // Or a click would reach the day behind, and add an event
    onClick: (e: React.MouseEvent) => e.stopPropagation(),
    ...(canOpen
      ? {
          role: 'button',
          tabIndex: reach ? 0 : -1,
          'aria-label': day === null ? ev.title : `${ev.title}, ${dateText(ev.start)}`,
          onClick: (e: React.MouseEvent) => {
            e.stopPropagation();
            setEditing({ row: ev.row, occ: ev.occ });
          },
          onKeyDown: (e: React.KeyboardEvent) => onEventKey(e, ev, day),
        }
      : null),
    ...(onEditItem
      ? {
          draggable: true,
          onDragStart: (e: React.DragEvent) => {
            e.dataTransfer?.setData('text/plain', ev.title);
            setDrag({ row: ev.row, from: day, occ: ev.occ });
          },
          onDragEnd: () => {
            setDrag(null);
            setOverDay(null);
          },
        }
      : null),
  });

  const cells: Array<number | null> = [
    ...Array.from({ length: firstDay }, () => null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ];

  return (
    <div ref={rootRef} style={{ padding: 12 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
        <strong style={{ fontSize: 15 }}>{heading}</strong>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {modes.length > 1 && (
            <>
              <div role="group" style={{ display: 'inline-flex', gap: 2 }}>
                {modes.map((m) => (
                  <button
                    key={m}
                    type="button"
                    className={`cg-btn ${mode === m ? 'cg-btn-primary' : ''}`}
                    aria-pressed={mode === m}
                    data-view-mode={m}
                    onClick={() => switchTo(m)}
                  >
                    {t(m === 'month' ? 'calViewMonth' : m === 'week' ? 'calViewWeek' : 'calViewDay')}
                  </button>
                ))}
              </div>
              <button type="button" className="cg-btn" onClick={goToday}>
                {t('calToday')}
              </button>
            </>
          )}
          {mode !== 'month' && onCreateItem && (
            <button type="button" className="cg-btn" onClick={() => setEditing({ values: newTimed(cursor + 9 * 60 * 60_000, cursor + (9 * 60 + slotMinutes) * 60_000) })}>
              + {t('itemAdd')}
            </button>
          )}
          <button type="button" className="cg-btn" onClick={() => step(-1)}>
            ‹ {t('calPrev')}
          </button>
          <button type="button" className="cg-btn" onClick={() => step(1)}>
            {t('calNext')} ›
          </button>
        </div>
      </div>

      {mode !== 'month' && (
        <Suspense fallback={null}>
          <CalendarTimeGrid<T>
            rows={rows}
            mode={mode}
            cursor={cursor}
            weekStart={first}
            titleField={titleField}
            dateField={dateField}
            endField={endField}
            resourceField={resourceField}
            resources={resources}
            recurrenceField={recurrenceField}
            exceptionField={exceptionField}
            slotMinutes={slotMinutes}
            dayStartHour={dayStartHour}
            dayEndHour={dayEndHour}
            locale={locale}
            t={t}
            canEdit={Boolean(onEditItem)}
            canOpen={canOpen}
            canCreate={Boolean(onCreateItem)}
            onOpen={(row, occ) => setEditing({ row, occ })}
            onChangeOccurrence={changeOccurrence}
            onCreate={(slot) => setEditing({ values: newTimed(slot.startMs, slot.endMs, slot.resource) })}
            onChange={(id, changes) => onEditItem?.(id, changes)}
            refocus={refocus}
            colors={BAR_PALETTE.map((p) => p.solid)}
          />
        </Suspense>
      )}

      {mode === 'month' && (
      <>
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(7, minmax(0, 1fr))',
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
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: 6 }}>
        {cells.map((day, idx) => {
          if (day === null) return <div key={idx} style={{ minHeight: 82 }} />;
          const ms = monthStart + (day - 1) * DAY_MS;
          const lines = linesOf.get(ms) ?? [];
          return (
            <div
              key={idx}
              data-day={isoDay(ms)}
              onClick={onCreateItem ? () => setEditing({ values: newItem(ms) }) : undefined}
              {...(onEditItem
                ? {
                    onDragOver: (e: React.DragEvent) => {
                      if (!drag) return;
                      e.preventDefault();
                      if (overDay !== ms) setOverDay(ms);
                    },
                    onDrop: (e: React.DragEvent) => {
                      e.preventDefault();
                      drop(ms);
                    },
                  }
                : null)}
              style={{
                minHeight: 82,
                padding: 7,
                borderRadius: 8,
                background: overDay === ms ? 'rgba(99, 102, 241, 0.16)' : 'var(--cg-surface, #121724)',
                border: '1px solid var(--cg-border, rgba(148,163,184,0.16))',
                cursor: onCreateItem ? 'pointer' : undefined,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5, fontWeight: 700, marginBottom: 5 }}>
                {day}
                {onCreateItem && (
                  <button
                    type="button"
                    aria-label={t('itemAddOn', { date: dateText(ms) })}
                    title={t('itemAdd')}
                    onClick={(e) => {
                      e.stopPropagation();
                      setEditing({ values: newItem(ms) });
                    }}
                    style={{
                      all: 'unset',
                      cursor: 'pointer',
                      outline: 'revert',
                      padding: '0 4px',
                      lineHeight: 1,
                      color: 'var(--cg-text-muted, #94a3b8)',
                    }}
                  >
                    +
                  </button>
                )}
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                {Array.from(lines, (ev, i) => {
                  if (!ev) return <div key={i} style={{ height: 20 }} />;
                  const begins = ev.start === ms;
                  // Named where it begins, and again at the start of each week and of the month
                  const named = begins || day === 1 || idx % 7 === 0;
                  const ends = ev.end === ms || day === daysInMonth || idx % 7 === 6;
                  return (
                    <div
                      key={i}
                      title={ev.title}
                      {...handles(ev, ms, named)}
                      style={{
                        fontSize: 10.5,
                        height: 20,
                        lineHeight: '14px',
                        boxSizing: 'border-box',
                        padding: '3px 6px',
                        // Reaches over the padding, border and gap to the next day
                        marginInlineStart: named ? 0 : -8,
                        marginInlineEnd: ends ? 0 : -14,
                        borderStartStartRadius: begins ? 5 : 0,
                        borderEndStartRadius: begins ? 5 : 0,
                        borderStartEndRadius: ev.end === ms ? 5 : 0,
                        borderEndEndRadius: ev.end === ms ? 5 : 0,
                        background: `${ev.color}2b`,
                        borderInlineStart: begins ? `3px solid ${ev.color}` : undefined,
                        color: 'var(--cg-text, #f8fafc)',
                        fontWeight: 500,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                        cursor: canOpen || onEditItem ? 'pointer' : undefined,
                        opacity: drag?.row === ev.row ? 0.5 : undefined,
                      }}
                    >
                      {named ? ev.title : ''}
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
      </>
      )}
      {undated.length > 0 && (
        <div style={{ marginTop: 12 }}>
          <div style={{ fontSize: 11.5, fontWeight: 600, color: 'var(--cg-text-muted, #94a3b8)', marginBottom: 4 }}>
            {t('calUndated')}
          </div>
          <ul style={{ margin: 0, paddingInlineStart: 18, fontSize: 11.5, color: 'var(--cg-text, #f8fafc)' }}>
            {undated.map((ev) => (
              <li key={String(ev.row.id)}>
                <span {...handles(ev, null, true)} style={{ cursor: canOpen || onEditItem ? 'pointer' : undefined }}>
                  {ev.title}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <ViewEditor<T>
        target={editing}
        t={t}
        onClose={() => setEditing(null)}
        range={endField ? [dateField, endField] : undefined}
        specs={[
          { field: titleField, type: 'text', required: true },
          { field: dateField, type: timeEdit ? 'datetime-local' : 'date' },
          { field: endField, type: timeEdit ? 'datetime-local' : 'date' },
          { field: resourceField, type: 'text', options: resourceNames.map((r) => ({ value: r, label: r })) },
          { field: recurrenceField, type: 'text' },
        ]}
        onDeleteOccurrence={deleteOccurrence}
        {...{ onEditItem, onCreateItem, onDeleteItem, fieldLabels }}
      />
      {scopeAsk && (
        <ScopeDialog
          t={t}
          kind={scopeAsk.kind}
          canOne={scopeAsk.canOne}
          canFollow={scopeAsk.canFollow}
          onClose={() => setScopeAsk(null)}
          onPick={(scope) => {
            const run = scopeAsk.run;
            setScopeAsk(null);
            run(scope);
          }}
        />
      )}
    </div>
  );

  function newTimed(startMs: number, endMs: number, resource?: string): Rec {
    return {
      [dateField]: wallToLocalText(startMs),
      ...(endField ? { [endField]: wallToLocalText(endMs) } : null),
      ...(resourceField && resource ? { [resourceField]: resource } : null),
    };
  }

  function newItem(ms: number): Rec {
    return { [dateField]: isoDay(ms), ...(endField ? { [endField]: isoDay(ms) } : null) };
  }
}

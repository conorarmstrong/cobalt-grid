'use client';

import React, { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import {
  viewInitials as initials,
  resolveViewWeekStart as resolveWeekStart,
  safeViewLocale as safeLocale,
  viewWeekdayNames as weekdayNames,
  GANTT_PALETTE,
  ganttAssignments,
  ganttCriticalIds,
  ganttDays,
  ganttDuration,
  ganttItems,
  ganttLinkPath,
  ganttLinkGraph,
  ganttModel,
  ganttScale,
  ganttShiftDates,
  ganttToday,
  parseLinks,
  type GanttLinkChange,
  type GanttZoom,
  type ColumnKey,
  type GridRow,
  type LinkType,
  type RowId,
  type WorkCalendar,
} from '@cobalt-grid/core';
import { calendarAnnouncement, coalesced, ganttAnnouncement } from '@cobalt-grid/dom/announce-more';
import type { CalendarTimeGridProps } from './CalendarTimeGrid.js';
import type { ScheduleChange } from './ganttPlan.js';
import { planOccurrenceDelete, ScopeDialog, type OccurrenceRef, type OccurrenceScope, type SeriesAction, type SeriesFields } from './recurringEdit.js';
import { hasTime, wallToLocalText } from './calendarTime.js';
import {
  dayOf,
  ganttAddLink,
  ganttItemChanges,
  ganttItemRecord,
  ganttItemSpecs,
  ganttKeyAction,
  ganttLinksLoop,
  ganttLinkType,
  ganttProgressAt,
  ganttProgressBy,
  ganttRemoveLink,
  ganttResizeDates,
  ganttSnapDays,
  heldLane,
  isoDay,
  itemChanges,
  itemFields,
  kanbanBoard,
  kanbanDropIndex,
  kanbanPlace,
  kanbanStep,
  kanbanWip,
  laneAccent,
  laneOf,
  swimlaneOf,
  monthModel,
  moveChanges,
  newDayValues,
  occurrenceBoxChanges,
  occurrenceBoxRecord,
  occurrenceEdit,
  occurrenceMove,
  scopeChoice,
  weekFirstDay,
  UNASSIGNED_LANE,
  type CalendarEvent,
  type GanttEdge,
  type GanttItemFields,
  type ItemFieldSpec,
  type KanbanCollapse,
  type KanbanMove,
} from '@cobalt-grid/core/internal/lazy';
import { addLocaleText, createTranslator, type LocalePack, type LocaleCode, type Translate, useLocaleText } from './grid/locale.js';
import { LAZY_LOCALE_TEXT } from './grid/localeLazy.js';
import { ItemEditor } from './ItemEditor.js';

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



/** Which item the edit box is open on. No row means a new item, with the values it starts from. */
type EditTarget<T> = { row: GridRow<T>; occ?: OccurrenceRef } | { row?: undefined; occ?: undefined; values: Rec };

interface ViewEditorProps<T> extends ViewEditProps {
  target: EditTarget<T> | null;
  specs: ItemFieldSpec[];
  range?: [string, string];
  t: Translate;
  onClose: () => void;
  /** Deletes a repeating event from an occurrence, which may ask which ones. */
  onDeleteOccurrence?: (row: GridRow<T>, occ: OccurrenceRef) => void;
  /** Saves the box of one occurrence of a repeating event, which may ask which occurrences the change reaches */
  onEditOccurrence?: (row: GridRow<T>, occ: OccurrenceRef, changes: Rec) => void;
  /** The values the box shows for one occurrence, which are its own date and end */
  occurrenceRecord?: (rec: Rec, occ: OccurrenceRef) => Rec;
  /** The values the box shows for an item, where the item keeps them in another form */
  record?: (rec: Rec) => Rec;
  /** The changes the box raises, in the form the item keeps them */
  changed?: (changes: Rec, rec: Rec) => Rec;
  /** What is wrong with what was typed, as a message that keeps the box open. Called with the item, or nothing for a new one. */
  check?: (text: Record<string, string>, row?: GridRow<T>) => string | undefined;
  /** Controls under the fields of an item that exists */
  extra?: (row: GridRow<T>) => React.ReactNode;
}

function ViewEditor<T>({ target, specs, range, t, onClose, onEditItem, onCreateItem, onDeleteItem, onDeleteOccurrence, onEditOccurrence, occurrenceRecord, fieldLabels, record, changed, check, extra }: ViewEditorProps<T>) {
  if (!target) return null;
  const row = target.row;
  const rec = row ? (row.data as Rec) : target.values;
  const shown = target.occ && occurrenceRecord ? occurrenceRecord(rec, target.occ) : rec;
  const fields = itemFields(specs, record ? record(shown) : shown, fieldLabels);
  return (
    <ItemEditor
      key={row ? `edit-${String(row.id)}` : 'new'}
      heading={t(row ? 'itemEdit' : 'itemAdd')}
      fields={fields}
      range={range}
      t={t}
      onClose={onClose}
      onSave={row && !onEditItem ? undefined : (text) => {
        const problem = check?.(text, row);
        if (problem) return problem;
        onClose();
        if (row) {
          const changes = itemChanges(fields, text, rec);
          if (Object.keys(changes).length === 0) return undefined;
          if (target.occ && onEditOccurrence) onEditOccurrence(row, target.occ, changes);
          else onEditItem?.(row.id, changed ? changed(changes, rec) : changes);
          return undefined;
        }
        // Everything filled in, with what the item started from
        const typed = itemChanges(fields.map((f) => ({ ...f, value: '' })), text, {});
        onCreateItem?.(Object.fromEntries(Object.entries(typed).filter(([, v]) => v !== null)));
        return undefined;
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
    >
      {row && extra?.(row)}
    </ItemEditor>
  );
}

/** The step an arrow key takes along a row, which is mirrored in right-to-left text. */
function arrowStep(e: React.KeyboardEvent): number {
  const rtl = e.currentTarget instanceof HTMLElement && getComputedStyle(e.currentTarget).direction === 'rtl';
  return (e.key === 'ArrowRight' ? 1 : -1) * (rtl ? -1 : 1);
}

/** After a move by keyboard the item is drawn somewhere else, so focus is put back on it. */
function useRefocus(root: React.RefObject<HTMLElement | null>): ((rowId: RowId) => void) & { cancel: () => void } {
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
  return Object.assign(
    (rowId: RowId) => {
      wanted.current = String(rowId);
    },
    // A move that was refused draws nothing again, so the focus is not to be given back later
    { cancel: () => void (wanted.current = null) }
  );
}

/** Colours for chips that sit on a bar or a tint. Theme variables, with the old fixed colours as fallbacks. */
const CHIP_BG = 'var(--cg-surface-elevated, rgba(0,0,0,0.28))';
const CHIP_TEXT = 'var(--cg-text, #fff)';

const BAR_PALETTE = GANTT_PALETTE;

// ==================== STUDIO KANBAN BOARD VIEW ====================

export type { KanbanCollapse, KanbanMove };

export interface KanbanViewProps<T = Record<string, unknown>> extends ViewLocaleProps, ViewEditProps {
  rows: GridRow<T>[];
  laneField: ColumnKey;
  titleField: ColumnKey;
  subtitleField?: ColumnKey;
  badgeField?: ColumnKey;
  progressField?: ColumnKey;
  lanes?: string[];
  /** Called when a card is dropped on a lane, moved with Alt and an arrow key, or put in another place in its lane. `move` says where. */
  onMoveCard?: (rowId: RowId, nextLane: string, move: KanbanMove) => void;
  /** The most cards a lane should hold, by lane name. A lane over its limit is marked, and its count shows as `count/limit`. */
  wipLimits?: Record<string, number>;
  /** Refuses a move into a lane that is already at its limit, with a message. Moves inside a lane are never refused. */
  wipBlock?: boolean;
  /** A second field whose value is the swimlane of a card: a row of lanes. A card moves between swimlanes by drag or Alt+Shift and Up or Down. */
  swimlaneField?: ColumnKey;
  /** The swimlanes in order. Any other value in the data gets a swimlane after them. */
  swimlanes?: string[];
  /** A number field that sets the order of the cards in a lane. `onMoveCard` then says the number that puts the card where it was dropped, and `renumber` when no number fits between its neighbours. Without it the order of `rows` is kept: a card put elsewhere in its lane still calls `onMoveCard` with `index` and `beforeId`, for an app that keeps the order in `rows`, and the view does not announce the new place. */
  orderField?: ColumnKey;
  /** Adds a button to each lane, and to each swimlane, that folds it away. */
  collapsible?: boolean;
  /** The lanes that start folded away. Set it again with other lanes to change them. */
  collapsedLanes?: string[];
  /** The swimlanes that start folded away. */
  collapsedSwimlanes?: string[];
  /** Called when a lane or a swimlane is folded away or opened */
  onCollapse?: (change: KanbanCollapse) => void;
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
  wipLimits,
  wipBlock,
  swimlaneField,
  swimlanes: swimlaneOrder,
  orderField,
  collapsible,
  collapsedLanes,
  collapsedSwimlanes,
  onCollapse,
  onEditItem,
  onCreateItem,
  onDeleteItem,
  fieldLabels,
  localeText,
}: KanbanViewProps<T>) {
  const pack = useLocaleText(localeText);
  const t = useMemo(() => createTranslator(pack), [pack]);
  const [dragRowId, setDragRowId] = useState<RowId | null>(null);
  const [overCell, setOverCell] = useState<string | null>(null);
  const [editing, setEditing] = useState<EditTarget<T> | null>(null);
  const [notice, setNotice] = useState('');
  // Why the last move was refused, shown above the board
  const [refused, setRefused] = useState('');
  // A region says nothing when its text is set again as it was, so a repeat gets an invisible mark that the one before did not have
  const fresh = (text: string, was = refused) => (was === text ? `${text}\u200b` : text);
  useEffect(() => {
    if (!refused) return;
    const id = setTimeout(() => setRefused(''), 8000);
    return () => clearTimeout(id);
  }, [refused]);
  // The seed does not depend on the order of the names, so a parent that sorts them again does not undo the user's folding
  const seedOf = (names: string[] | undefined) => [...(names ?? [])].sort().join('\u0000');
  const folded = (names: string[] | undefined) => ({ seed: seedOf(names), set: new Set(names ?? []) });
  const [foldedLanes, setFoldedLanes] = useState(() => folded(collapsedLanes));
  const [foldedSwims, setFoldedSwims] = useState(() => folded(collapsedSwimlanes));
  // A new list in the props starts the folding again from that list
  if (foldedLanes.seed !== seedOf(collapsedLanes)) setFoldedLanes(folded(collapsedLanes));
  if (foldedSwims.seed !== seedOf(collapsedSwimlanes)) setFoldedSwims(folded(collapsedSwimlanes));
  const canOpen = Boolean(onEditItem || onDeleteItem);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const refocus = useRefocus(rootRef);
  // Lanes in the prop set the order. Any other lane value in the data is appended so no card is hidden.
  const board = kanbanBoard(rows, { laneField, lanes, swimlaneField, swimlanes: swimlaneOrder, orderField });
  const discoveredLanes = board.lanes;
  const swimNames = board.swimlanes;
  const laneTotals = discoveredLanes.map((_, l) => board.cells.reduce((n, sw) => n + sw[l].length, 0));
  const laneFolded = (l: number) => Boolean(collapsible) && foldedLanes.set.has(discoveredLanes[l]);
  const swimFolded = (s: number) => Boolean(collapsible) && swimNames !== null && foldedSwims.set.has(swimNames[s]);
  const template = discoveredLanes.map((_, l) => (laneFolded(l) ? '56px' : 'minmax(240px, 1fr)')).join(' ') || 'minmax(240px, 1fr)';

  /** A lane and a swimlane chosen in the edit box as the data holds them, which need not be text */
  const withLane = (values: Rec): Rec => (swimlaneField ? heldLane(rows, swimlaneField, heldLane(rows, laneField, values)) : heldLane(rows, laneField, values));
  const laneName = (lane: string) => (lane === UNASSIGNED_LANE ? t('kanbanUnassigned') : lane);

  const fold = (kind: 'lane' | 'swimlane', name: string) => {
    const [state, set] = kind === 'lane' ? [foldedLanes, setFoldedLanes] : [foldedSwims, setFoldedSwims];
    const next = new Set(state.set);
    const collapsed = !next.delete(name);
    if (collapsed) next.add(name);
    set({ ...state, set: next });
    onCollapse?.(kind === 'lane' ? { lane: name, collapsed } : { swimlane: name, collapsed });
  };

  /** Puts a card in a lane and swimlane at `index`, or last. Returns whether the app was told. */
  const moveTo = (row: GridRow<T>, lane: string, swim: number, index: number) => {
    const l = discoveredLanes.indexOf(lane);
    const cell = board.cells[swim][l];
    const rec = row.data as Record<string, unknown>;
    const title = String(rec[titleField] ?? row.id);
    const sameLane = laneOf(row, laneField) === lane;
    const swimName = swimNames ? swimNames[swim] : undefined;
    const sameSwim = swimNames === null || swimlaneOf(row, swimlaneField as ColumnKey) === swimName;
    const limit = wipLimits?.[lane];
    if (!sameLane && wipBlock && limit !== undefined && kanbanWip(laneTotals[l], limit)?.full) {
      setRefused(fresh(t('kanbanLaneFull', { lane: laneName(lane), limit })));
      return false;
    }
    setRefused('');
    const move = kanbanPlace(cell, row.id, index, orderField);
    if (swimName !== undefined) move.swimlane = swimName;
    if (sameLane && sameSwim && move.index === cell.indexOf(row)) return false;
    onMoveCard?.(row.id, lane, move);
    setNotice((was) => {
      const text = !sameLane
        ? t('kanbanMoved', { title, lane: laneName(lane) })
        : !sameSwim
          ? t('kanbanMovedSwimlane', { title, swimlane: laneName(swimName as string) })
          : // Without an order field the board cannot tell whether the app kept the new place, so it does not say it did
            orderField
            ? t('kanbanReordered', { title, pos: move.index + 1, n: cell.length, lane: laneName(lane) })
            : '';
      return text ? fresh(text, was) : was;
    });
    return true;
  };

  /** The buttons in a card's box that set its place in its lane, as Alt and Up or Down do. Nothing when the lane holds one card. */
  const place = (open: GridRow<T>) => {
    // The box holds the row it opened on, and the rows may have been replaced since
    const row = board.cells.flat(2).find((r) => r.id === open.id);
    if (!row) return null;
    const l = discoveredLanes.indexOf(laneOf(row, laneField));
    const swim = board.cells.findIndex((sw) => sw[l]?.includes(row));
    if (swim < 0) return null;
    const cell = board.cells[swim][l];
    if (cell.length < 2) return null;
    const at = cell.indexOf(row);
    const step = (by: number) => {
      if (at + by >= 0 && at + by < cell.length) moveTo(row, discoveredLanes[l], swim, at + by);
    };
    return (
      <div role="group" aria-label={t('kanbanPosition')} data-kanban-position style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12 }}>
        <span aria-hidden="true">{t('kanbanPosition')}</span>
        <button type="button" className="cg-btn" data-place="up" aria-disabled={at === 0 || undefined} onClick={() => step(-1)}>
          {t('panelMoveUp')}
        </button>
        <button type="button" className="cg-btn" data-place="down" aria-disabled={at === cell.length - 1 || undefined} onClick={() => step(1)}>
          {t('panelMoveDown')}
        </button>
      </div>
    );
  };

  const dropOn = (lane: string, swim: number) => (e: React.DragEvent<HTMLElement>) => {
    e.preventDefault();
    setOverCell(null);
    const row = dragRowId === null ? undefined : board.cells.flat(2).find((r) => r.id === dragRowId);
    setDragRowId(null);
    if (!row || !onMoveCard) return;
    const mids = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('[data-item-id]'))
      .filter((n) => n.dataset.itemId !== String(row.id))
      .map((n) => {
        const r = n.getBoundingClientRect();
        return r.top + r.height / 2;
      });
    moveTo(row, lane, swim, kanbanDropIndex(mids, e.clientY));
  };

  const cellKey = (lane: string, swim: number) => `${swim}\u0000${lane}`;
  const dropProps = (lane: string, l: number, swim: number) =>
    laneFolded(l)
      ? {}
      : {
          onDragOver: (e: React.DragEvent) => {
            e.preventDefault();
            setOverCell(cellKey(lane, swim));
          },
          onDragLeave: () => setOverCell((prev) => (prev === cellKey(lane, swim) ? null : prev)),
          onDrop: dropOn(lane, swim),
        };

  const toggle = (kind: 'lane' | 'swimlane', name: string, isFolded: boolean) => (
    <button
      type="button"
      className="cg-btn cg-btn-icon"
      aria-expanded={!isFolded}
      title={t(isFolded ? 'kanbanExpand' : 'kanbanCollapse', { name: laneName(name) })}
      aria-label={t(isFolded ? 'kanbanExpand' : 'kanbanCollapse', { name: laneName(name) })}
      onClick={() => fold(kind, name)}
    >
      {isFolded ? '▴' : '▾'}
    </button>
  );

  const laneHead = (lane: string, l: number) => {
    const accent = laneAccent(lane, l);
    const wip = kanbanWip(laneTotals[l], wipLimits?.[lane]);
    const isFolded = laneFolded(l);
    return (
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, flexDirection: isFolded ? 'column' : 'row' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
          <span
            style={{
              width: 8,
              height: 8,
              flex: 'none',
              borderRadius: '50%',
              background: accent,
              boxShadow: `0 0 8px ${accent}`,
            }}
          />
          <strong style={{ fontSize: 13, ...(isFolded ? { writingMode: 'vertical-rl' } : null) }}>{laneName(lane)}</strong>
        </div>
        <span
          className="cg-badge"
          data-over-limit={wip?.over ? 'true' : undefined}
          style={wip?.over ? { background: 'color-mix(in srgb, var(--cg-danger, #ef4444) 15%, transparent)', color: 'var(--cg-danger, #ef4444)', outline: '1px solid var(--cg-danger, #ef4444)', fontWeight: 700 } : { background: `${accent}26`, color: accent, fontWeight: 700 }}
        >
          {wip ? `${laneTotals[l]}/${wip.limit}` : laneTotals[l]}
        </span>
        {collapsible && toggle('lane', lane, isFolded)}
        {!isFolded && onCreateItem && !swimNames && (
          <button
            type="button"
            className="cg-btn cg-btn-icon"
            title={t('itemAdd')}
            aria-label={`${t('itemAdd')}: ${laneName(lane)}`}
            onClick={() => setEditing({ values: lane === UNASSIGNED_LANE ? {} : { [laneField]: lane } })}
          >
            +
          </button>
        )}
      </div>
    );
  };

  const laneLabel = (lane: string, l: number) => {
    const wip = kanbanWip(laneTotals[l], wipLimits?.[lane]);
    return wip
      ? t(wip.over ? 'kanbanLaneOver' : 'kanbanLaneLimit', { lane: laneName(lane), n: laneTotals[l], limit: wip.limit })
      : t('kanbanLaneLabel', { lane: laneName(lane), n: laneTotals[l] });
  };

  const card = (row: GridRow<T>, lane: string, l: number, swim: number) => {
    const accent = laneAccent(lane, l);
    const cell = board.cells[swim][l];
    const rec = row.data as Record<string, unknown>;
    const owner = subtitleField ? String(rec[subtitleField] ?? '') : '';
    const pct = progressField ? Math.max(0, Math.min(100, Number(rec[progressField]) || 0)) : null;
    const onKeyDown = (e: React.KeyboardEvent) => {
      if ((e.key === 'Enter' || e.key === ' ') && canOpen) {
        e.preventDefault();
        setEditing({ row });
      } else if (e.altKey && onMoveCard && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
        e.preventDefault();
        const next = kanbanStep(l, arrowStep(e), discoveredLanes.length, laneFolded);
        if (next < 0) return;
        refocus(row.id);
        if (!moveTo(row, discoveredLanes[next], swim, Infinity)) refocus.cancel();
      } else if (e.altKey && onMoveCard && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        e.preventDefault();
        const down = e.key === 'ArrowDown';
        if (e.shiftKey && swimNames) {
          const next = kanbanStep(swim, down ? 1 : -1, swimNames.length, swimFolded);
          if (next < 0) return;
          refocus(row.id);
          if (!moveTo(row, lane, next, Infinity)) refocus.cancel();
          return;
        }
        const to = cell.indexOf(row) + (down ? 1 : -1);
        if (to < 0 || to >= cell.length) return;
        refocus(row.id);
        if (!moveTo(row, lane, swim, to)) refocus.cancel();
      }
    };
    return (
      <div
        key={String(row.id)}
        draggable
        data-item-id={String(row.id)}
        {...(canOpen ? { role: 'button', onClick: () => setEditing({ row }) } : null)}
        {...(canOpen || onMoveCard ? { tabIndex: 0, onKeyDown } : null)}
        onDragStart={(e) => {
          setDragRowId(row.id);
          setRefused('');
          e.dataTransfer?.setData('text/plain', String(rec[titleField] ?? row.id));
        }}
        onDragEnd={() => {
          setDragRowId(null);
          setOverCell(null);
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
                  color: 'var(--cg-text, #e5e7eb)',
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
  };

  const boxStyle = (accent: string, isOver: boolean, isFolded: boolean): React.CSSProperties => ({
    background: isOver ? 'rgba(99, 102, 241, 0.12)' : 'var(--cg-surface, #121724)',
    border: `1px solid ${isOver ? accent : 'var(--cg-border, rgba(148,163,184,0.18))'}`,
    borderTop: `3px solid ${accent}`,
    borderRadius: 12,
    padding: 12,
    minHeight: isFolded ? 0 : 320,
    display: 'flex',
    flexDirection: 'column',
    gap: 10,
    transition: 'background 0.15s, border-color 0.15s',
  });

  const gridStyle: React.CSSProperties = { display: 'grid', gridTemplateColumns: template, gap: 14, alignItems: 'start' };

  return (
    <>
    {refused !== '' && (
      <div role="alert" style={{ padding: '6px 14px', fontSize: 12, color: 'var(--cg-warning, #f59e0b)' }}>
        {refused}
      </div>
    )}
    <div ref={rootRef} style={{ padding: 14, overflowX: 'auto' }}>
      {swimNames === null ? (
        <div role="group" aria-label={t('kanbanBoard')} style={gridStyle}>
          {discoveredLanes.map((lane, l) => {
            const accent = laneAccent(lane, l);
            const over = kanbanWip(laneTotals[l], wipLimits?.[lane])?.over;
            return (
              <div
                key={lane}
                role="group"
                aria-label={laneLabel(lane, l)}
                data-lane={lane}
                data-over-limit={over ? 'true' : undefined}
                {...dropProps(lane, l, 0)}
                style={boxStyle(over ? 'var(--cg-danger, #ef4444)' : accent, overCell === cellKey(lane, 0), laneFolded(l))}
              >
                {laneHead(lane, l)}
                {!laneFolded(l) && board.cells[0][l].map((row) => card(row, lane, l, 0))}
              </div>
            );
          })}
        </div>
      ) : (
        <div role="group" aria-label={t('kanbanBoard')} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={gridStyle}>
            {discoveredLanes.map((lane, l) => {
              const over = kanbanWip(laneTotals[l], wipLimits?.[lane])?.over;
              return (
                <div key={lane} role="group" aria-label={laneLabel(lane, l)} data-lane={lane} data-over-limit={over ? 'true' : undefined} style={{ ...boxStyle(over ? 'var(--cg-danger, #ef4444)' : laneAccent(lane, l), false, true), minHeight: 0 }}>
                  {laneHead(lane, l)}
                </div>
              );
            })}
          </div>
          {swimNames.map((swim, s) => {
            const count = board.cells[s].reduce((n, c) => n + c.length, 0);
            const isFolded = swimFolded(s);
            return (
              <section key={swim} role="group" aria-label={t('kanbanSwimlaneLabel', { swimlane: laneName(swim), n: count })} data-swimlane={swim} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  {collapsible && toggle('swimlane', swim, isFolded)}
                  <strong style={{ fontSize: 13 }}>{laneName(swim)}</strong>
                  <span className="cg-badge">{count}</span>
                </div>
                {!isFolded && (
                  <div style={gridStyle}>
                    {discoveredLanes.map((lane, l) => (
                      <div
                        key={lane}
                        role="group"
                        aria-label={`${laneName(lane)}, ${laneName(swim)}`}
                        data-lane={lane}
                        {...dropProps(lane, l, s)}
                        style={{ ...boxStyle(laneAccent(lane, l), overCell === cellKey(lane, s), laneFolded(l)), minHeight: laneFolded(l) ? 0 : 80 }}
                      >
                        {onCreateItem && !laneFolded(l) && (
                          <button
                            type="button"
                            className="cg-btn cg-btn-icon"
                            style={{ alignSelf: 'flex-end' }}
                            title={t('itemAdd')}
                            aria-label={`${t('itemAdd')}: ${laneName(lane)}, ${laneName(swim)}`}
                            onClick={() => setEditing({ values: { ...(lane === UNASSIGNED_LANE ? {} : { [laneField]: lane }), ...(swim === UNASSIGNED_LANE ? {} : { [swimlaneField as string]: swim }) } })}
                          >
                            +
                          </button>
                        )}
                        {!laneFolded(l) && board.cells[s][l].map((row) => card(row, lane, l, s))}
                      </div>
                    ))}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}
    </div>
    <div
      role="status"
      aria-live="polite"
      style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap' }}
    >
      {notice}
    </div>
    <ViewEditor<T>
      target={editing}
      t={t}
      onClose={() => setEditing(null)}
      specs={[
        { field: titleField, type: 'text', required: true },
        { field: laneField, type: 'select', options: discoveredLanes.map((l) => ({ value: l === UNASSIGNED_LANE ? '' : l, label: laneName(l) })) },
        ...(swimlaneField && swimNames ? [{ field: swimlaneField, type: 'select' as const, options: swimNames.map((s) => ({ value: s === UNASSIGNED_LANE ? '' : s, label: laneName(s) })) }] : []),
        { field: subtitleField, type: 'text' },
        { field: badgeField, type: 'text' },
        { field: progressField, type: 'number' },
      ]}
      onEditItem={onEditItem && ((id, changes) => onEditItem(id, withLane(changes)))}
      onCreateItem={onCreateItem && ((values) => onCreateItem(withLane(values)))}
      onDeleteItem={onDeleteItem}
      fieldLabels={fieldLabels}
      extra={onMoveCard ? place : undefined}
    />
    </>
  );
}

// ==================== STUDIO GANTT TIMELINE VIEW ====================

export type { GanttZoom, GanttLinkChange };

/** What a person may do on a Gantt chart. Each is on unless it is `false`. `false` turns the action off even when its callback is given. */
export interface GanttAllow {
  /** Move a task: `onShiftTask`. */
  move?: boolean;
  /** Change the start or the end of a task: `onResizeTask`. */
  resize?: boolean;
  /** Link tasks and remove links: `onChangeLinks`. */
  link?: boolean;
  /** Set the progress of a task: `onProgressTask`. */
  progress?: boolean;
  /** Open a task to change it: `onEditItem`. */
  edit?: boolean;
  /** Add a task: `onCreateItem`. */
  create?: boolean;
  /** Delete a task: `onDeleteItem`. */
  delete?: boolean;
}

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
  /**
   * Called when the user moves a task by dragging its bar or with the arrow keys, with its new dates. With working hours they are
   * `YYYY-MM-DDTHH:mm`. A calendar of working days is kept: the task takes as many working days as before. A time of day is kept. A milestone
   * ends where it starts. `nextEnd` is left out when the task had no end, so none is made up.
   */
  onShiftTask?: (rowId: RowId, nextStart: string, nextEnd?: string) => void;
  /**
   * Called when the user changes the start or the end of a task: by dragging an edge of its bar, which snaps to the
   * scale and to the working days of `calendar`, or with Alt, Shift and Left or Right Arrow, and with Ctrl as well for the start.
   * The dates are in the form of `onShiftTask`. Leave it out and the edges cannot be changed.
   */
  onResizeTask?: (rowId: RowId, nextStart: string, nextEnd: string, edge: 'start' | 'end') => void;
  /**
   * Called when the user adds a link between two tasks, by dragging from the handle at an end of a bar to another bar or with the
   * Link to box (`L` on a bar), or removes one by selecting it and pressing Delete. The type comes from the ends the link joins, and is
   * finish to start for a drag from the end of a bar to the start of another. `links` and `value` are all the links the task has now. A
   * link that makes a loop is refused with a message, and this is not called. Leave it out and links cannot be changed.
   */
  onChangeLinks?: (change: GanttLinkChange) => void;
  /**
   * Called when the user sets how much of a task is done, in percent from 0 to 100. A handle on the bar is dragged, and snaps to
   * steps of 5, or Alt with Up or Down Arrow on a focused bar sets it 10 points up or down, and is announced. Milestones have no
   * handle. The view does not change your rows. Leave it out and the progress cannot be changed.
   */
  onProgressTask?: (rowId: RowId, progress: number) => void;
  /**
   * Which actions are on, each unless it is `false`. `false` turns off the action of its callback even when you give one, so one
   * set of callbacks can serve a read-only view. `true` gives no callback to an action that has none. The Kanban board of the element takes the same names.
   */
  allow?: GanttAllow;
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

const LINK_TYPE_KEY = { FS: 'ganttLinkFS', SS: 'ganttLinkSS', FF: 'ganttLinkFF', SF: 'ganttLinkSF' } as const;

function signed(n: number): string {
  return n > 0 ? `+${n}` : String(n);
}

const localToday = ganttToday;

/**
 * Gantt timeline. The empty state is handled here so the timeline component
 * below always runs the same hooks in the same order.
 */
export function GanttView<T = Record<string, unknown>>(raw: GanttViewProps<T>) {
  const { allow } = raw;
  const props: GanttViewProps<T> = allow
    ? {
        ...raw,
        onShiftTask: allow.move === false ? undefined : raw.onShiftTask,
        onResizeTask: allow.resize === false ? undefined : raw.onResizeTask,
        onChangeLinks: allow.link === false ? undefined : raw.onChangeLinks,
        onProgressTask: allow.progress === false ? undefined : raw.onProgressTask,
        onEditItem: allow.edit === false ? undefined : raw.onEditItem,
        onCreateItem: allow.create === false ? undefined : raw.onCreateItem,
        onDeleteItem: allow.delete === false ? undefined : raw.onDeleteItem,
      }
    : raw;
  const pack = useLocaleText(props.localeText);
  const t = useMemo(() => createTranslator(pack), [pack]);
  const [editing, setEditing] = useState<EditTarget<T> | null>(null);
  const hasData = props.rows.some((r) => !r.kind || r.kind === 'data');
  const groups = props.groupField
    ? Array.from(new Set(props.rows.map((r) => (r.data as Rec | undefined)?.[props.groupField as string]).filter(Boolean).map(String)))
    : [];
  const boxFields: GanttItemFields = {
    titleField: props.titleField,
    startField: props.startField,
    endField: props.endField,
    groupField: props.groupField,
    ownerField: props.ownerField,
    progressField: props.progressField,
    resourceField: props.resourceField,
    dependencyField: props.dependencyField,
  };
  // The links of every row, read once for the rows given, and not again on each key typed in the box
  const linked = useMemo(() => ganttLinkGraph(props.rows, props.dependencyField), [props.rows, props.dependencyField]);
  const known = useMemo(() => new Set(linked.map((l) => l.id)), [linked]);
  // What the links typed into the box would make, so a loop is refused with its path
  const checkLinks = (text: Record<string, string>, row?: GridRow<T>) => {
    const field = props.dependencyField;
    if (!row || !field || !(field in text)) return undefined;
    const loop = ganttLinksLoop(linked, String(row.id), parseLinks(text[field], known));
    const title = (id: string) => String((props.rows.find((r) => String(r.id) === id)?.data as Rec | undefined)?.[props.titleField] ?? id);
    return loop ? t('ganttLinkLoop', { path: loop.map(title).join(' → ') }) : undefined;
  };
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
        specs={ganttItemSpecs(boxFields, groups)}
        record={(rec) => ganttItemRecord(rec, boxFields)}
        changed={(changes, rec) => ganttItemChanges(changes, rec, boxFields)}
        check={checkLinks}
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
  onResizeTask,
  onChangeLinks,
  onProgressTask,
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

  const model = useMemo(
    () =>
      ganttModel(
        dataRows,
        { titleField, startField, endField, progressField, groupField, ownerField, dependencyField, milestoneField, constraintField, constraintDateField, baselineStartField, baselineEndField, resourceField },
        { calendar, autoSchedule, generalLabel: t('ganttGeneral') }
      ),
    [dataRows, autoSchedule, calendar, titleField, startField, endField, progressField, groupField, ownerField, dependencyField, milestoneField, constraintField, constraintDateField, baselineStartField, baselineEndField, resourceField, t]
  );
  const { plan, hoursMode } = model;
  const planned = plan?.result ?? null;
  const timedPlan = plan?.timed ?? null;

  const parsed = useMemo(() => model.tasks.map((task) => ({ ...task, palette: BAR_PALETTE[task.colorIndex % BAR_PALETTE.length] })), [model.tasks]);

  // Build display list with phase summary rows when groupField is provided
  const displayItems = useMemo(
    () =>
      ganttItems(parsed, Boolean(groupField), collapsedGroups).map((item) =>
        item.kind === 'phase' ? { ...item, palette: BAR_PALETTE[item.colorIndex % BAR_PALETTE.length] } : item
      ),
    [parsed, groupField, collapsedGroups]
  );

  const rowH = 40;
  const { minMs, totalDays, pxPerDay, timelineW, xOf } = useMemo(() => ganttScale(parsed, zoom, hoursMode, calendar), [parsed, zoom, hoursMode, calendar]);
  const todayMs = Date.parse(todayDate);
  const todayX = !Number.isNaN(todayMs) ? xOf(todayMs) : null;

  // Build day columns for header & weekend shading
  const days = useMemo(() => ganttDays(minMs, totalDays, pxPerDay, calendar).map((d) => ({ ...d, date: new Date(d.ms) })), [minMs, totalDays, pxPerDay, calendar]);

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
  const criticalIds = useMemo(() => ganttCriticalIds(parsed, Boolean(planned || timedPlan)), [parsed, planned, timedPlan]);

  const resourceAssignments = useMemo(() => (showResourceLoad ? ganttAssignments(parsed, hoursMode) : []), [parsed, showResourceLoad, hoursMode]);

  const shiftByDays = (task: (typeof parsed)[number], deltaDays: number, say = false) => {
    if (!onShiftTask || deltaDays === 0) return;
    const { start, end } = ganttShiftDates(task, deltaDays, hoursMode, calendar);
    if (say) tell('moved', task, start, end);
    onShiftTask(task.row.id, start, end);
  };

  // A drag outlives the render it began in, so it reads the latest rows and callbacks, and ends when the view goes
  interface Latest {
    parsed: Array<(typeof parsed)[number]>;
    shiftByDays: (task: (typeof parsed)[number], deltaDays: number) => void;
    resizeTask: (task: (typeof parsed)[number], edge: GanttEdge, deltaDays: number) => void;
    linkTasks: (predecessorId: string, successorId: string, type: LinkType) => string | null;
  }
  const live = useRef<Latest | null>(null);
  const drags = useRef(new Set<() => void>());
  useEffect(() => {
    const open = drags.current;
    return () => {
      for (const stop of open) stop();
      open.clear();
    };
  }, []);
  /** Listens on the window for a drag, and returns what ends it. It also ends when the view is removed, without calling `onEnd`. */
  const track = (listeners: Record<string, (ev: PointerEvent & MouseEvent) => void>, onEnd: (ev: PointerEvent & MouseEvent) => void, endEvents: string[]) => {
    const stop = () => {
      for (const [name, fn] of Object.entries(listeners)) window.removeEventListener(name, fn as EventListener);
      for (const name of endEvents) window.removeEventListener(name, finish as EventListener);
      drags.current.delete(stop);
    };
    const finish = (ev: PointerEvent & MouseEvent) => {
      stop();
      onEnd(ev);
    };
    for (const [name, fn] of Object.entries(listeners)) window.addEventListener(name, fn as EventListener);
    for (const name of endEvents) window.addEventListener(name, finish as EventListener);
    drags.current.add(stop);
  };

  const handleBarDragStart = (e: React.MouseEvent, task: (typeof parsed)[number]) => {
    if (!onShiftTask || (e.target as HTMLElement).tagName === 'BUTTON' || (e.target as HTMLElement).closest('[data-edge]')) return;
    e.preventDefault();
    const startX = e.clientX;
    track({}, (ev) => {
      const deltaDays = Math.round((ev.clientX - startX) / pxPerDay);
      const now = live.current?.parsed.find((p) => p.id === task.id);
      if (deltaDays !== 0 && now) live.current?.shiftByDays(now, deltaDays);
    }, ['mouseup']);
  };

  // ---- Resizing a task by an edge, and linking and unlinking tasks ----
  type Task = (typeof parsed)[number];
  const [selectedLink, setSelectedLink] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [linkFor, setLinkFor] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ id: string; edge: GanttEdge; delta: number } | null>(null);
  const [ghost, setGhost] = useState<{ x1: number; y1: number; x2: number; y2: number } | null>(null);
  const [target, setTarget] = useState<string | null>(null);
  const [tabId, setTabId] = useState<string | null>(null);
  // The task whose link handles show: the one the pointer is on, and the one that has the focus
  const [handlesOf, setHandlesOf] = useState<{ hover: string | null; focus: string | null }>({ hover: null, focus: null });
  const barRefs = useRef(new Map<string, HTMLElement>());
  const linkRefs = useRef(new Map<string, SVGGElement>());
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const titleOf = (id: string) => parsed.find((p) => p.id === id)?.title ?? id;
  // The bars in the order they are drawn, one of which is in the tab order
  const barIds = displayItems.flatMap((i) => (i.kind === 'task' && i.task.dated ? [i.task.id] : []));
  const tabStop = tabId !== null && barIds.includes(tabId) ? tabId : barIds[0];

  // What a screen reader hears of a bar moved by a key or a button. Keys pressed in a row say only the last.
  const [said, setSaid] = useState('');
  const sayLater = useMemo(() => coalesced(setSaid), []);
  useEffect(() => () => sayLater.cancel(), [sayLater]);
  const tell = (kind: 'moved' | 'resized', task: Task, start: string, end: string | undefined) =>
    sayLater(ganttAnnouncement(kind, task.title, start, end, safeLocale(locale) ?? 'en-GB', t));

  const resizeTask = (task: Task, edge: GanttEdge, deltaDays: number, say = false) => {
    if (!onResizeTask) return;
    const dates = ganttResizeDates(task, edge, deltaDays, hoursMode, calendar);
    if (!dates) return;
    setNotice('');
    if (say) tell('resized', task, dates.start, dates.end);
    onResizeTask(task.row.id, dates.start, dates.end, edge);
  };

  // The progress of a task, raised and told to a screen reader
  const [progressPreview, setProgressPreview] = useState<{ id: string; value: number } | null>(null);
  const progressTo = (task: Task, progress: number, announce: boolean) => {
    if (!onProgressTask || task.isMilestone || progress === task.progress) return;
    setNotice('');
    if (announce) setSaid(t('ganttProgressSet', { title: task.title, pct: progress }));
    onProgressTask(task.row.id, progress);
  };
  const startProgress = (e: React.PointerEvent, task: Task, width: number) => {
    if (!onProgressTask || e.button > 0) return;
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const at = (ev: PointerEvent) => ganttProgressAt(task.progress, ev.clientX - startX, width);
    const move = (ev: PointerEvent) => setProgressPreview({ id: task.id, value: at(ev) });
    const end = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      setProgressPreview(null);
      if (ev.type === 'pointerup') progressTo(task, at(ev), false);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
  };

  // A link is raised, or refused with a message
  const linkTasks = (predecessorId: string, successorId: string, type: LinkType): string | null => {
    const next = ganttAddLink(parsed, predecessorId, successorId, type);
    if (!next.ok) return next.reason === 'exists' ? t('ganttLinkExists') : t('ganttLinkLoop', { path: next.path.map(titleOf).join(' → ') });
    const successor = parsed.find((p) => p.id === successorId)!;
    setNotice('');
    onChangeLinks?.({ rowId: successor.row.id, action: 'add', predecessorId, type, links: next.links, value: next.value });
    return null;
  };
  const unlinkTasks = (predecessorId: string, task: Task) => {
    const type = task.links.find((l) => l.id === predecessorId)?.type ?? 'FS';
    setSelectedLink(null);
    setNotice('');
    onChangeLinks?.({ rowId: task.row.id, action: 'remove', predecessorId, type, ...ganttRemoveLink(parsed, predecessorId, task.id) });
    barRefs.current.get(task.id)?.focus();
  };

  useEffect(() => {
    live.current = { parsed, shiftByDays, resizeTask, linkTasks };
  });

  const startResize = (e: React.PointerEvent, task: Task, edge: GanttEdge) => {
    if (!onResizeTask || e.button > 0) return;
    // A pointer that is not let go to the mouse events, which move the bar
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const move = (ev: PointerEvent) => setPreview({ id: task.id, edge, delta: ganttSnapDays(ev.clientX - startX, zoom, pxPerDay) });
    track({ pointermove: move as never }, (ev) => {
      setPreview(null);
      const now = live.current?.parsed.find((p) => p.id === task.id);
      if (ev.type === 'pointerup' && now) live.current?.resizeTask(now, edge, ganttSnapDays(ev.clientX - startX, zoom, pxPerDay));
    }, ['pointerup', 'pointercancel']);
  };

  // Dragging from the handle at an end of a bar to another bar. The ends the two touch give the type. A click on the handle opens the Link to box.
  const startLink = (e: React.PointerEvent, task: Task, from: GanttEdge) => {
    const origin = taskCoords.get(task.id);
    if (!onChangeLinks || !origin || e.button > 0) return;
    e.preventDefault();
    e.stopPropagation();
    const x1 = from === 'end' ? origin.x2 : origin.x1;
    const startX = e.clientX;
    const startY = e.clientY;
    let moved = false;
    let hit: { id: string; edge: GanttEdge } | null = null;
    const find = (ev: PointerEvent) => {
      hit = null;
      const root = bodyRef.current?.getRootNode() as Document | ShadowRoot | undefined;
      const el = root?.elementFromPoint(ev.clientX, ev.clientY);
      const handle = el?.closest<HTMLElement>('[data-link-handle]');
      const bar = el?.closest<HTMLElement>('[data-gantt-bar]');
      if (handle) hit = { id: handle.dataset.from as string, edge: handle.dataset.linkHandle as GanttEdge };
      else if (bar) {
        const box = bar.getBoundingClientRect();
        hit = { id: bar.dataset.ganttBar as string, edge: ev.clientX < box.left + box.width / 2 ? 'start' : 'end' };
      }
      setTarget((hit as { id: string } | null)?.id ?? null);
    };
    const move = (ev: PointerEvent) => {
      if (Math.abs(ev.clientX - startX) + Math.abs(ev.clientY - startY) > 4) moved = true;
      const rect = bodyRef.current?.getBoundingClientRect();
      setGhost({ x1, y1: origin.y, x2: ev.clientX - (rect?.left ?? 0), y2: ev.clientY - (rect?.top ?? 0) });
      find(ev);
    };
    track({ pointermove: move as never }, (ev) => {
      setGhost(null);
      setTarget(null);
      if (ev.type !== 'pointerup') return;
      const dropped = hit as { id: string; edge: GanttEdge } | null;
      if (!moved) setLinkFor(task.id);
      else if (dropped && live.current) {
        const message = live.current.linkTasks(task.id, dropped.id, ganttLinkType(from, dropped.edge));
        if (message) setNotice(message);
      }
    }, ['pointerup', 'pointercancel']);
  };

  const onBarKey = (e: React.KeyboardEvent, task: Task) => {
    if (e.target !== e.currentTarget) return;
    const action = ganttKeyAction(e);
    if (!action) return;
    const at = barIds.indexOf(task.id);
    const go = { previous: at - 1, next: at + 1, first: 0, last: barIds.length - 1 };
    const on =
      action.kind === 'shift' ? Boolean(onShiftTask) : action.kind === 'resize' ? Boolean(onResizeTask) : action.kind === 'link' ? Boolean(onChangeLinks) : action.kind === 'progress' ? Boolean(onProgressTask) && !task.isMilestone : action.kind === 'open' ? Boolean(onOpen) : true;
    if (!on) return;
    e.preventDefault();
    e.stopPropagation();
    if (action.kind === 'shift') shiftByDays(task, action.days, true);
    else if (action.kind === 'resize') resizeTask(task, action.edge, action.days, true);
    else if (action.kind === 'progress') {
      const next = ganttProgressBy(task.progress, action.by);
      if (next !== null) progressTo(task, next, true);
    } else if (action.kind === 'walk') barRefs.current.get(barIds[Math.max(0, Math.min(barIds.length - 1, go[action.to]))])?.focus();
    else if (action.kind === 'link') setLinkFor(task.id);
    else onOpen?.(task.row);
  };

  // The links in the order they are drawn, one of which is in the tab order
  const linkList = displayItems.flatMap((item) =>
    item.kind === 'task' && taskCoords.has(item.task.id) ? item.task.links.filter((l) => taskCoords.has(l.id)).map((link) => ({ key: `${link.id}>${item.task.id}`, link, task: item.task })) : []
  );
  const linkStop = linkList.find((l) => l.key === selectedLink)?.key ?? linkList[0]?.key;
  const onLinkKey = (e: React.KeyboardEvent, at: number) => {
    const { link, task } = linkList[at];
    const walk = (to: number) => {
      const next = linkList[Math.max(0, Math.min(linkList.length - 1, to))];
      setSelectedLink(next.key);
      linkRefs.current.get(next.key)?.focus();
    };
    if (e.key === 'Delete' || e.key === 'Backspace') unlinkTasks(link.id, task);
    else if (e.key === 'ArrowUp') walk(at - 1);
    else if (e.key === 'ArrowDown') walk(at + 1);
    else if (e.key === 'Escape') barRefs.current.get(task.id)?.focus();
    else return;
    e.preventDefault();
    e.stopPropagation();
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

      <div role="status" aria-live="polite" style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap' }}>
        {said}
      </div>
      {notice && (
        <div role="alert" data-link-error="" style={{ padding: '6px 12px', fontSize: 12, color: 'var(--cg-danger, #f43f5e)' }}>
          {notice}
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
            <div ref={bodyRef} style={{ position: 'relative', height: displayItems.length * rowH }}>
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
                aria-hidden={onChangeLinks ? undefined : true}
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
                    const path = ganttLinkPath(from, to, link.type);
                    const both = !(planned || timedPlan) || (criticalIds.has(depId) && item.task.critical);
                    const key = `${depId}>${item.task.id}`;
                    const picked = selectedLink === key;
                    const line = (
                      <path
                        key={`${depId}->${item.task.id}`}
                        data-link={key}
                        data-link-type={link.type}
                        d={path}
                        fill="none"
                        stroke={picked ? 'var(--cg-accent, #6366f1)' : showCriticalPath && both ? '#f59e0b' : 'rgba(148,163,184,0.45)'}
                        strokeWidth={picked ? 2.6 : showCriticalPath && both ? 1.8 : 1.2}
                        markerEnd="url(#cg-arrow)"
                      />
                    );
                    if (!onChangeLinks) return line;
                    const at = linkList.findIndex((l) => l.key === key);
                    // A link is a button of its own: it is selected by a click, and Delete removes it
                    return (
                      <g
                        key={`${depId}->${item.task.id}`}
                        ref={(node) => {
                          if (node) linkRefs.current.set(key, node);
                          else linkRefs.current.delete(key);
                        }}
                        data-link-item={key}
                        role="button"
                        tabIndex={key === linkStop ? 0 : -1}
                        aria-label={t('ganttLinkLabel', { from: titleOf(depId), to: item.task.title, type: t(LINK_TYPE_KEY[link.type]) })}
                        style={{ outline: 'none' }}
                        onPointerDown={() => setSelectedLink(key)}
                        onFocus={() => setSelectedLink(key)}
                        onKeyDown={(e) => onLinkKey(e, at)}
                      >
                        <path d={path} fill="none" stroke="transparent" strokeWidth={12} pointerEvents="stroke" />
                        {line}
                      </g>
                    );
                  });
                })}
                {ghost && <path d={`M ${ghost.x1} ${ghost.y1} L ${ghost.x2} ${ghost.y2}`} fill="none" stroke="var(--cg-accent, #6366f1)" strokeWidth={2} strokeDasharray="4 3" />}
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
                const baseLeft = xOf(task.startMs);
                const baseWidth = Math.max(18, xOf(task.endMs) - baseLeft);
                // While an edge is dragged the bar shows where it would end up
                const dragging = preview?.id === task.id ? preview : null;
                const left = dragging?.edge === 'start' ? baseLeft + dragging.delta * pxPerDay : baseLeft;
                const width = dragging ? Math.max(18, baseWidth + (dragging.edge === 'start' ? -1 : 1) * dragging.delta * pxPerDay) : baseWidth;
                const durationDays = ganttDuration(task, hoursMode, calendar);
                const barTitle = t('ganttBarTitle', { title: task.title, days: t('ganttDays', { n: durationDays }), pct: task.progress }) + (task.variance ? `. ${t('ganttVariance', { start: signed(task.variance.start), finish: signed(task.variance.finish) })}` : '');
                const stop = {
                  role: 'button' as const,
                  tabIndex: task.id === tabStop ? 0 : -1,
                  'data-gantt-bar': task.id,
                  'aria-label': barTitle,
                  'aria-keyshortcuts': `Enter L Alt+Shift+ArrowLeft Alt+Shift+ArrowRight${onProgressTask && !task.isMilestone ? ' Alt+ArrowUp Alt+ArrowDown' : ''}`,
                  onFocus: () => setTabId(task.id),
                  onKeyDown: (e: React.KeyboardEvent) => onBarKey(e, task),
                  ref: (node: HTMLElement | null) => {
                    if (node) barRefs.current.set(task.id, node);
                    else barRefs.current.delete(task.id);
                  },
                };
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
                    onPointerEnter={onChangeLinks || onProgressTask ? () => setHandlesOf((was) => ({ ...was, hover: task.id })) : undefined}
                    onPointerLeave={onChangeLinks || onProgressTask ? () => setHandlesOf((was) => ({ ...was, hover: was.hover === task.id ? null : was.hover })) : undefined}
                    onFocus={onChangeLinks || onProgressTask ? () => setHandlesOf((was) => ({ ...was, focus: task.id })) : undefined}
                    onBlur={onChangeLinks || onProgressTask ? () => setHandlesOf((was) => ({ ...was, focus: was.focus === task.id ? null : was.focus })) : undefined}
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
                        {...stop}
                        aria-label={`${t('ganttMilestone')}: ${task.title}`}
                        title={`${t('ganttMilestone')}: ${task.title}`}
                        onDoubleClick={() => onOpen?.(task.row)}
                        style={{
                          outlineOffset: 4,
                          position: 'absolute',
                          left: left - 8,
                          top: 11,
                          width: 16,
                          height: 16,
                          transform: 'rotate(45deg)',
                          background: 'linear-gradient(135deg, #fbbf24, #f97316)',
                          border: '2px solid #fff',
                          boxShadow: target === task.id ? '0 0 0 3px var(--cg-accent, #6366f1)' : '0 0 12px rgba(245, 158, 11, 0.7)',
                          zIndex: 5,
                        }}
                      />
                    ) : (
                      <div
                        {...stop}
                        data-conflict={task.conflict ? 'true' : undefined}
                        title={barTitle}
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
                          boxShadow:
                            target === task.id
                              ? '0 0 0 3px var(--cg-accent, #6366f1)'
                              : isCritical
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
                            width: `${progressPreview?.id === task.id ? progressPreview.value : task.progress}%`,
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
                            // Pointer shortcuts only: the bar itself is the keyboard control (arrow keys move it),
                            // so these stay out of the tab order and the accessibility tree, inside a role=button bar
                            <span aria-hidden="true" style={{ display: 'inline-flex', gap: 2 }}>
                              <span
                                aria-hidden="true"
                                onClick={() => shiftByDays(task, -1, true)}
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
                              </span>
                              <span
                                aria-hidden="true"
                                onClick={() => shiftByDays(task, 1, true)}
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
                              </span>
                            </span>
                          )}
                        </div>
                        {onResizeTask &&
                          (['start', 'end'] as const).map((edge) => (
                            <span
                              key={edge}
                              data-edge={edge}
                              aria-hidden="true"
                              title={t(edge === 'start' ? 'ganttResizeStart' : 'ganttResizeEnd')}
                              onPointerDown={(e) => startResize(e, task, edge)}
                              style={{ position: 'absolute', top: 0, bottom: 0, width: 7, zIndex: 3, cursor: 'ew-resize', touchAction: 'none', [edge === 'start' ? 'left' : 'right']: 0 }}
                            />
                          ))}
                      </div>
                    )}
                    {onProgressTask && !task.isMilestone && (
                      <span
                        data-progress-handle={task.id}
                        aria-hidden="true"
                        title={t('ganttProgressHandle')}
                        onPointerDown={(e) => startProgress(e, task, width)}
                        style={{
                          position: 'absolute',
                          left: left + (width * (progressPreview?.id === task.id ? progressPreview.value : task.progress)) / 100 - 5,
                          top: 27,
                          width: 10,
                          height: 10,
                          boxSizing: 'border-box',
                          borderRadius: 2,
                          transform: 'rotate(45deg)',
                          border: '2px solid var(--cg-accent, #6366f1)',
                          background: 'var(--cg-bg, #0c0f17)',
                          cursor: 'ew-resize',
                          zIndex: 6,
                          touchAction: 'none',
                          opacity: progressPreview?.id === task.id || handlesOf.hover === task.id || handlesOf.focus === task.id ? 1 : 0,
                        }}
                      />
                    )}
                    {onChangeLinks &&
                      (['start', 'end'] as const).map((edge) => {
                        const near = task.isMilestone ? 8 : 0;
                        const x = edge === 'start' ? left - near - 15 : left + (task.isMilestone ? 0 : width) + near + 5;
                        return (
                          <span
                            key={`handle-${edge}`}
                            data-link-handle={edge}
                            data-from={task.id}
                            aria-hidden="true"
                            title={t('ganttLinkHandle')}
                            onPointerDown={(e) => startLink(e, task, edge)}
                            style={{
                              position: 'absolute',
                              left: x,
                              top: 14,
                              width: 10,
                              height: 10,
                              boxSizing: 'border-box',
                              borderRadius: '50%',
                              border: '2px solid var(--cg-accent, #6366f1)',
                              background: 'var(--cg-bg, #0c0f17)',
                              cursor: 'crosshair',
                              zIndex: 6,
                              touchAction: 'none',
                              opacity: ghost || handlesOf.hover === task.id || handlesOf.focus === task.id ? 1 : 0,
                            }}
                          />
                        );
                      })}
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
      {linkFor !== null && parsed.some((p) => p.id !== linkFor) && (
        <ItemEditor
          key="link"
          heading={t('ganttLinkTo', { title: titleOf(linkFor) })}
          fields={[
            {
              key: 'task',
              label: t('ganttLinkTask'),
              type: 'select',
              value: parsed.find((p) => p.id !== linkFor)!.id,
              options: parsed.filter((p) => p.id !== linkFor).map((p) => ({ value: p.id, label: p.title })),
            },
            { key: 'type', label: t('ganttLinkType'), type: 'select', value: 'FS', options: (['FS', 'SS', 'FF', 'SF'] as const).map((k) => ({ value: k, label: t(LINK_TYPE_KEY[k]) })) },
          ]}
          t={t}
          onClose={() => setLinkFor(null)}
          onSave={(values) => {
            const message = linkTasks(linkFor, values.task, values.type as LinkType);
            if (message) return message;
            setLinkFor(null);
            return undefined;
          }}
        />
      )}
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

type CalEvent<T> = CalendarEvent<T>;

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
  // The last move, said to a screen reader
  const [said, setSaid] = useState('');
  const rootRef = useRef<HTMLDivElement | null>(null);
  const refocus = useRefocus(rootRef);
  const canOpen = Boolean(onEditItem || onDeleteItem);
  // Times are edited in the week and day views, for an event that has one
  const editRec = editing ? (editing.row ? (editing.row.data as Rec) : editing.values) : null;
  const timeEdit = mode !== 'month' && editRec !== null && (!editing?.row || hasTime(editRec[dateField]));
  const resourceNames = resourceField
    ? (resources ?? Array.from(new Set(rows.map((r) => String((r.data as Rec)?.[resourceField] ?? '').trim()).filter(Boolean))))
    : [];

  const { monthStart, monthEnd, daysInMonth, firstDay, undated, linesOf } = monthModel(rows, { titleField, dateField, endField, recurrenceField, exceptionField }, curYear, curMonth, first);

  const dateText = (ms: number) =>
    new Date(ms).toLocaleDateString(safeLocale(locale) ?? 'en-GB', { dateStyle: 'long', timeZone: 'UTC' });
  const monthName = new Date(monthStart).toLocaleString(safeLocale(locale) ?? 'en-GB', {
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
  const weekFirst = weekFirstDay(cursor, first);
  const heading =
    mode === 'month'
      ? monthName
      : mode === 'day'
        ? dateText(cursor)
        : `${dateText(weekFirst)} - ${dateText(weekFirst + 6 * DAY_MS)}`;

  const series: SeriesFields | null = recurrenceField ? { dateField, endField, recurrenceField, exceptionField } : null;
  /** Writes what a plan says, as the callbacks the user gave. */
  const runAction = (row: GridRow<T>, action: SeriesAction) => {
    if (action.remove) onDeleteItem?.(row.id);
    if (action.edit) onEditItem?.(row.id, action.edit);
    if (action.create) onCreateItem?.(action.create);
  };
  /** Takes the scope from the prop, or asks. A scope the callbacks cannot write becomes the whole series. */
  const chooseScope = (kind: 'edit' | 'delete', occ: OccurrenceRef, run: (scope: OccurrenceScope) => void) => {
    const choice = scopeChoice(kind, { canEdit: Boolean(onEditItem), canCreate: Boolean(onCreateItem), canDelete: Boolean(onDeleteItem) }, series, occurrenceScope, occ);
    if ('scope' in choice) return run(choice.scope);
    setScopeAsk({ kind, ...choice.ask, run });
  };
  /** A change to one occurrence of a repeating event. `all` is what writing it to the series row looks like. */
  const changeOccurrence = (row: GridRow<T>, occ: OccurrenceRef, next: { startMs: number; endMs: number }, all: Rec) => {
    chooseScope('edit', occ, (scope) => {
      const plan = occurrenceEdit(row.data as Rec, series, occ, next, all, scope);
      if (plan) runAction(row, plan);
      else onEditItem?.(row.id, all);
    });
  };
  /** The box of one occurrence was saved: a change to the rule is to the series, any other asks which occurrences it reaches */
  const editOccurrence = (row: GridRow<T>, occ: OccurrenceRef, changes: Rec) => {
    const { next, all, series: wholeSeries } = occurrenceBoxChanges(row.data as Rec, { dateField, endField, recurrenceField }, occ, changes);
    if (wholeSeries) onEditItem?.(row.id, all);
    else changeOccurrence(row, occ, next, all);
  };
  const deleteOccurrence = (row: GridRow<T>, occ: OccurrenceRef) => {
    chooseScope('delete', occ, (scope) => {
      if (scope === 'all' || !series) onDeleteItem?.(row.id);
      else {
        const plan = planOccurrenceDelete(row.data as Rec, series, occ, scope);
        if (plan) runAction(row, plan);
      }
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
    onEditItem?.(row.id, moveChanges(rec, { dateField, endField }, days));
  };

  /** Moves one occurrence of a repeating event by whole days. */
  const moveOccurrence = (row: GridRow<T>, occ: OccurrenceRef, days: number) => {
    const { next, all } = occurrenceMove(row.data as Rec, { dateField, endField }, occ, days);
    changeOccurrence(row, occ, next, all);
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
    setSaid(calendarAnnouncement(ev.title, dateText(to), t));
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
      <div role="status" aria-live="polite" style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap' }}>
        {said}
      </div>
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
            announce={setSaid}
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
        onEditOccurrence={series ? editOccurrence : undefined}
        occurrenceRecord={(rec, occ) => occurrenceBoxRecord(rec, { dateField, endField }, occ)}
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
    return newDayValues({ dateField, endField }, ms);
  }
}

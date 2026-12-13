'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { ColumnKey, GridRow, RowId } from '@cobalt-grid/core';
import type { Translate } from './grid/locale.js';
import type { OccurrenceRef } from './recurringEdit.js';
import { DAY_MS, MIN_MS, formatLike, layoutLanes, occurrencesIn, snapToSlot, type Occurrence } from './calendarTime.js';

type Rec = Record<string, unknown>;

export interface CalendarTimeGridProps<T> {
  rows: GridRow<T>[];
  mode: 'week' | 'day';
  /** The day shown, or a day of the week shown, as milliseconds at midnight. */
  cursor: number;
  /** First day of the week, 0 to 6. */
  weekStart: number;
  titleField: ColumnKey;
  dateField: ColumnKey;
  endField?: ColumnKey;
  resourceField?: ColumnKey;
  resources?: string[];
  recurrenceField?: ColumnKey;
  exceptionField?: ColumnKey;
  slotMinutes: number;
  dayStartHour: number;
  dayEndHour: number;
  locale?: string;
  t: Translate;
  canEdit: boolean;
  canOpen: boolean;
  canCreate: boolean;
  onOpen: (row: GridRow<T>, occ?: OccurrenceRef) => void;
  /** A change to one occurrence of a repeating event. `all` is the change that moves the whole series. */
  onChangeOccurrence: (row: GridRow<T>, occ: OccurrenceRef, next: { startMs: number; endMs: number }, all: Rec) => void;
  onCreate: (slot: { startMs: number; endMs: number; resource?: string }) => void;
  onChange: (rowId: RowId, changes: Rec) => void;
  refocus: (rowId: RowId) => void;
  colors: string[];
}

const SLOT_PX = 22;
const round2 = (n: number) => Math.round(n * 100) / 100;
const HEADER_PX = 34;
const GUTTER_PX = 52;

interface Column {
  key: string;
  day: number;
  resource: string | null;
  label: string;
  /** In the week with resources: the label of the day this column sits under. */
  dayLabel?: string;
}

interface Drag {
  occ: Occurrence<unknown>;
  mode: 'move' | 'resize';
  x: number;
  y: number;
  moved: boolean;
  startMs: number;
  endMs: number;
  /** The column the pointer is in. */
  col: number;
  /** The column the event was in. */
  fromCol: number;
}

const refOf = (o: Occurrence<unknown>): OccurrenceRef => ({ startMs: o.startMs, allDay: o.allDay, rowStartMs: o.rowStartMs, rowEndMs: o.rowEndMs });

const resourceOf = (rec: Rec, field: ColumnKey | undefined): string => {
  if (!field) return '';
  const v = rec[field];
  const first = Array.isArray(v) ? v[0] : v;
  return first === null || first === undefined ? '' : String(first).trim();
};

export default function CalendarTimeGrid<T>(props: CalendarTimeGridProps<T>) {
  const { rows, mode, cursor, weekStart, titleField, dateField, endField, resourceField, recurrenceField, exceptionField, slotMinutes, t, locale, colors } = props;
  const slot = Math.max(5, Math.min(120, Math.floor(slotMinutes) || 30));
  const startMin = Math.max(0, Math.min(23, Math.floor(props.dayStartHour))) * 60;
  const endMin = Math.max(startMin / 60 + 1, Math.min(24, Math.floor(props.dayEndHour))) * 60;
  const slots = Math.ceil((endMin - startMin) / slot);
  const bodyH = slots * SLOT_PX;
  const pxPerMin = SLOT_PX / slot;
  const rootRef = useRef<HTMLDivElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const dragRef = useRef<Drag | null>(null);
  dragRef.current = drag;
  // Takes the window listeners of a drag away: for an end, a cancel, a new drag and unmounting
  const stopDrag = useRef<(() => void) | null>(null);
  useEffect(() => () => stopDrag.current?.(), []);

  const fmt = useMemo(() => {
    const loc = (() => {
      try {
        return locale && Intl.DateTimeFormat.supportedLocalesOf(locale).length > 0 ? locale : 'en-US';
      } catch {
        return 'en-US';
      }
    })();
    return {
      head: new Intl.DateTimeFormat(loc, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }),
      time: new Intl.DateTimeFormat(loc, { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' }),
      hour: new Intl.DateTimeFormat(loc, { hour: 'numeric', timeZone: 'UTC' }),
      long: new Intl.DateTimeFormat(loc, { dateStyle: 'long', timeZone: 'UTC' }),
    };
  }, [locale]);

  const days = useMemo(() => {
    if (mode === 'day') return [cursor];
    const first = cursor - ((new Date(cursor).getUTCDay() - weekStart + 7) % 7) * DAY_MS;
    return Array.from({ length: 7 }, (_, i) => first + i * DAY_MS);
  }, [mode, cursor, weekStart]);
  const from = days[0];
  const to = days[days.length - 1] + DAY_MS;

  const occs = useMemo(
    () => occurrencesIn(rows, { dateField, endField, recurrenceField, exceptionField }, from, to, 60),
    [rows, dateField, endField, recurrenceField, exceptionField, from, to]
  );

  const columns = useMemo<Column[]>(() => {
    if (!resourceField) return days.map((day) => ({ key: String(day), day, resource: null, label: fmt.head.format(new Date(day)) }));
    const seen: string[] = [];
    for (const r of props.resources ?? []) if (!seen.includes(r)) seen.push(r);
    let unassigned = false;
    for (const o of occs) {
      const r = resourceOf(o.row.data as Rec, resourceField);
      if (!r) unassigned = true;
      else if (!seen.includes(r) && !props.resources) seen.push(r);
    }
    const names: Array<string | null> = [...seen];
    if (unassigned || names.length === 0) names.push(null);
    // The day view has a column for each resource. The week view has them for each day, side by side.
    return days.flatMap((day) =>
      names.map((r) => ({
        key: `${day}:r:${r ?? ''}`,
        day,
        resource: r ?? '',
        label: r ?? t('calUnassigned'),
        dayLabel: mode === 'week' ? fmt.head.format(new Date(day)) : undefined,
      }))
    );
  }, [mode, resourceField, days, occs, props.resources, fmt, t]);
  const weekWithResources = mode === 'week' && !!resourceField;
  const perDay = weekWithResources ? columns.filter((c) => c.day === days[0]).length : 1;

  // Scrolls to the working morning when it opens
  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = Math.max(0, (8 * 60 - startMin) * pxPerMin);
    // Once, when the grid appears
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The events of a column: timed ones, clipped to the day
  const timed = columns.map((c) => {
    const dayStart = c.day;
    const list = occs.filter((o) => {
      if (o.allDay) return false;
      // Only what falls in the hours shown
      if (o.startMs >= dayStart + endMin * MIN_MS || o.endMs <= dayStart + startMin * MIN_MS) return false;
      return c.resource === null || c.resource === resourceOf(o.row.data as Rec, resourceField);
    });
    const spans = list.map((o) => ({ start: Math.max(o.startMs, dayStart), end: Math.min(o.endMs, dayStart + DAY_MS) }));
    const lanes = layoutLanes(spans);
    return list.map((o, i) => ({ o, ...lanes[i] }));
  });
  const allDay = columns.map((c) =>
    occs.filter((o) => o.allDay && o.startMs < c.day + DAY_MS && o.endMs > c.day && (c.resource === null || c.resource === resourceOf(o.row.data as Rec, resourceField)))
  );
  const hasAllDay = allDay.some((l) => l.length > 0);

  const colorOf = (row: GridRow<T>) => colors[rows.indexOf(row) % colors.length] ?? colors[0];
  const timeText = (ms: number) => fmt.time.format(new Date(ms));
  const label = (o: Occurrence<T>) => {
    const rec = o.row.data as Rec;
    const who = resourceOf(rec, resourceField);
    const base = `${String(rec[titleField] ?? o.row.id)}, ${o.allDay ? fmt.long.format(new Date(o.startMs)) : `${fmt.long.format(new Date(o.startMs))} ${timeText(o.startMs)} - ${timeText(o.endMs)}`}`;
    return (who ? `${base}, ${who}` : base) + (o.recurring ? `, ${t('calRepeats')}` : '');
  };

  /** Writes a change of an occurrence as a change of the row: a repeating event moves as a whole. */
  const commit = (o: Occurrence<T>, startMs: number, endMs: number, resource?: string) => {
    const rec = o.row.data as Rec;
    const shift = startMs - o.startMs;
    const changes: Rec = {};
    if (shift !== 0) changes[dateField] = formatLike(rec[dateField], o.rowStartMs + shift);
    const lengthChange = endMs - startMs - (o.endMs - o.startMs);
    if (endField && (shift !== 0 || lengthChange !== 0)) changes[endField] = formatLike(rec[endField] ?? rec[dateField], o.rowEndMs + shift + lengthChange);
    if (resourceField && resource !== undefined && resource !== resourceOf(rec, resourceField)) changes[resourceField] = resource === '' ? null : resource;
    if (Object.keys(changes).length === 0) return;
    if (o.recurring) props.onChangeOccurrence(o.row, refOf(o), { startMs, endMs }, changes);
    else props.onChange(o.row.id, changes);
  };

  const columnAt = (clientX: number, fallback: number): number => {
    const els = rootRef.current?.querySelectorAll<HTMLElement>('[data-col]');
    if (!els) return fallback;
    for (const el of Array.from(els)) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && clientX >= r.left && clientX < r.right) return Number(el.dataset.col);
    }
    return fallback;
  };

  const startDrag = (e: React.PointerEvent | React.MouseEvent, o: Occurrence<T>, kind: 'move' | 'resize', col: number) => {
    if (!props.canEdit || (e.button !== undefined && e.button !== 0)) return;
    e.stopPropagation();
    stopDrag.current?.();
    const start: Drag = { occ: o as Occurrence<unknown>, mode: kind, x: e.clientX, y: e.clientY, moved: false, startMs: o.startMs, endMs: o.endMs, col, fromCol: col };
    dragRef.current = start;
    setDrag(start);
    const move = (ev: MouseEvent) => {
      const d = dragRef.current;
      if (!d) return;
      const dy = ev.clientY - d.y;
      if (!d.moved && Math.abs(dy) < 3 && Math.abs(ev.clientX - d.x) < 3) return;
      const delta = (dy / pxPerMin) * MIN_MS;
      let next: Drag;
      if (d.mode === 'resize') {
        next = { ...d, moved: true, endMs: Math.max(d.occ.startMs + slot * MIN_MS, snapToSlot(d.occ.endMs + delta, slot)) };
      } else {
        const col = columnAt(ev.clientX, d.col);
        const dayShift = columns[col].day - columns[d.fromCol].day;
        const startMs = snapToSlot(d.occ.startMs + delta, slot) + dayShift;
        next = { ...d, moved: true, startMs, endMs: startMs + (d.occ.endMs - d.occ.startMs), col };
      }
      dragRef.current = next;
      setDrag(next);
    };
    const detach = () => {
      window.removeEventListener('pointermove', move as EventListener);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      if (stopDrag.current === detach) stopDrag.current = null;
    };
    const cancel = () => {
      detach();
      dragRef.current = null;
      setDrag(null);
    };
    const up = () => {
      detach();
      const d = dragRef.current;
      dragRef.current = null;
      setDrag(null);
      if (!d) return;
      if (!d.moved) {
        if (props.canOpen) props.onOpen(o.row, o.recurring ? refOf(o) : undefined);
        return;
      }
      props.refocus(o.row.id);
      const resource = resourceField ? (columns[d.col]?.resource ?? undefined) : undefined;
      commit(o, d.startMs, d.endMs, resource ?? undefined);
    };
    window.addEventListener('pointermove', move as EventListener);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    stopDrag.current = detach;
  };

  const onEventKey = (e: React.KeyboardEvent, o: Occurrence<T>, col: number) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (props.canOpen) props.onOpen(o.row, o.recurring ? refOf(o) : undefined);
      return;
    }
    if (!e.altKey || !props.canEdit || !e.key.startsWith('Arrow')) return;
    e.preventDefault();
    props.refocus(o.row.id);
    const step = slot * MIN_MS;
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      const d = e.key === 'ArrowUp' ? -step : step;
      if (e.shiftKey) {
        if (endField) commit(o, o.startMs, Math.max(o.startMs + step, o.endMs + d));
      } else commit(o, o.startMs + d, o.endMs + d);
      return;
    }
    const dir = e.key === 'ArrowRight' ? 1 : -1;
    const rtl = e.currentTarget instanceof HTMLElement && getComputedStyle(e.currentTarget).direction === 'rtl';
    const sign = rtl ? -dir : dir;
    if (mode === 'week') commit(o, o.startMs + sign * DAY_MS, o.endMs + sign * DAY_MS);
    else if (resourceField) {
      const target = columns[Math.max(0, Math.min(columns.length - 1, col + sign))];
      commit(o, o.startMs, o.endMs, target.resource ?? undefined);
    }
  };

  const slotClick = (e: React.MouseEvent, c: Column) => {
    if (!props.canCreate || e.target !== e.currentTarget) return;
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const index = Math.max(0, Math.min(slots - 1, Math.floor((e.clientY - rect.top) / SLOT_PX)));
    const start = c.day + (startMin + index * slot) * MIN_MS;
    props.onCreate({ startMs: start, endMs: start + slot * MIN_MS, resource: c.resource ?? undefined });
  };

  const hours = Array.from({ length: Math.ceil((endMin - startMin) / 60) }, (_, i) => startMin / 60 + i);
  const template = `${GUTTER_PX}px repeat(${columns.length}, minmax(${mode === 'day' ? 120 : weekWithResources ? 64 : 90}px, 1fr))`;

  return (
    <div ref={rootRef} data-time-grid={mode} style={{ border: '1px solid var(--cg-border, rgba(148,163,184,0.16))', borderRadius: 8, overflow: 'hidden' }}>
      <div ref={scrollRef} style={{ maxHeight: 560, overflow: 'auto', position: 'relative' }}>
        <div style={{ display: 'grid', gridTemplateColumns: template, position: 'sticky', top: 0, zIndex: 5, background: 'var(--cg-header-bg, #141a29)', borderBottom: '1px solid var(--cg-border-strong, rgba(148,163,184,0.28))' }}>
          <div style={weekWithResources ? { gridRow: 'span 2' } : undefined} />
          {weekWithResources
            ? days.map((day) => (
                <div key={day} data-day-head={new Date(day).toISOString().slice(0, 10)} style={{ gridColumn: `span ${perDay}`, height: HEADER_PX * 0.75, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 11.5, fontWeight: 600, borderInlineStart: '1px solid var(--cg-border)' }}>
                  {fmt.head.format(new Date(day))}
                </div>
              ))
            : null}
          {columns.map((c) => (
            <div key={c.key} data-col-head={c.key} style={{ height: weekWithResources ? HEADER_PX * 0.75 : HEADER_PX, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: weekWithResources ? 10.5 : 11.5, fontWeight: weekWithResources ? 500 : 600, borderInlineStart: '1px solid var(--cg-border)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {c.label}
            </div>
          ))}
        </div>
        {hasAllDay && (
          <div data-all-day style={{ display: 'grid', gridTemplateColumns: template, borderBottom: '1px solid var(--cg-border-strong, rgba(148,163,184,0.28))' }}>
            <div style={{ fontSize: 10, color: 'var(--cg-text-muted, #94a3b8)', padding: 4 }}>{t('calAllDay')}</div>
            {columns.map((c, i) => (
              <div key={c.key} style={{ minHeight: 22, padding: 2, display: 'flex', flexDirection: 'column', gap: 2, borderInlineStart: '1px solid var(--cg-border)' }}>
                {allDay[i].map((o) => (
                  <div
                    key={`${String(o.row.id)}-${o.startMs}`}
                    data-item-id={String(o.row.id)}
                    data-all-day-event
                    role={props.canOpen ? 'button' : undefined}
                    tabIndex={props.canOpen ? 0 : undefined}
                    aria-label={label(o)}
                    onClick={() => props.canOpen && props.onOpen(o.row, o.recurring ? refOf(o) : undefined)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        if (props.canOpen) props.onOpen(o.row, o.recurring ? refOf(o) : undefined);
                      }
                    }}
                    style={{ fontSize: 10.5, padding: '1px 6px', borderRadius: 4, background: `${colorOf(o.row)}2b`, borderInlineStart: `3px solid ${colorOf(o.row)}`, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', cursor: props.canOpen ? 'pointer' : undefined }}
                  >
                    {String((o.row.data as Rec)[titleField] ?? o.row.id)}
                  </div>
                ))}
              </div>
            ))}
          </div>
        )}
        <div style={{ display: 'grid', gridTemplateColumns: template, position: 'relative' }}>
          <div style={{ position: 'relative', height: bodyH }}>
            {hours.map((h) => (
              <div key={h} style={{ position: 'absolute', top: (h * 60 - startMin) * pxPerMin - 6, insetInlineEnd: 6, fontSize: 10, color: 'var(--cg-text-muted, #94a3b8)' }}>
                {h === startMin / 60 ? '' : fmt.hour.format(new Date(Date.UTC(2000, 0, 1, h)))}
              </div>
            ))}
          </div>
          {columns.map((c, ci) => (
            <div
              key={c.key}
              data-col={ci}
              data-col-day={new Date(c.day).toISOString().slice(0, 10)}
              data-col-resource={c.resource ?? undefined}
              onClick={(e) => slotClick(e, c)}
              style={{
                position: 'relative',
                height: bodyH,
                borderInlineStart: '1px solid var(--cg-border, rgba(148,163,184,0.16))',
                backgroundImage: `repeating-linear-gradient(to bottom, transparent 0, transparent ${SLOT_PX - 1}px, var(--cg-border, rgba(148,163,184,0.12)) ${SLOT_PX - 1}px, var(--cg-border, rgba(148,163,184,0.12)) ${SLOT_PX}px)`,
                cursor: props.canCreate ? 'cell' : undefined,
              }}
            >
              {timed[ci].map(({ o, lane, lanes }) => {
                const dragging = drag && drag.occ.row === o.row && drag.occ.startMs === o.startMs ? drag : null;
                const s = dragging ? dragging.startMs : o.startMs;
                const en = dragging ? dragging.endMs : o.endMs;
                const showCol = dragging && dragging.col !== ci;
                if (showCol) return null;
                const dayStart = c.day;
                const top = round2(Math.max(0, ((Math.max(s, dayStart) - dayStart) / MIN_MS - startMin) * pxPerMin));
                const bottom = Math.min(bodyH, ((Math.min(en, dayStart + DAY_MS) - dayStart) / MIN_MS - startMin) * pxPerMin);
                const height = round2(Math.max(SLOT_PX * 0.7, bottom - top));
                const color = colorOf(o.row);
                return (
                  <div
                    key={`${String(o.row.id)}-${o.startMs}`}
                    data-item-id={String(o.row.id)}
                    data-event-start={new Date(s).toISOString().slice(0, 16)}
                    data-event-end={new Date(en).toISOString().slice(0, 16)}
                    data-recurring={o.recurring ? 'true' : undefined}
                    role={props.canOpen ? 'button' : undefined}
                    tabIndex={props.canOpen ? 0 : undefined}
                    aria-label={label(o)}
                    onClick={(e) => e.stopPropagation()}
                    onPointerDown={(e) => startDrag(e, o, 'move', ci)}
                    onKeyDown={(e) => onEventKey(e, o, ci)}
                    style={{
                      position: 'absolute',
                      top,
                      height,
                      insetInlineStart: `calc(${(lane / lanes) * 100}% + 1px)`,
                      width: `calc(${100 / lanes}% - 3px)`,
                      boxSizing: 'border-box',
                      padding: '2px 5px',
                      borderRadius: 5,
                      overflow: 'hidden',
                      fontSize: 10.5,
                      lineHeight: '13px',
                      color: 'var(--cg-text, #f8fafc)',
                      background: `${color}${dragging ? '55' : '3a'}`,
                      borderInlineStart: `3px solid ${color}`,
                      cursor: props.canEdit ? 'grab' : props.canOpen ? 'pointer' : undefined,
                      touchAction: props.canEdit ? 'none' : undefined,
                      zIndex: dragging ? 4 : 2,
                    }}
                  >
                    <div style={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {o.recurring ? '↻ ' : ''}
                      {String((o.row.data as Rec)[titleField] ?? o.row.id)}
                    </div>
                    {height >= SLOT_PX * 1.6 && <div style={{ opacity: 0.8 }}>{`${timeText(s)} - ${timeText(en)}`}</div>}
                    {props.canEdit && endField && (
                      <div
                        data-resize-handle
                        aria-hidden="true"
                        onPointerDown={(e) => startDrag(e, o, 'resize', ci)}
                        style={{ position: 'absolute', insetInline: 0, bottom: 0, height: 6, cursor: 'ns-resize', touchAction: 'none' }}
                      />
                    )}
                  </div>
                );
              })}
              {drag && drag.moved && drag.col === ci && !timed[ci].some(({ o }) => o.row === drag.occ.row && o.startMs === drag.occ.startMs) && (
                <DragGhost drag={drag} dayStart={c.day} startMin={startMin} pxPerMin={pxPerMin} bodyH={bodyH} title={String((drag.occ.row.data as Rec)[titleField] ?? drag.occ.row.id)} color={colorOf(drag.occ.row as GridRow<T>)} />
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/** The event while it is dragged into a column other than its own. */
function DragGhost({ drag, dayStart, startMin, pxPerMin, bodyH, title, color }: { drag: Drag; dayStart: number; startMin: number; pxPerMin: number; bodyH: number; title: string; color: string }) {
  const top = Math.max(0, ((drag.startMs - dayStart) / MIN_MS - startMin) * pxPerMin);
  const bottom = Math.min(bodyH, ((drag.endMs - dayStart) / MIN_MS - startMin) * pxPerMin);
  return (
    <div
      data-drag-ghost
      data-event-start={new Date(drag.startMs).toISOString().slice(0, 16)}
      style={{ position: 'absolute', top, height: Math.max(12, bottom - top), insetInline: 1, borderRadius: 5, padding: '2px 5px', fontSize: 10.5, background: `${color}55`, borderInlineStart: `3px solid ${color}`, pointerEvents: 'none', zIndex: 4 }}
    >
      {title}
    </div>
  );
}

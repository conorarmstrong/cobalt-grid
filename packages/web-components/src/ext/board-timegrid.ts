import {
  DAY_MS,
  MIN_MS,
  SLOT_PX,
  dragTimes,
  occurrenceChanges,
  occurrenceRef,
  resourceOf,
  slotAt,
  timeGridBounds,
  timeGridCells,
  timeGridColumns,
  timeGridDays,
  timeGridOccurrences,
  timeKeyMove,
  BAR_PALETTE,
  type CalendarFields,
  type Occurrence,
  type OccurrenceRef,
} from '@cobalt-grid/core/internal/lazy';
import { calendarAnnouncement } from '@cobalt-grid/dom/announce-more';
import type { GridRow, RowId } from '@cobalt-grid/core';
import type { Translate } from '../locale.js';
import { isRtl } from './board-ui.js';
import { h } from './h.js';

// The week and day views of the element's calendar: the hours of each day in columns, events placed by their times and side by side where
// they overlap, a column for each resource, and moving and resizing by pointer or by Alt and an arrow key. The columns, the places and the
// changes a move writes are the React calendar's, from `@cobalt-grid/core/internal/lazy`.

type Rec = Record<string, unknown>;
type Row = GridRow<Rec>;

const GUTTER_PX = 52;

export interface TimeGridArgs {
  rows: Row[];
  mode: 'week' | 'day';
  cursor: number;
  weekStart: number;
  fields: CalendarFields;
  resources?: string[];
  slotMinutes: number;
  dayStartHour: number;
  dayEndHour: number;
  /** Where the hours are scrolled to. Default the working morning. */
  scrollTop?: number;
  locale?: string;
  t: Translate;
  canEdit: boolean;
  canOpen: boolean;
  canCreate: boolean;
  onOpen(row: Row, occ?: OccurrenceRef): void;
  onChangeOccurrence(row: Row, occ: OccurrenceRef, next: { startMs: number; endMs: number }, all: Rec): void;
  onCreate(slot: { startMs: number; endMs: number; resource?: string }): void;
  onChange(rowId: RowId, changes: Rec): void;
  /** Says a move out loud */
  announce(text: string): void;
}

interface Drag {
  occ: Occurrence<Rec>;
  mode: 'move' | 'resize';
  x: number;
  y: number;
  moved: boolean;
  startMs: number;
  endMs: number;
  col: number;
  fromCol: number;
}

/** Builds a time grid. `redraw` rebuilds it, as a drag changes what it shows. */
export function timeGrid(args: TimeGridArgs): { node: HTMLElement; dispose(): void } {
  const { fields, t } = args;
  const { slot, startMin, endMin, slots, bodyH, pxPerMin } = timeGridBounds(args.slotMinutes, args.dayStartHour, args.dayEndHour);
  const loc = (() => {
    try {
      return args.locale && Intl.DateTimeFormat.supportedLocalesOf(args.locale).length > 0 ? args.locale : 'en-GB';
    } catch {
      return 'en-GB';
    }
  })();
  const fmt = {
    head: new Intl.DateTimeFormat(loc, { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }),
    time: new Intl.DateTimeFormat(loc, { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' }),
    hour: new Intl.DateTimeFormat(loc, { hour: 'numeric', timeZone: 'UTC' }),
    long: new Intl.DateTimeFormat(loc, { dateStyle: 'long', timeZone: 'UTC' }),
  };
  const days = timeGridDays(args.mode, args.cursor, args.weekStart);
  const occs = timeGridOccurrences(args.rows, fields, days);
  const columns = timeGridColumns({ mode: args.mode, days, occs, resourceField: fields.resourceField, resources: args.resources, dayLabel: (d) => fmt.head.format(new Date(d)), unassigned: t('calUnassigned') });
  const { timed, allDay } = timeGridCells(columns, occs, { startMin, endMin }, fields.resourceField);
  const weekWithResources = args.mode === 'week' && !!fields.resourceField;
  const perDay = weekWithResources ? columns.filter((c) => c.day === days[0]).length : 1;
  const template = `${GUTTER_PX}px repeat(${columns.length}, minmax(${args.mode === 'day' ? 120 : weekWithResources ? 64 : 90}px, 1fr))`;

  const root = h('div', { class: 'cg-tg', 'data-time-grid': args.mode });
  const scroll = h('div', { class: 'cg-tg-scroll' });
  root.append(scroll);
  let drag: Drag | null = null;
  let stop: (() => void) | null = null;

  const colorOf = (row: Row) => BAR_PALETTE[args.rows.indexOf(row) % BAR_PALETTE.length].solid;
  const timeText = (ms: number) => fmt.time.format(new Date(ms));
  const titleOf = (o: Occurrence<Rec>) => String(o.row.data[fields.titleField] ?? o.row.id);
  const label = (o: Occurrence<Rec>) => {
    const who = resourceOf(o.row.data, fields.resourceField);
    const base = `${titleOf(o)}, ${o.allDay ? fmt.long.format(new Date(o.startMs)) : `${fmt.long.format(new Date(o.startMs))} ${timeText(o.startMs)} - ${timeText(o.endMs)}`}`;
    return (who ? `${base}, ${who}` : base) + (o.recurring ? `, ${t('calRepeats')}` : '');
  };
  /** What a timed event says beyond the text drawn in it, for its accessible name, which must hold the drawn text */
  const more = (o: Occurrence<Rec>, drawnTime: boolean) => {
    const who = resourceOf(o.row.data, fields.resourceField);
    return `, ${fmt.long.format(new Date(o.startMs))}${drawnTime ? '' : ` ${timeText(o.startMs)} - ${timeText(o.endMs)}`}${who ? `, ${who}` : ''}${o.recurring ? `, ${t('calRepeats')}` : ''}`;
  };
  const iso = (ms: number) => new Date(ms).toISOString();

  const commit = (o: Occurrence<Rec>, startMs: number, endMs: number, resource?: string) => {
    const changes = occurrenceChanges(o, startMs, endMs, resource, fields);
    if (Object.keys(changes).length === 0) return;
    if (o.recurring) args.onChangeOccurrence(o.row, occurrenceRef(o), { startMs, endMs }, changes);
    else args.onChange(o.row.id, changes);
    args.announce(calendarAnnouncement(titleOf(o), `${fmt.long.format(new Date(startMs))} ${timeText(startMs)}`, t));
  };

  const columnAt = (clientX: number, fallback: number): number => {
    for (const el of Array.from(root.querySelectorAll<HTMLElement>('[data-col]'))) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && clientX >= r.left && clientX < r.right) return Number(el.dataset.col);
    }
    return fallback;
  };

  const startDrag = (e: PointerEvent, o: Occurrence<Rec>, kind: 'move' | 'resize', col: number) => {
    if (!args.canEdit || e.button !== 0) return;
    e.stopPropagation();
    stop?.();
    drag = { occ: o, mode: kind, x: e.clientX, y: e.clientY, moved: false, startMs: o.startMs, endMs: o.endMs, col, fromCol: col };
    const move = (ev: PointerEvent) => {
      const d = drag;
      if (!d) return;
      const dy = ev.clientY - d.y;
      if (!d.moved && Math.abs(dy) < 3 && Math.abs(ev.clientX - d.x) < 3) return;
      const delta = (dy / pxPerMin) * MIN_MS;
      if (d.mode === 'resize') drag = { ...d, moved: true, ...dragTimes('resize', d.occ, delta, 0, slot) };
      else {
        const c = columnAt(ev.clientX, d.col);
        drag = { ...d, moved: true, ...dragTimes('move', d.occ, delta, columns[c].day - columns[d.fromCol].day, slot), col: c };
      }
      build();
    };
    const detach = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
      if (stop === detach) stop = null;
    };
    const cancel = () => {
      detach();
      drag = null;
      build();
    };
    const up = () => {
      detach();
      const d = drag;
      drag = null;
      if (!d) return;
      if (!d.moved) {
        build();
        if (args.canOpen) args.onOpen(o.row, o.recurring ? occurrenceRef(o) : undefined);
        return;
      }
      build();
      const resource = fields.resourceField ? (columns[d.col]?.resource ?? undefined) : undefined;
      commit(o, d.startMs, d.endMs, resource ?? undefined);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    stop = detach;
    build();
  };

  const onEventKey = (e: KeyboardEvent, o: Occurrence<Rec>, col: number) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (args.canOpen) args.onOpen(o.row, o.recurring ? occurrenceRef(o) : undefined);
      return;
    }
    if (!e.altKey || !args.canEdit || !e.key.startsWith('Arrow')) return;
    e.preventDefault();
    const rtl = isRtl(e.currentTarget);
    const dir = e.key === 'ArrowRight' ? 1 : -1;
    const plan = timeKeyMove({
      key: e.key,
      shift: e.shiftKey,
      sign: rtl ? -dir : dir,
      mode: args.mode,
      slotMinutes: slot,
      hasEnd: Boolean(fields.endField),
      hasResources: Boolean(fields.resourceField),
      startMs: o.startMs,
      endMs: o.endMs,
      column: col,
      columns: columns.length,
    });
    if (!plan) return;
    commit(o, plan.startMs, plan.endMs, plan.column === undefined ? undefined : (columns[plan.column].resource ?? undefined));
  };

  const build = () => {
    const before = scroll.scrollTop;
    const heads = h('div', { class: 'cg-tg-row cg-tg-heads' });
    heads.style.gridTemplateColumns = template;
    const corner = h('div');
    if (weekWithResources) corner.style.gridRow = 'span 2';
    heads.append(corner);
    if (weekWithResources) {
      for (const day of days) {
        const d = h('div', { class: 'cg-tg-head', 'data-day-head': iso(day).slice(0, 10) }, fmt.head.format(new Date(day)));
        d.style.gridColumn = `span ${perDay}`;
        d.style.height = '25px';
        heads.append(d);
      }
    }
    for (const c of columns) {
      const d = h('div', { class: 'cg-tg-head', 'data-col-head': c.key }, c.label);
      if (weekWithResources) {
        d.style.height = '25px';
        d.style.fontSize = '10.5px';
        d.style.fontWeight = '500';
      }
      heads.append(d);
    }
    const parts: HTMLElement[] = [heads];

    if (allDay.some((l) => l.length > 0)) {
      const row = h('div', { class: 'cg-tg-row cg-tg-allday', 'data-all-day': true });
      row.style.gridTemplateColumns = template;
      row.append(h('div', { class: 'cg-tg-allday-label' }, t('calAllDay')));
      columns.forEach((c, i) => {
        const col = h('div', { class: 'cg-tg-allday-col' });
        for (const o of allDay[i]) {
          const ev = h('div', { class: 'cg-tg-allday-ev', 'data-item-id': String(o.row.id), 'data-all-day-event': true, role: args.canOpen ? 'button' : 'group', tabindex: args.canOpen ? 0 : undefined, 'aria-label': label(o) }, titleOf(o));
          ev.style.setProperty('--cg-ev', colorOf(o.row));
          if (args.canOpen) {
            ev.style.cursor = 'pointer';
            ev.addEventListener('click', () => args.onOpen(o.row, o.recurring ? occurrenceRef(o) : undefined));
            ev.addEventListener('keydown', (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                args.onOpen(o.row, o.recurring ? occurrenceRef(o) : undefined);
              }
            });
          }
          col.append(ev);
        }
        row.append(col);
      });
      parts.push(row);
    }

    const body = h('div', { class: 'cg-tg-row' });
    body.style.gridTemplateColumns = template;
    body.style.position = 'relative';
    const gutter = h('div', { class: 'cg-tg-gutter' });
    gutter.style.height = `${bodyH}px`;
    const hours = Array.from({ length: Math.ceil((endMin - startMin) / 60) }, (_, i) => startMin / 60 + i);
    for (const hr of hours) {
      const lab = h('div', { class: 'cg-tg-hour' }, hr === startMin / 60 ? '' : fmt.hour.format(new Date(Date.UTC(2000, 0, 1, hr))));
      lab.style.top = `${(hr * 60 - startMin) * pxPerMin - 6}px`;
      gutter.append(lab);
    }
    body.append(gutter);
    columns.forEach((c, ci) => {
      const col = h('div', { class: 'cg-tg-col', 'data-col': ci, 'data-col-day': iso(c.day).slice(0, 10), 'data-col-resource': c.resource ?? undefined, 'data-add': args.canCreate ? '' : undefined });
      col.style.height = `${bodyH}px`;
      col.addEventListener('click', (e) => {
        if (!args.canCreate || e.target !== col) return;
        args.onCreate(slotAt(e.clientY - col.getBoundingClientRect().top, c, { startMin, slot, slots }));
      });
      for (const { o, lane, lanes } of timed[ci]) {
        const dragging = drag && drag.occ.row === o.row && drag.occ.startMs === o.startMs ? drag : null;
        const s = dragging ? dragging.startMs : o.startMs;
        const en = dragging ? dragging.endMs : o.endMs;
        if (dragging && dragging.col !== ci) continue;
        const top = Math.round(Math.max(0, ((Math.max(s, c.day) - c.day) / MIN_MS - startMin) * pxPerMin) * 100) / 100;
        const bottom = Math.min(bodyH, ((Math.min(en, c.day + DAY_MS) - c.day) / MIN_MS - startMin) * pxPerMin);
        const height = Math.round(Math.max(SLOT_PX * 0.7, bottom - top) * 100) / 100;
        const ev = h('div', {
          class: `cg-tg-ev${dragging ? ' cg-drag' : ''}`,
          'data-item-id': String(o.row.id),
          'data-event-start': iso(s).slice(0, 16),
          'data-event-end': iso(en).slice(0, 16),
          'data-recurring': o.recurring ? 'true' : undefined,
          'data-edit': args.canEdit ? '' : undefined,
          'data-open': args.canOpen ? '' : undefined,
          role: args.canOpen ? 'button' : 'group',
          tabindex: args.canOpen ? 0 : undefined,
        });
        ev.style.setProperty('--cg-ev', colorOf(o.row));
        ev.style.top = `${top}px`;
        ev.style.height = `${height}px`;
        ev.style.insetInlineStart = `calc(${(lane / lanes) * 100}% + 1px)`;
        ev.style.width = `calc(${100 / lanes}% - 3px)`;
        // The name is the drawn text and then the rest, so it holds what is drawn, as a name must
        const drawnTime = height >= SLOT_PX * 1.6;
        ev.append(h('div', { class: 'cg-tg-ev-title' }, `${o.recurring ? '↻ ' : ''}${titleOf(o)}`));
        if (drawnTime) ev.append(h('div', { class: 'cg-tg-ev-time' }, `${timeText(s)} - ${timeText(en)}`));
        ev.append(h('span', { class: 'cg-board-live' }, more(o, drawnTime)));
        ev.addEventListener('click', (e) => e.stopPropagation());
        ev.addEventListener('pointerdown', (e) => startDrag(e, o, 'move', ci));
        ev.addEventListener('keydown', (e) => onEventKey(e, o, ci));
        if (args.canEdit && fields.endField) {
          const grip = h('div', { class: 'cg-tg-resize', 'data-resize-handle': true, 'aria-hidden': 'true' });
          grip.addEventListener('pointerdown', (e) => startDrag(e, o, 'resize', ci));
          ev.append(grip);
        }
        col.append(ev);
      }
      if (drag && drag.moved && drag.col === ci && !timed[ci].some(({ o }) => o.row === drag!.occ.row && o.startMs === drag!.occ.startMs)) {
        const top = Math.max(0, ((drag.startMs - c.day) / MIN_MS - startMin) * pxPerMin);
        const bottom = Math.min(bodyH, ((drag.endMs - c.day) / MIN_MS - startMin) * pxPerMin);
        const ghost = h('div', { class: 'cg-tg-ghost', 'data-drag-ghost': true, 'data-event-start': iso(drag.startMs).slice(0, 16) }, titleOf(drag.occ));
        ghost.style.setProperty('--cg-ev', colorOf(drag.occ.row));
        ghost.style.top = `${top}px`;
        ghost.style.height = `${Math.max(12, bottom - top)}px`;
        col.append(ghost);
      }
      body.append(col);
    });
    parts.push(body);
    scroll.replaceChildren(...parts);
    scroll.scrollTop = before;
  };

  build();
  // It opens on the working morning
  scroll.scrollTop = args.scrollTop ?? Math.max(0, (8 * 60 - startMin) * pxPerMin);
  return {
    node: root,
    dispose() {
      stop?.();
    },
  };
}

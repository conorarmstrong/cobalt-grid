import {
  DAY_MS,
  dayOf,
  isoDay,
  itemChanges,
  itemFields,
  localToday,
  monthModel,
  moveChanges,
  newDayValues,
  occurrenceBoxChanges,
  occurrenceBoxRecord,
  occurrenceEdit,
  occurrenceMove,
  planOccurrenceDelete,
  resolveWeekStart,
  safeLocale,
  scopeChoice,
  hasTime,
  wallToLocalText,
  weekdayNames,
  weekFirstDay,
  type CalendarEvent,
  type CalendarFields,
  type CalendarMode,
  type ItemFieldSpec,
  type OccurrenceRef,
  type OccurrenceScope,
  type SeriesAction,
  type SeriesFields,
} from '@cobalt-grid/core/internal/lazy';
import { calendarAnnouncement } from '@cobalt-grid/dom/announce-more';
import type { GridRow, RowId } from '@cobalt-grid/core';
import { arrowStep, findItem, type BoardEnv, type BoardHandle } from './board-ui.js';
import { timeGrid } from './board-timegrid.js';
import { h } from './h.js';
import type { ElementCalendarView } from './types.js';

// The calendar of the element: a month, a week and a day, events that repeat, a move by drag or by Alt and an arrow key, a resize in the
// week and day, and a box to add, change and delete an event. The months, the times, the plans for a repeating event and what the box writes
// are the React `CalendarView`'s, from `@cobalt-grid/core/internal/lazy`.

type Rec = Record<string, unknown>;
type Row = GridRow<Rec>;
type EditTarget = { row: Row; occ?: OccurrenceRef } | { row?: undefined; occ?: undefined; values: Rec };

export function mountCalendar(env: BoardEnv, options: () => ElementCalendarView, locale: () => string | undefined): BoardHandle {
  const { host, t } = env;
  const first = options();
  const today = new Date();
  let mode: CalendarMode = first.view ?? 'month';
  let cursor = dayOf(first.date) ?? Date.UTC(first.year ?? today.getFullYear(), first.month ?? today.getMonth(), 1);
  let curYear = first.year ?? today.getFullYear();
  let curMonth = first.month ?? today.getMonth();
  let drag: { row: Row; from: number | null; occ?: OccurrenceRef } | null = null;
  let closeDialog: (() => void) | null = null;
  let grid: { dispose(): void } | null = null;

  const fieldsOf = (o: ElementCalendarView): CalendarFields => ({ titleField: o.titleField, dateField: o.dateField, endField: o.endField, recurrenceField: o.recurrenceField, exceptionField: o.exceptionField, resourceField: o.resourceField });
  const closeBox = () => {
    closeDialog?.();
    closeDialog = null;
  };
  const dateText = (ms: number) => new Date(ms).toLocaleDateString(safeLocale(locale()) ?? 'en-US', { dateStyle: 'long', timeZone: 'UTC' });

  const emitEdit = (rowId: RowId, changes: Rec) => env.emit('cobalt-item-edit', { rowId, changes });

  /** Writes what a plan says, as events */
  const runAction = (row: Row, action: SeriesAction) => {
    if (action.remove) env.emit('cobalt-item-delete', { rowId: row.id });
    if (action.edit) emitEdit(row.id, action.edit);
    if (action.create) env.emit('cobalt-item-create', { values: action.create });
  };
  const series = (o: ElementCalendarView): SeriesFields | null => (o.recurrenceField ? { dateField: o.dateField, endField: o.endField, recurrenceField: o.recurrenceField, exceptionField: o.exceptionField } : null);
  const abilities = () => ({ canEdit: env.can('edit'), canCreate: env.can('create'), canDelete: env.can('delete') });

  /** Takes the scope from the option, or asks */
  const chooseScope = (kind: 'edit' | 'delete', occ: OccurrenceRef, run: (scope: OccurrenceScope) => void) => {
    const o = options();
    const choice = scopeChoice(kind, abilities(), series(o), o.occurrenceScope ?? 'ask', occ);
    if ('scope' in choice) return run(choice.scope);
    closeBox();
    closeDialog = env.askScope({
      kind,
      ...choice.ask,
      onPick: (scope) => {
        closeBox();
        run(scope);
      },
      onClose: closeBox,
    });
  };
  const changeOccurrence = (row: Row, occ: OccurrenceRef, next: { startMs: number; endMs: number }, all: Rec) => {
    const o = options();
    chooseScope('edit', occ, (scope) => {
      const plan = occurrenceEdit(row.data, series(o), occ, next, all, scope);
      if (plan) runAction(row, plan);
      else emitEdit(row.id, all);
    });
  };
  /** The box of one occurrence was saved: a change to the rule is to the series, any other asks which occurrences it reaches */
  const editOccurrence = (row: Row, occ: OccurrenceRef, changes: Rec) => {
    const o = options();
    const { next, all, series: wholeSeries } = occurrenceBoxChanges(row.data, fieldsOf(o), occ, changes);
    if (wholeSeries) emitEdit(row.id, all);
    else changeOccurrence(row, occ, next, all);
  };
  const deleteOccurrence = (row: Row, occ: OccurrenceRef) => {
    const o = options();
    chooseScope('delete', occ, (scope) => {
      const s = series(o);
      if (scope === 'all' || !s) env.emit('cobalt-item-delete', { rowId: row.id });
      else {
        const plan = planOccurrenceDelete(row.data, s, occ, scope);
        if (plan) runAction(row, plan);
      }
    });
  };

  const move = (row: Row, days: number, day: number, ev?: CalendarEvent<Rec>) => {
    const o = options();
    if (dayOf(row.data[o.dateField]) === null) return emitEdit(row.id, { [o.dateField]: isoDay(day) });
    if (days === 0) return;
    if (ev?.occ) return moveOccurrence(row, ev.occ, days);
    emitEdit(row.id, moveChanges(row.data, { dateField: o.dateField, endField: o.endField }, days));
  };
  const moveOccurrence = (row: Row, occ: OccurrenceRef, days: number) => {
    const o = options();
    const { next, all } = occurrenceMove(row.data, { dateField: o.dateField, endField: o.endField }, occ, days);
    changeOccurrence(row, occ, next, all);
  };

  const showMonthOf = (ms: number) => {
    const d = new Date(ms);
    curYear = d.getUTCFullYear();
    curMonth = d.getUTCMonth();
  };

  /** The box for an event, or for a new one */
  const edit = (target: EditTarget) => {
    const o = options();
    const own: Rec = target.row ? target.row.data : target.values;
    // The box of one occurrence of a repeating event shows that occurrence's own date and end
    const rec: Rec = target.row && target.occ ? occurrenceBoxRecord(own, fieldsOf(o), target.occ) : own;
    const timeEdit = mode !== 'month' && (!target.row || hasTime(rec[o.dateField]));
    const resourceNames = o.resourceField ? (o.resources ?? Array.from(new Set(env.rows().map((r) => String(r.data[o.resourceField!] ?? '').trim()).filter(Boolean)))) : [];
    const specs: ItemFieldSpec[] = [
      { field: o.titleField, type: 'text', required: true },
      { field: o.dateField, type: timeEdit ? 'datetime-local' : 'date' },
      { field: o.endField, type: timeEdit ? 'datetime-local' : 'date' },
      { field: o.resourceField, type: 'text', options: resourceNames.map((r) => ({ value: r, label: r })) },
      { field: o.recurrenceField, type: 'text' },
    ];
    const fields = itemFields(specs, rec, o.fieldLabels);
    const row = target.row;
    closeBox();
    closeDialog = env.openItem({
      heading: t(row ? 'itemEdit' : 'itemAdd'),
      fields,
      range: o.endField ? [o.dateField, o.endField] : undefined,
      onSave: row && !env.can('edit') ? undefined : (text) => {
        closeBox();
        if (row) {
          const changes = itemChanges(fields, text, own);
          if (Object.keys(changes).length === 0) return;
          if (target.occ && o.recurrenceField) editOccurrence(row, target.occ, changes);
          else emitEdit(row.id, changes);
          return;
        }
        const typed = itemChanges(fields.map((f) => ({ ...f, value: '' })), text, {});
        if (env.can('create')) env.emit('cobalt-item-create', { values: Object.fromEntries(Object.entries(typed).filter(([, v]) => v !== null)) });
      },
      onDelete: row && env.can('delete') ? () => {
        closeBox();
        if (target.occ) deleteOccurrence(row, target.occ);
        else env.emit('cobalt-item-delete', { rowId: row.id });
      } : undefined,
      onClose: () => {
        closeBox();
        if (row) findItem(host, String(row.id))?.focus();
      },
    });
  };

  const newTimed = (startMs: number, endMs: number, resource?: string): Rec => {
    const o = options();
    return {
      [o.dateField]: wallToLocalText(startMs),
      ...(o.endField ? { [o.endField]: wallToLocalText(endMs) } : null),
      ...(o.resourceField && resource ? { [o.resourceField]: resource } : null),
    };
  };

  const draw = () => {
    const o = options();
    grid?.dispose();
    grid = null;
    const active = (host.getRootNode() as ShadowRoot | Document).activeElement;
    const focused = active && host.contains(active) ? active.getAttribute('data-item-id') : null;
    const scrollTop = host.querySelector<HTMLElement>('.cg-tg-scroll')?.scrollTop;
    const rows = env.rows();
    const loc = locale();
    const weekStart = resolveWeekStart(loc, o.weekStart) ?? 0;
    const modes = o.views && o.views.length > 0 ? o.views : [o.view ?? 'month'];
    const slotMinutes = o.slotMinutes ?? 30;
    const fields = fieldsOf(o);
    const canOpen = env.can('edit') || env.can('delete');
    const canEdit = env.can('edit');
    const model = monthModel(rows, fields, curYear, curMonth, weekStart);
    const { monthStart, monthEnd, daysInMonth, firstDay, undated, linesOf } = model;
    const monthName = new Date(monthStart).toLocaleString(safeLocale(loc) ?? 'en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
    const weekFirst = weekFirstDay(cursor, weekStart);
    const heading = mode === 'month' ? monthName : mode === 'day' ? dateText(cursor) : `${dateText(weekFirst)} - ${dateText(weekFirst + 6 * DAY_MS)}`;

    const step = (delta: number) => {
      if (mode === 'month') showMonthOf(Date.UTC(curYear, curMonth + delta, 1));
      else cursor += delta * (mode === 'week' ? 7 : 1) * DAY_MS;
      draw();
    };
    const switchTo = (next: CalendarMode) => {
      if (next === mode) return;
      if (next === 'month') showMonthOf(cursor);
      else if (mode === 'month') {
        // A day of the month shown: today when it is in it, else the first
        const now = localToday();
        cursor = now >= monthStart && now <= monthEnd ? now : monthStart;
      }
      mode = next;
      draw();
    };

    const tools = h('div', { class: 'cg-cal-tools' });
    if (modes.length > 1) {
      const group = h('div', { class: 'cg-cal-modes', role: 'group', 'aria-label': t('calendarLabel') });
      for (const m of modes) {
        const b = h('button', { type: 'button', class: 'btn', 'aria-pressed': mode === m, 'data-view-mode': m }, t(m === 'month' ? 'calViewMonth' : m === 'week' ? 'calViewWeek' : 'calViewDay'));
        b.addEventListener('click', () => switchTo(m));
        group.append(b);
      }
      const todayBtn = h('button', { type: 'button', class: 'btn' }, t('calToday'));
      todayBtn.addEventListener('click', () => {
        cursor = localToday();
        showMonthOf(cursor);
        draw();
      });
      tools.append(group, todayBtn);
    }
    if (mode !== 'month' && env.can('create')) {
      const add = h('button', { type: 'button', class: 'btn' }, `+ ${t('itemAdd')}`);
      add.addEventListener('click', () => edit({ values: newTimed(cursor + 9 * 60 * 60_000, cursor + (9 * 60 + slotMinutes) * 60_000) }));
      tools.append(add);
    }
    const prev = h('button', { type: 'button', class: 'btn' }, `‹ ${t('calPrev')}`);
    prev.addEventListener('click', () => step(-1));
    const next = h('button', { type: 'button', class: 'btn' }, `${t('calNext')} ›`);
    next.addEventListener('click', () => step(1));
    tools.append(prev, next);

    const root = h('div', { class: 'cg-cal', role: 'group', 'aria-label': t('calendarLabel') });
    const title = h('strong', { class: 'cg-cal-title', 'aria-live': 'polite' }, heading);
    root.append(h('div', { class: 'cg-cal-head' }, title, tools));

    /** What makes an event one the user can open and drag. `day` is the day it is drawn on, if any. */
    const handles = (node: HTMLElement, ev: CalendarEvent<Rec>, day: number | null, reach: boolean) => {
      node.dataset.itemId = String(ev.row.id);
      if (ev.recurring) node.dataset.recurring = 'true';
      node.addEventListener('click', (e) => {
        e.stopPropagation();
        if (canOpen) edit({ row: ev.row, occ: ev.occ });
      });
      if (canOpen) {
        node.setAttribute('role', 'button');
        node.tabIndex = reach ? 0 : -1;
        node.dataset.open = '';
        node.setAttribute('aria-label', day === null ? ev.title : `${ev.title}, ${dateText(ev.start)}`);
        node.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            edit({ row: ev.row, occ: ev.occ });
            return;
          }
          if (!e.altKey || !canEdit || day === null || !e.key.startsWith('Arrow')) return;
          e.preventDefault();
          const days = e.key === 'ArrowUp' ? -7 : e.key === 'ArrowDown' ? 7 : arrowStep(e);
          // Where the day in hand ends up, as an event can begin in another month
          const to = day + days * DAY_MS;
          if (to < monthStart || to > monthEnd) showMonthOf(to);
          move(ev.row, days, to, ev);
          env.announce(calendarAnnouncement(ev.title, dateText(to), t));
        });
      }
      if (canEdit) {
        node.draggable = true;
        node.addEventListener('dragstart', (e) => {
          e.dataTransfer?.setData('text/plain', ev.title);
          drag = { row: ev.row, from: day, occ: ev.occ };
          node.classList.add('cg-drag');
        });
        node.addEventListener('dragend', () => {
          drag = null;
          node.classList.remove('cg-drag');
          root.querySelectorAll('.cg-over').forEach((n) => n.classList.remove('cg-over'));
        });
      }
    };

    if (mode !== 'month') {
      const g = timeGrid({
        rows,
        mode,
        cursor,
        weekStart,
        fields,
        resources: o.resources,
        slotMinutes,
        dayStartHour: o.dayStartHour ?? 0,
        dayEndHour: o.dayEndHour ?? 24,
        scrollTop,
        locale: safeLocale(loc),
        t,
        canEdit,
        canOpen,
        canCreate: env.can('create'),
        onOpen: (row, occ) => edit({ row, occ }),
        onChangeOccurrence: changeOccurrence,
        onCreate: (slot) => edit({ values: newTimed(slot.startMs, slot.endMs, slot.resource) }),
        onChange: emitEdit,
        announce: env.announce,
      });
      grid = g;
      root.append(g.node);
    } else {
      const names = weekdayNames(loc);
      const days = h('div', { class: 'cg-cal-days', 'aria-hidden': 'true' });
      for (let i = 0; i < 7; i++) days.append(h('div', {}, names[(weekStart + i) % 7]));
      const cells = h('div', { class: 'cg-cal-grid' });
      for (let idx = 0; idx < firstDay; idx++) cells.append(h('div', { class: 'cg-cal-day', style: 'visibility:hidden', 'aria-hidden': 'true' }));
      for (let day = 1; day <= daysInMonth; day++) {
        const idx = firstDay + day - 1;
        const ms = monthStart + (day - 1) * DAY_MS;
        const cell = h('div', { class: 'cg-cal-day', 'data-day': isoDay(ms), 'data-add': env.can('create') ? '' : undefined });
        const num = h('div', { class: 'cg-cal-num' }, String(day));
        if (env.can('create')) {
          const plus = h('button', { type: 'button', class: 'cg-cal-plus', title: t('itemAdd'), 'aria-label': t('itemAddOn', { date: dateText(ms) }) }, '+');
          plus.addEventListener('click', (e) => {
            e.stopPropagation();
            edit({ values: newDayValues(fields, ms) });
          });
          num.append(plus);
          cell.addEventListener('click', () => edit({ values: newDayValues(fields, ms) }));
        }
        cell.append(num);
        if (canEdit) {
          cell.addEventListener('dragover', (e) => {
            if (!drag) return;
            e.preventDefault();
            cell.classList.add('cg-over');
          });
          cell.addEventListener('dragleave', (e) => {
            if (!cell.contains(e.relatedTarget as Node | null)) cell.classList.remove('cg-over');
          });
          cell.addEventListener('drop', (e) => {
            e.preventDefault();
            cell.classList.remove('cg-over');
            const d = drag;
            drag = null;
            if (!d) return;
            const moved = d.from === null ? 0 : Math.round((ms - d.from) / DAY_MS);
            if (d.occ && moved !== 0) moveOccurrence(d.row, d.occ, moved);
            else move(d.row, moved, ms);
          });
        }
        const lines = h('div', { class: 'cg-cal-lines' });
        for (const ev of linesOf.get(ms) ?? []) {
          if (!ev) {
            lines.append(h('div', { class: 'cg-cal-gap' }));
            continue;
          }
          const begins = ev.start === ms;
          // Named where it begins, and again at the start of each week and of the month
          const named = begins || day === 1 || idx % 7 === 0;
          const ends = ev.end === ms || day === daysInMonth || idx % 7 === 6;
          const node = h('div', { class: `cg-cal-ev${begins ? ' cg-begin' : ''}${ev.end === ms ? ' cg-last' : ''}`, title: ev.title }, named ? ev.title : '');
          node.style.setProperty('--cg-ev', ev.color);
          // Reaches over the padding, border and gap to the next day
          node.style.marginInlineStart = named ? '0' : '-8px';
          node.style.marginInlineEnd = ends ? '0' : '-14px';
          handles(node, ev, ms, named);
          lines.append(node);
        }
        cell.append(lines);
        cells.append(cell);
      }
      root.append(days, cells);
    }

    if (undated.length > 0) {
      const list = h('ul');
      for (const ev of undated) {
        const span = h('span', {}, ev.title);
        handles(span, ev, null, true);
        list.append(h('li', {}, span));
      }
      root.append(h('div', { class: 'cg-cal-undated' }, h('div', { class: 'cg-cal-undated-h' }, t('calUndated')), list));
    }
    host.replaceChildren(root);
    if (focused !== null) findItem(host, focused, true)?.focus();
  };

  draw();
  return {
    update: draw,
    dispose() {
      closeBox();
      grid?.dispose();
      host.replaceChildren();
    },
  };
}

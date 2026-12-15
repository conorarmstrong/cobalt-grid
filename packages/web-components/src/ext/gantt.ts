import {
  GANTT_PALETTE,
  GANTT_ROW_HEIGHT,
  ganttAssignments,
  ganttCriticalIds,
  ganttDays,
  ganttDuration,
  ganttItems,
  ganttLinkGraph,
  ganttLinkPath,
  ganttModel,
  ganttScale,
  ganttShiftDates,
  ganttToday,
  isWorkingDay,
  resolveViewWeekStart,
  resourceLoad,
  safeViewLocale,
  viewInitials,
  viewWeekdayNames,
  parseLinks,
  type GanttModel,
  type GanttTask,
  type GanttZoom,
  type GridRow,
  type LinkType,
} from '@cobalt-grid/core';
import {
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
  isoDay,
  itemChanges,
  itemFields,
  type GanttEdge,
  type GanttItemFields,
  type ItemField,
} from '@cobalt-grid/core/internal/lazy';
import '../locale-late.js';
import { coalesced, ganttAnnouncement } from '@cobalt-grid/dom/announce-more';
import { DIALOG_CSS, itemDialog } from './board-ui.js';
import type { ElementPart } from './host.js';
import type { ElementGanttView } from './types.js';

// The Gantt view: the rows of the grid as tasks on a timeline, in place of the table. The plan, the dates, the scale and the shape of a link
// are the React `GanttView`'s, from `@cobalt-grid/core`. The chart is drawn here.

const DAY_MS = 86_400_000;
const BAR_AREA = 34;
const ZOOMS: GanttZoom[] = ['day', 'week', 'month'];

const CSS = `
.cg-gantt{flex:1 1 auto;min-height:0;display:flex;flex-direction:column;background:var(--cg-bg);border:1px solid var(--cg-border);border-radius:10px;overflow:hidden}
.cg-gantt-bar{display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;padding:8px 12px;background:var(--cg-surface,var(--cg-root-bg));border-bottom:1px solid var(--cg-border)}
.cg-gantt-bar>div{display:flex;align-items:center;gap:8px;font-size:12px}
.cg-gantt button.btn[aria-pressed=true]{background:var(--cg-accent);color:var(--cg-accent-contrast,#fff);border-color:var(--cg-accent)}
.cg-gantt-today{color:var(--cg-danger,#f43f5e);font-weight:600}
.cg-gantt-note{padding:6px 12px;font-size:12px}
.cg-gantt-note-bad{color:var(--cg-danger,#f43f5e)}
.cg-gantt-note-warn{color:var(--cg-warning,#f59e0b)}
.cg-gantt-empty{padding:20px;color:var(--cg-text-muted);font-size:13px}
.cg-gantt-scroll{flex:1 1 auto;min-height:0;max-height:460px;overflow:auto;position:relative}
.cg-gantt-inner{display:flex;min-width:100%;width:max-content}
.cg-gantt-left{width:310px;flex:none;position:sticky;inset-inline-start:0;z-index:7;background:var(--cg-surface,var(--cg-root-bg));border-inline-end:2px solid var(--cg-border-strong)}
.cg-gantt-right{position:relative;flex:none;direction:ltr}
.cg-gantt-head{height:44px;position:sticky;top:0;z-index:6;background:var(--cg-header-bg,var(--cg-root-bg));border-bottom:1px solid var(--cg-border-strong);box-sizing:border-box}
.cg-gantt-left .cg-gantt-head,.cg-gantt-row{display:grid;grid-template-columns:1fr 62px 54px;align-items:center;padding:0 10px;font-size:12px}
.cg-gantt-left .cg-gantt-head{font-size:11.5px;font-weight:700}
.cg-gantt-row{height:40px;box-sizing:border-box;border-bottom:1px solid var(--cg-border)}
.cg-gantt-task{padding-inline-start:22px}
.cg-gantt-phase{cursor:pointer;font-weight:700;font-size:12.5px;outline:none}
.cg-gantt-phase:focus-visible{box-shadow:inset 0 0 0 2px var(--cg-accent)}
.cg-gantt-name{display:flex;align-items:center;gap:6px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.cg-gantt-muted{color:var(--cg-text-muted)}
.cg-gantt-end{text-align:end;font-variant-numeric:tabular-nums}
.cg-gantt-chip{display:inline-block;padding:2px 6px;border-radius:999px;font-size:10.5px;color:var(--cg-text)}
.cg-gantt-ms{color:var(--cg-warning,#f59e0b);font-size:11px}
.cg-gantt-days{display:flex;height:100%}
.cg-gantt-day{flex:none;box-sizing:border-box;border-inline-end:1px solid var(--cg-border);display:flex;flex-direction:column;align-items:center;justify-content:center;font-size:10.5px}
.cg-gantt-day small{font-size:9px;opacity:.65}
.cg-gantt-off small{opacity:1}
.cg-gantt-off{background:rgba(148,163,184,.08);color:var(--cg-text-muted)}
.cg-gantt-body{position:relative}
.cg-gantt-shade{position:absolute;top:0;bottom:0;background:rgba(148,163,184,.055);pointer-events:none}
.cg-gantt-line{position:absolute;top:0;bottom:0;width:2px;background:#f43f5e;box-shadow:0 0 10px rgba(244,63,94,.7);z-index:4;pointer-events:none}
.cg-gantt-svg{position:absolute;inset:0;pointer-events:none;z-index:3}
.cg-gantt-line-row{position:absolute;left:0;right:0;height:40px;border-bottom:1px solid var(--cg-border);box-sizing:border-box}
.cg-gantt-nodates{display:flex;align-items:center;padding-inline-start:10px;font-size:11px;font-style:italic;color:var(--cg-text-muted)}
.cg-gantt-phasebar{position:absolute;top:14px;height:10px;border-radius:999px;box-sizing:border-box}
.cg-gantt-phasefill{height:100%;border-radius:999px}
.cg-gantt-taskbar{position:absolute;top:7px;height:26px;border-radius:7px;box-sizing:border-box;overflow:hidden;display:flex;align-items:center;z-index:4;touch-action:none;outline:none}
.cg-gantt-taskbar[data-movable]{cursor:grab}
.cg-gantt-taskbar:focus-visible,.cg-gantt-milestone:focus-visible{box-shadow:0 0 0 3px var(--cg-accent)}
.cg-gantt-fill{position:absolute;inset-block:0;inset-inline-start:0}
.cg-gantt-label{position:relative;z-index:2;display:flex;align-items:center;justify-content:space-between;width:100%;padding:0 7px;font-size:11px;font-weight:600;color:var(--cg-text);text-shadow:0 1px 2px rgba(0,0,0,.45)}
.cg-gantt-label>span:first-child{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;background:var(--cg-surface-elevated,rgba(0,0,0,.28));border-radius:4px;padding:0 5px}
.cg-gantt-shift{display:inline-flex;gap:2px}
.cg-gantt-shift span{background:var(--cg-surface-elevated,rgba(0,0,0,.28));border:none;color:var(--cg-text);border-radius:3px;cursor:pointer;font-size:10px;padding:0 4px}
.cg-gantt-milestone{position:absolute;top:11px;width:16px;height:16px;transform:rotate(45deg);background:linear-gradient(135deg,#fbbf24,#f97316);border:2px solid #fff;box-shadow:0 0 12px rgba(245,158,11,.7);z-index:5;box-sizing:border-box;outline:none}
.cg-gantt-base{position:absolute;top:34px;height:4px;border-radius:2px;background:var(--cg-text-muted);opacity:.7;pointer-events:none}
.cg-gantt-var{position:absolute;top:12px;font-size:10.5px;font-weight:600;white-space:nowrap;pointer-events:none}
.cg-gantt-res{display:flex;border-top:2px solid var(--cg-border-strong);max-height:260px;overflow:hidden}
.cg-gantt-res-names{width:310px;flex:none;background:var(--cg-surface,var(--cg-root-bg));border-inline-end:2px solid var(--cg-border-strong);overflow-y:auto}
.cg-gantt-res-grid{flex:1;overflow:auto}
.cg-gantt-res-head{height:28px;padding:0 10px;display:flex;align-items:center;font-size:11.5px;font-weight:700}
.cg-gantt-res-name{height:40px;padding:0 10px;display:flex;align-items:center;justify-content:space-between;font-size:12px;border-bottom:1px solid var(--cg-border);box-sizing:border-box}
.cg-gantt-res-row{position:relative;height:40px;border-bottom:1px solid var(--cg-border);box-sizing:border-box}
.cg-gantt-cap{position:absolute;left:0;right:0;border-top:1px dashed var(--cg-border-strong)}
.cg-gantt-load{position:absolute;bottom:3px;border-radius:2px}
.cg-gantt-open{all:unset;cursor:pointer;overflow:hidden;text-overflow:ellipsis}
.cg-gantt-open:focus-visible{outline:2px solid var(--cg-accent);outline-offset:1px}
.cg-gantt-edge{position:absolute;top:0;bottom:0;width:7px;z-index:3;cursor:ew-resize;touch-action:none}
.cg-gantt-edge[data-edge=start]{left:0}
.cg-gantt-edge[data-edge=end]{right:0}
.cg-gantt-handle{position:absolute;top:14px;width:10px;height:10px;box-sizing:border-box;border-radius:50%;border:2px solid var(--cg-accent);background:var(--cg-bg);cursor:crosshair;opacity:0;z-index:6;touch-action:none}
.cg-gantt-line-row:hover .cg-gantt-handle,.cg-gantt-line-row:focus-within .cg-gantt-handle,.cg-gantt-linking .cg-gantt-handle,.cg-gantt-line-row:hover .cg-gantt-progress,.cg-gantt-line-row:focus-within .cg-gantt-progress{opacity:1}
.cg-gantt-progress{position:absolute;top:27px;width:10px;height:10px;box-sizing:border-box;border-radius:2px;transform:rotate(45deg);border:2px solid var(--cg-accent);background:var(--cg-bg);cursor:ew-resize;opacity:0;z-index:6;touch-action:none}
.cg-gantt-svg g[data-link-item]{outline:none}
.cg-gantt-svg g[data-link-item]:focus path[data-link],.cg-gantt-svg g[data-selected] path[data-link]{stroke:var(--cg-accent);stroke-width:2.6}
.cg-gantt-target{box-shadow:0 0 0 3px var(--cg-accent)!important}
${DIALOG_CSS}`;

const NS = 'http://www.w3.org/2000/svg';

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

const LINK_TYPE_KEY = { FS: 'ganttLinkFS', SS: 'ganttLinkSS', FF: 'ganttLinkFF', SF: 'ganttLinkSF' } as const;

const signed = (n: number): string => (n > 0 ? `+${n}` : String(n));

const part: ElementPart = {
  install(cx) {
    cx.css(CSS);
    const root = cx.root;
    const box = root.querySelector<HTMLElement>('.gridbox')!;
    const grid = root.querySelector<HTMLElement>('.grid')!;
    const t = cx.ctx.t;

    let chart: HTMLElement | null = null;
    let zoom: GanttZoom = 'day';
    let critical = true;
    let collapsed: Record<string, boolean> = {};
    let lastOptions: ElementGanttView | null = null;
    let lastRows: unknown = null;
    let lastRaw: unknown = null;
    let dirty = true;
    let focusId: string | null = null;
    // The link the user selected, as `predecessor>successor`, and what to tell them when a link is refused
    let selectedLink: string | null = null;
    // A bar to give the focus to when the chart is drawn again
    let refocus: string | null = null;
    let notice = '';
    // Tells a screen reader the progress a key set. It is kept when the chart is drawn again.
    const live = el('div', 'sr-only');
    live.dataset.ganttLive = '';
    live.setAttribute('role', 'status');
    live.setAttribute('aria-live', 'polite');
    // A bar moved by a key or a button is said once the keys stop. The text is cleared first so the same words are said again.
    const sayLater = coalesced((text) => {
      live.textContent = '';
      setTimeout(() => (live.textContent = text));
    });
    // The chart as it was last drawn, which the boxes read when they save
    let current: GanttModel<Record<string, unknown>> | null = null;
    // Every data row of the grid, whatever a filter or a page shows: the checks for a loop read all of them, and the messages name them
    let everyRow: { graph: ReturnType<typeof ganttLinkGraph>; ids: Set<string>; titles: Map<string, string> } | null = null;
    let closeBox: (() => void) | null = null;
    const drags = new Set<() => void>();
    const layer = cx.slot('popups');

    const options = (): ElementGanttView | null => {
      const v = cx.prop<ElementGanttView | null>('ganttView');
      return v && typeof v === 'object' ? v : null;
    };

    const emit = (name: string, detail: Record<string, unknown>) => cx.emit(name, detail);

    const dropBox = (): void => {
      closeBox?.();
      closeBox = null;
    };

    // The box that adds a task, or changes or deletes one. It is the box of the Kanban and calendar boards, and what it writes is the React view's.
    const openBox = (task: GanttTask<Record<string, unknown>> | null): void => {
      const o = options();
      const all = current?.tasks;
      if (!o || !all) return;
      const readOnly = cx.el.hasAttribute('read-only');
      const can = (what: 'edit' | 'create' | 'delete') => !readOnly && o.allow?.[what] !== false;
      if (task ? !can('edit') && !can('delete') : !can('create')) return;
      const f: GanttItemFields = {
        titleField: o.titleField ?? cx.engine.getState().visibleColumns[0]?.key ?? o.startField,
        startField: o.startField,
        endField: o.endField,
        groupField: o.groupField,
        ownerField: o.ownerField,
        progressField: o.progressField,
        resourceField: o.resourceField,
        dependencyField: o.dependencyField,
      };
      const today = Date.parse(o.todayDate ?? new Date(ganttToday()).toISOString().slice(0, 10));
      const start: Record<string, unknown> = Number.isNaN(today) ? {} : { [o.startField]: isoDay(today), [o.endField]: isoDay(today + 4 * DAY_MS) };
      const own = task ? task.row.data : start;
      const rec = ganttItemRecord(own, f);
      const fields = itemFields(ganttItemSpecs(f, [...new Set(all.map((p) => p.groupName))]), rec, o.fieldLabels);
      dropBox();
      closeBox = itemDialog(layer, t, {
        heading: t(task ? 'itemEdit' : 'itemAdd'),
        fields,
        range: [o.startField, o.endField],
        onSave: task && !can('edit') ? undefined : (text) => {
          if (task && f.dependencyField && f.dependencyField in text && everyRow) {
            const loop = ganttLinksLoop(everyRow.graph, task.id, parseLinks(text[f.dependencyField], everyRow.ids));
            if (loop) return t('ganttLinkLoop', { path: loop.map((id) => everyRow?.titles.get(id) ?? id).join(' → ') });
          }
          dropBox();
          if (task) {
            const changes = itemChanges(fields, text, rec);
            if (Object.keys(changes).length > 0) emit('cobalt-item-edit', { rowId: task.row.id, changes: ganttItemChanges(changes, own, f) });
            return undefined;
          }
          const typed = itemChanges(fields.map((x) => ({ ...x, value: '' })), text, {});
          if (can('create')) emit('cobalt-item-create', { values: Object.fromEntries(Object.entries(typed).filter(([, v]) => v !== null)) });
          return undefined;
        },
        onDelete: task && can('delete') ? () => {
          dropBox();
          emit('cobalt-item-delete', { rowId: task.row.id });
        } : undefined,
        onClose: dropBox,
      });
    };

    const draw = (): void => {
      const o = options();
      if (!o || !chart) return;
      const state = cx.engine.getState();
      // The chart shows every row the grid's filters leave, not one page of them: there is no pager to turn to the others
      if (!dirty && state.processedRows === lastRows && state.rawRows === lastRaw) return;
      dirty = false;
      if (state.processedRows !== lastRows) notice = '';
      lastRows = state.processedRows;
      lastRaw = state.rawRows;
      const scroller = chart.querySelector<HTMLElement>('.cg-gantt-scroll');
      const scroll = { left: scroller?.scrollLeft ?? 0, top: scroller?.scrollTop ?? 0 };
      const active = chart.contains(root.activeElement) ? (root.activeElement as HTMLElement | SVGElement) : null;
      const focused = active?.getAttribute('data-task-bar') ?? null;
      const focusedLink = active?.getAttribute('data-link-item') ?? null;
      if (focused) focusId = focused;
      if (focusedLink) selectedLink = focusedLink;
      chart.replaceChildren();

      const rows = (state.processedRows as Array<GridRow<Record<string, unknown>>>).filter((r) => !r.kind || r.kind === 'data');
      const titleField = o.titleField ?? state.visibleColumns[0]?.key ?? o.startField;
      const every = (state.rawRows as Array<GridRow<Record<string, unknown>>>).filter((r) => !r.kind || r.kind === 'data');
      const graph = ganttLinkGraph(every, o.dependencyField);
      everyRow = { graph, ids: new Set(graph.map((g) => g.id)), titles: new Map(every.map((r) => [String(r.id), String(r.data[titleField] ?? r.id)])) };
      const names = everyRow.titles;
      const todayDate = o.todayDate ?? new Date(ganttToday()).toISOString().slice(0, 10);
      const locale = cx.el.getAttribute('locale') ?? undefined;
      const weekFirst = resolveViewWeekStart(locale, o.weekStart) ?? 1;
      const dayNames = safeViewLocale(locale) ? viewWeekdayNames(locale).map((n) => n.slice(0, 2)) : ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
      const calendar = o.calendar;
      const readOnly = cx.el.hasAttribute('read-only');
      // `allow` wins over the flag of the same action when both are set, as `allow` does on a Kanban board
      const movable = (o.allow?.move ?? o.movable !== false) && !readOnly;
      const resizable = (o.allow?.resize ?? o.resizable !== false) && !readOnly;
      const linkable = (o.allow?.link ?? o.linkable !== false) && !readOnly;
      const progressable = o.allow?.progress !== false && !readOnly;
      const can = (what: 'edit' | 'create' | 'delete') => !readOnly && o.allow?.[what] !== false;
      const canOpen = can('edit') || can('delete');

      const model = ganttModel(rows, { ...o, titleField }, { calendar, autoSchedule: o.autoSchedule, generalLabel: t('ganttGeneral'), allRows: every });
      const { plan, tasks, hoursMode } = model;
      current = model;
      const planned = Boolean(plan?.result || plan?.timed);
      const titleOf = (id: string) => names.get(id) ?? id;

      // The bar above the chart: the scale, the plan and the critical path
      const bar = el('div', 'cg-gantt-bar');
      const scale = el('div');
      scale.append(el('strong', undefined, t('ganttScale')));
      for (const z of ZOOMS) {
        const b = el('button', 'btn', t(z === 'day' ? 'ganttZoomDay' : z === 'week' ? 'ganttZoomWeek' : 'ganttZoomMonth'));
        b.type = 'button';
        b.dataset.zoom = z;
        b.setAttribute('aria-pressed', String(zoom === z));
        b.addEventListener('click', () => {
          zoom = z;
          dirty = true;
          draw();
          chart?.querySelector<HTMLElement>(`[data-zoom="${z}"]`)?.focus();
        });
        scale.append(b);
      }
      const tools = el('div');
      if (plan && plan.changes.length > 0) {
        const apply = el('button', 'btn', t('ganttApplySchedule', { n: plan.changes.length }));
        apply.type = 'button';
        apply.dataset.apply = '';
        apply.addEventListener('click', () => emit('cobalt-gantt-schedule', { changes: plan.changes }));
        tools.append(apply);
      }
      if (can('create')) {
        const add = el('button', 'btn', `+ ${t('itemAdd')}`);
        add.type = 'button';
        add.dataset.add = '';
        add.addEventListener('click', () => openBox(null));
        tools.append(add);
      }
      const label = el('label');
      label.style.cssText = 'display:inline-flex;align-items:center;gap:5px;cursor:pointer';
      const check = el('input');
      check.type = 'checkbox';
      check.checked = critical;
      check.dataset.critical = '';
      check.addEventListener('change', () => {
        critical = check.checked;
        dirty = true;
        draw();
        chart?.querySelector<HTMLElement>('[data-critical]')?.focus();
      });
      label.append(check, el('span', undefined, t('ganttCritical')));
      tools.append(label, el('span', 'cg-gantt-today', `│ ${t('ganttToday', { date: todayDate })}`));
      bar.append(scale, tools);
      chart.append(bar);

      if (plan?.cycle) {
        const n = el('div', 'cg-gantt-note cg-gantt-note-bad', t('ganttCycle', { path: plan.cycle.map(titleOf).join(' → ') }));
        n.setAttribute('role', 'alert');
        chart.append(n);
      }
      if (plan && plan.conflicts.length > 0) {
        const n = el('div', 'cg-gantt-note cg-gantt-note-warn', t('ganttConflicts', { n: plan.conflicts.length, tasks: plan.conflicts.map((c) => titleOf(c.id)).join(', ') }));
        n.setAttribute('role', 'status');
        chart.append(n);
      }
      if (notice) {
        const n = el('div', 'cg-gantt-note cg-gantt-note-bad', notice);
        n.setAttribute('role', 'alert');
        n.dataset.linkError = '';
        chart.append(n);
      }
      if (tasks.length === 0) {
        chart.append(el('div', 'cg-gantt-empty', t('ganttEmpty')));
        return;
      }

      const items = ganttItems(tasks, Boolean(o.groupField), collapsed);
      const { minMs, totalDays, pxPerDay, timelineW, xOf } = ganttScale(tasks, zoom, hoursMode, calendar);
      const rowH = GANTT_ROW_HEIGHT;
      const days = ganttDays(minMs, totalDays, pxPerDay, calendar);
      const criticalIds = ganttCriticalIds(tasks, planned);
      const todayMs = Date.parse(todayDate);
      const todayX = !Number.isNaN(todayMs) ? xOf(todayMs) : null;
      const colour = (i: number) => GANTT_PALETTE[i % GANTT_PALETTE.length];
      const height = items.length * rowH;

      const scrollBox = el('div', 'cg-gantt-scroll');
      const inner = el('div', 'cg-gantt-inner');
      const left = el('div', 'cg-gantt-left');
      left.setAttribute('role', 'group');
      left.setAttribute('aria-label', t('ganttTaskPhase'));
      const head = el('div', 'cg-gantt-head');
      head.append(el('span', undefined, t('ganttTaskPhase')), el('span', undefined, t('ganttOwner')), el('span', 'cg-gantt-end', t('ganttDone')));
      left.append(head);

      const toggle = (name: string) => {
        collapsed = { ...collapsed, [name]: !collapsed[name] };
        dirty = true;
        draw();
        for (const r of chart!.querySelectorAll<HTMLElement>('[data-phase]')) if (r.dataset.phase === name) r.focus();
      };

      for (const item of items) {
        if (item.kind === 'phase') {
          const open = !collapsed[item.groupName];
          const row = el('div', 'cg-gantt-row cg-gantt-phase');
          row.dataset.phase = item.groupName;
          row.setAttribute('role', 'button');
          row.tabIndex = 0;
          row.setAttribute('aria-expanded', String(open));
          row.style.background = `${colour(item.colorIndex).solid}1a`;
          const name = el('span', 'cg-gantt-name');
          const caret = el('span', undefined, open ? '▾' : '▸');
          caret.style.color = colour(item.colorIndex).solid;
          name.append(caret, el('span', undefined, item.groupName), el('span', 'cg-gantt-muted', `(${item.count})`));
          row.append(name, el('span'), el('span', 'cg-gantt-end cg-gantt-muted', `${item.progress}%`));
          row.addEventListener('click', () => toggle(item.groupName));
          row.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              toggle(item.groupName);
            }
          });
          left.append(row);
          continue;
        }
        const task = item.task;
        const row = el('div', 'cg-gantt-row cg-gantt-task');
        row.dataset.taskRow = task.id;
        const name = el('span', 'cg-gantt-name');
        name.title = task.title;
        if (task.isMilestone) {
          const ms = el('span', 'cg-gantt-ms', '◆');
          ms.title = t('ganttMilestone');
          name.append(ms);
        }
        if (canOpen) {
          const open = el('button', 'cg-gantt-open', task.title);
          open.type = 'button';
          open.dataset.itemId = task.id;
          open.addEventListener('click', () => openBox(task));
          name.append(open);
        } else name.append(el('span', undefined, task.title));
        if (!task.dated) name.append(el('span', 'cg-gantt-chip cg-gantt-muted', t('ganttNoDates')));
        const owner = el('span');
        owner.style.textAlign = 'center';
        if (task.owner) {
          const chip = el('span', 'cg-gantt-chip', viewInitials(task.owner));
          chip.style.background = colour(task.colorIndex).soft;
          owner.append(chip);
        }
        row.append(name, owner, el('span', 'cg-gantt-end cg-gantt-muted', `${task.progress}%`));
        left.append(row);
      }

      // The timeline: day columns, shading, the marker for today, the links and the bars
      const right = el('div', 'cg-gantt-right');
      right.style.width = `${timelineW}px`;
      const dayHead = el('div', 'cg-gantt-head');
      const strip = el('div', 'cg-gantt-days');
      strip.setAttribute('aria-hidden', 'true');
      for (const d of days) {
        const cell = el('div', `cg-gantt-day${d.isWeekend ? ' cg-gantt-off' : ''}`);
        cell.style.width = `${pxPerDay}px`;
        const dow = new Date(d.ms).getUTCDay();
        if (zoom === 'day') cell.append(el('small', undefined, dayNames[dow]));
        if (zoom === 'day' || dow === weekFirst || new Date(d.ms).getUTCDate() === 1) cell.append(el('strong', undefined, d.label));
        strip.append(cell);
      }
      dayHead.append(strip);
      const body = el('div', 'cg-gantt-body');
      body.style.height = `${height}px`;
      for (const d of days) {
        if (!d.isWeekend) continue;
        const s = el('div', 'cg-gantt-shade');
        s.style.cssText = `left:${d.x}px;width:${pxPerDay}px`;
        body.append(s);
      }
      if (todayX !== null && todayX >= 0 && todayX <= timelineW) {
        const line = el('div', 'cg-gantt-line');
        line.style.left = `${todayX}px`;
        line.setAttribute('aria-hidden', 'true');
        body.append(line);
      }

      const coords = new Map<string, { x1: number; x2: number; y: number }>();
      items.forEach((item, idx) => {
        if (item.kind !== 'task' || !item.task.dated) return;
        const x1 = xOf(item.task.startMs);
        coords.set(item.task.id, { x1, x2: Math.max(x1 + 14, xOf(item.task.endMs)), y: idx * rowH + rowH / 2 });
      });
      const linkItems: SVGGElement[] = [];
      const svg = document.createElementNS(NS, 'svg');
      svg.setAttribute('class', 'cg-gantt-svg');
      svg.setAttribute('width', String(timelineW));
      svg.setAttribute('height', String(height));
      if (!linkable) svg.setAttribute('aria-hidden', 'true');
      const markerId = 'cg-gantt-arrow';
      const defs = document.createElementNS(NS, 'defs');
      const marker = document.createElementNS(NS, 'marker');
      for (const [k, v] of Object.entries({ id: markerId, markerWidth: '7', markerHeight: '7', refX: '6', refY: '3.5', orient: 'auto' })) marker.setAttribute(k, v);
      const tip = document.createElementNS(NS, 'path');
      tip.setAttribute('d', 'M0,0 L7,3.5 L0,7 Z');
      tip.setAttribute('fill', '#f59e0b');
      marker.append(tip);
      defs.append(marker);
      svg.append(defs);
      for (const item of items) {
        if (item.kind !== 'task') continue;
        const to = coords.get(item.task.id);
        if (!to) continue;
        for (const link of item.task.links) {
          const from = coords.get(link.id);
          if (!from) continue;
          const both = !planned || (criticalIds.has(link.id) && item.task.critical);
          const hot = critical && both;
          const key = `${link.id}>${item.task.id}`;
          const path = document.createElementNS(NS, 'path');
          path.setAttribute('data-link', key);
          path.setAttribute('data-link-type', link.type);
          path.setAttribute('d', ganttLinkPath(from, to, link.type));
          path.setAttribute('fill', 'none');
          path.setAttribute('stroke', hot ? '#f59e0b' : 'rgba(148,163,184,0.45)');
          path.setAttribute('stroke-width', hot ? '1.8' : '1.2');
          path.setAttribute('marker-end', `url(#${markerId})`);
          if (!linkable) {
            svg.append(path);
            continue;
          }
          // A link is a button of its own: it is selected by a click, and Delete removes it
          const g = document.createElementNS(NS, 'g');
          g.setAttribute('data-link-item', key);
          g.setAttribute('role', 'button');
          g.setAttribute('tabindex', '-1');
          g.setAttribute('aria-label', t('ganttLinkLabel', { from: titleOf(link.id), to: item.task.title, type: t(LINK_TYPE_KEY[link.type]) }));
          if (selectedLink === key) g.setAttribute('data-selected', '');
          const hit = document.createElementNS(NS, 'path');
          hit.setAttribute('d', path.getAttribute('d')!);
          hit.setAttribute('fill', 'none');
          hit.setAttribute('stroke', 'transparent');
          hit.setAttribute('stroke-width', '12');
          hit.setAttribute('pointer-events', 'stroke');
          g.append(hit, path);
          g.addEventListener('pointerdown', () => {
            selectedLink = key;
            g.focus();
          });
          g.addEventListener('keydown', (e) => linkKeys(e, g, link.id, item.task));
          linkItems.push(g);
          svg.append(g);
        }
      }
      body.append(svg);

      // Moving a task: the dates it would have, raised as an event. The chart does not change the rows.
      const shiftBy = (task: GanttTask<Record<string, unknown>>, deltaDays: number, say = false) => {
        if (!movable || deltaDays === 0) return;
        const { start, end } = ganttShiftDates(task, deltaDays, hoursMode, calendar);
        if (say) sayLater(ganttAnnouncement('moved', task.title, start, end, safeViewLocale(locale) ?? 'en-GB', t));
        focusId = task.id;
        notice = '';
        emit('cobalt-gantt-shift', { rowId: task.row.id, start, end });
      };
      // Changing an edge of a task: the dates it would have, raised as an event
      const resizeBy = (task: GanttTask<Record<string, unknown>>, edge: GanttEdge, deltaDays: number, say = false) => {
        if (!resizable) return;
        const dates = ganttResizeDates(task, edge, deltaDays, hoursMode, calendar);
        if (!dates) return;
        if (say) sayLater(ganttAnnouncement('resized', task.title, dates.start, dates.end, safeViewLocale(locale) ?? 'en-GB', t));
        focusId = task.id;
        notice = '';
        emit('cobalt-gantt-resize', { rowId: task.row.id, edge, ...dates });
      };
      // The progress of a task: raised as an event, and told to a screen reader when a key set it
      const progressTo = (task: GanttTask<Record<string, unknown>>, progress: number, said: boolean) => {
        if (!progressable || task.isMilestone || progress === task.progress) return;
        focusId = task.id;
        notice = '';
        if (said) {
          live.textContent = '';
          setTimeout(() => (live.textContent = t('ganttProgressSet', { title: task.title, pct: progress })));
        }
        emit('cobalt-gantt-progress', { rowId: task.row.id, progress });
      };
      // A link between two tasks: raised as an event, or refused with a message
      const refuse = (message: string) => {
        notice = message;
        dirty = true;
        draw();
      };
      const linkTasks = (predecessorId: string, successorId: string, type: LinkType): string | null => {
        const next = ganttAddLink(graph, predecessorId, successorId, type);
        if (!next.ok) return next.reason === 'exists' ? t('ganttLinkExists') : t('ganttLinkLoop', { path: next.path.map(titleOf).join(' → ') });
        const successor = tasks.find((p) => p.id === successorId)!;
        focusId = successorId;
        notice = '';
        emit('cobalt-gantt-link', { rowId: successor.row.id, action: 'add', predecessorId, type, links: next.links, value: next.value });
        return null;
      };
      const unlink = (predecessorId: string, task: GanttTask<Record<string, unknown>>) => {
        const type = task.links.find((l) => l.id === predecessorId)?.type ?? 'FS';
        const next = ganttRemoveLink(graph, predecessorId, task.id);
        focusId = task.id;
        selectedLink = null;
        notice = '';
        // The chart may be drawn again as the event is raised, so the focus is given back by the draw when it is
        refocus = task.id;
        emit('cobalt-gantt-link', { rowId: task.row.id, action: 'remove', predecessorId, type, links: next.links, value: next.value });
        if (refocus) bars.find((b) => b.dataset.taskBar === task.id)?.focus();
        refocus = null;
      };
      const linkKeys = (e: KeyboardEvent, node: SVGGElement, predecessorId: string, task: GanttTask<Record<string, unknown>>) => {
        const at = linkItems.indexOf(node);
        const go = (i: number) => {
          const next = linkItems[Math.max(0, Math.min(linkItems.length - 1, i))];
          for (const g of linkItems) g.setAttribute('tabindex', g === next ? '0' : '-1');
          selectedLink = next.getAttribute('data-link-item');
          next.focus();
        };
        const act: Record<string, () => void> = {
          Delete: () => unlink(predecessorId, task),
          Backspace: () => unlink(predecessorId, task),
          ArrowUp: () => go(at - 1),
          ArrowDown: () => go(at + 1),
          Escape: () => bars.find((b) => b.dataset.taskBar === task.id)?.focus(),
        };
        const fn = act[e.key];
        if (!fn) return;
        e.preventDefault();
        e.stopPropagation();
        fn();
      };
      // The box that picks a task to link one to, for the keyboard and for a click on a handle
      const openLink = (task: GanttTask<Record<string, unknown>>) => {
        if (!linkable) return;
        const others = tasks.filter((p) => p.id !== task.id);
        if (others.length === 0) return;
        const fields: ItemField[] = [
          { key: 'task', label: t('ganttLinkTask'), type: 'select', value: others[0].id, options: others.map((p) => ({ value: p.id, label: p.title })) },
          { key: 'type', label: t('ganttLinkType'), type: 'select', value: 'FS', options: (['FS', 'SS', 'FF', 'SF'] as const).map((k) => ({ value: k, label: t(LINK_TYPE_KEY[k]) })) },
        ];
        closeBox?.();
        closeBox = itemDialog(layer, t, {
          heading: t('ganttLinkTo', { title: task.title }),
          fields,
          onSave: (text) => {
            const message = linkTasks(task.id, text.task, text.type as LinkType);
            if (message) return message;
            closeBox?.();
            closeBox = null;
            return undefined;
          },
          onClose: () => {
            closeBox?.();
            closeBox = null;
          },
        });
      };
      const bars: HTMLElement[] = [];
      const focusBar = (i: number) => {
        const next = bars[Math.max(0, Math.min(bars.length - 1, i))];
        if (!next) return;
        for (const b of bars) b.tabIndex = b === next ? 0 : -1;
        next.focus();
      };
      const keys = (e: KeyboardEvent, task: GanttTask<Record<string, unknown>>, node: HTMLElement) => {
        if (e.target !== node) return;
        const at = bars.indexOf(node);
        const action = ganttKeyAction(e);
        if (!action) return;
        if (action.kind === 'progress' && (!progressable || task.isMilestone)) return;
        const go = { previous: at - 1, next: at + 1, first: 0, last: bars.length - 1 };
        e.preventDefault();
        e.stopPropagation();
        if (action.kind === 'shift') shiftBy(task, action.days, true);
        else if (action.kind === 'resize') resizeBy(task, action.edge, action.days, true);
        else if (action.kind === 'progress') {
          const next = ganttProgressBy(task.progress, action.by);
          if (next !== null) progressTo(task, next, true);
        } else if (action.kind === 'walk') focusBar(go[action.to]);
        else if (action.kind === 'link') openLink(task);
        else openBox(task);
      };
      // Window listeners of a drag in progress, which go when the chart does
      const listen = (move: (e: PointerEvent) => void, end: (e: PointerEvent) => void): (() => void) => {
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', end);
        window.addEventListener('pointercancel', end);
        const off = (): void => {
          window.removeEventListener('pointermove', move);
          window.removeEventListener('pointerup', end);
          window.removeEventListener('pointercancel', end);
          drags.delete(off);
        };
        drags.add(off);
        return off;
      };
      const drag = (e: PointerEvent, task: GanttTask<Record<string, unknown>>, node: HTMLElement) => {
        if (!movable || e.button > 0 || (e.target as HTMLElement).closest('.cg-gantt-shift, [data-edge]')) return;
        e.preventDefault();
        const startX = e.clientX;
        let delta = 0;
        const move = (ev: PointerEvent) => {
          delta = Math.round((ev.clientX - startX) / pxPerDay);
          node.style.transform = delta === 0 ? '' : `translateX(${delta * pxPerDay}px)`;
        };
        let off = (): void => {};
        const end = (ev: PointerEvent) => {
          off();
          node.style.transform = '';
          if (ev.type === 'pointerup') shiftBy(task, delta);
        };
        off = listen(move, end);
      };
      // Dragging an edge of a bar: the edge snaps to the unit of the scale
      const resizeDrag = (e: PointerEvent, task: GanttTask<Record<string, unknown>>, edge: GanttEdge, node: HTMLElement) => {
        if (e.button > 0) return;
        e.preventDefault();
        e.stopPropagation();
        const startX = e.clientX;
        const left0 = parseFloat(node.style.left);
        const width0 = parseFloat(node.style.width);
        const move = (ev: PointerEvent) => {
          const delta = ganttSnapDays(ev.clientX - startX, zoom, pxPerDay);
          if (edge === 'end') node.style.width = `${Math.max(18, width0 + delta * pxPerDay)}px`;
          else {
            node.style.left = `${left0 + delta * pxPerDay}px`;
            node.style.width = `${Math.max(18, width0 - delta * pxPerDay)}px`;
          }
        };
        let off = (): void => {};
        const end = (ev: PointerEvent) => {
          off();
          node.style.left = `${left0}px`;
          node.style.width = `${width0}px`;
          if (ev.type === 'pointerup') resizeBy(task, edge, ganttSnapDays(ev.clientX - startX, zoom, pxPerDay));
        };
        off = listen(move, end);
      };
      // Dragging the handle on a bar sets how much of it is done, in steps of 5
      const progressDrag = (e: PointerEvent, task: GanttTask<Record<string, unknown>>, fill: HTMLElement, grip: HTMLElement, left: number, width: number) => {
        if (e.button > 0) return;
        e.preventDefault();
        e.stopPropagation();
        const startX = e.clientX;
        const at = (ev: PointerEvent) => ganttProgressAt(task.progress, ev.clientX - startX, width);
        const move = (ev: PointerEvent) => {
          const p = at(ev);
          fill.style.width = `${p}%`;
          grip.style.left = `${left + (width * p) / 100 - 5}px`;
        };
        let off = (): void => {};
        const end = (ev: PointerEvent) => {
          off();
          fill.style.width = `${task.progress}%`;
          grip.style.left = `${left + (width * task.progress) / 100 - 5}px`;
          if (ev.type === 'pointerup') progressTo(task, at(ev), false);
        };
        off = listen(move, end);
      };
      // Dragging from the handle at an end of a bar to another bar: the ends the two touch give the type of the link. A click on the handle opens the Link to box.
      const linkDrag = (e: PointerEvent, task: GanttTask<Record<string, unknown>>, from: GanttEdge) => {
        if (e.button > 0) return;
        e.preventDefault();
        e.stopPropagation();
        const origin = coords.get(task.id)!;
        const sx = from === 'end' ? origin.x2 : origin.x1;
        const ghost = document.createElementNS(NS, 'path');
        ghost.setAttribute('fill', 'none');
        ghost.setAttribute('stroke', 'var(--cg-accent)');
        ghost.setAttribute('stroke-width', '2');
        ghost.setAttribute('stroke-dasharray', '4 3');
        svg.append(ghost);
        body.classList.add('cg-gantt-linking');
        const startX = e.clientX;
        const startY = e.clientY;
        let moved = false;
        let target: { id: string; edge: GanttEdge; node: HTMLElement } | null = null;
        const find = (ev: PointerEvent) => {
          target?.node.classList.remove('cg-gantt-target');
          target = null;
          const hit = root.elementFromPoint(ev.clientX, ev.clientY);
          const handle = hit?.closest<HTMLElement>('[data-link-handle]');
          const bar = hit?.closest<HTMLElement>('[data-task-bar]');
          if (handle) target = { id: handle.dataset.from!, edge: handle.dataset.linkHandle as GanttEdge, node: handle };
          else if (bar) {
            const box = bar.getBoundingClientRect();
            target = { id: bar.dataset.taskBar!, edge: ev.clientX < box.left + box.width / 2 ? 'start' : 'end', node: bar };
          }
          target?.node.classList.add('cg-gantt-target');
        };
        const move = (ev: PointerEvent) => {
          if (Math.abs(ev.clientX - startX) + Math.abs(ev.clientY - startY) > 4) moved = true;
          const rect = body.getBoundingClientRect();
          ghost.setAttribute('d', `M ${sx} ${origin.y} L ${ev.clientX - rect.left} ${ev.clientY - rect.top}`);
          find(ev);
        };
        let off = (): void => {};
        const end = (ev: PointerEvent) => {
          off();
          const hit = target as { id: string; edge: GanttEdge; node: HTMLElement } | null;
          hit?.node.classList.remove('cg-gantt-target');
          ghost.remove();
          body.classList.remove('cg-gantt-linking');
          if (ev.type !== 'pointerup') return;
          if (!moved) openLink(task);
          else if (hit) {
            const message = linkTasks(task.id, hit.id, ganttLinkType(from, hit.edge));
            if (message) refuse(message);
          }
        };
        off = listen(move, end);
      };

      // The small circles at the ends of a bar that a link is dragged from
      const handles = (wrapper: HTMLElement, task: GanttTask<Record<string, unknown>>, left: number, right: number) => {
        if (!linkable) return;
        for (const edge of ['start', 'end'] as const) {
          const handle = el('span', 'cg-gantt-handle');
          handle.dataset.linkHandle = edge;
          handle.dataset.from = task.id;
          handle.title = t('ganttLinkHandle');
          handle.setAttribute('aria-hidden', 'true');
          handle.style.left = `${edge === 'start' ? left - 15 : right + 5}px`;
          handle.addEventListener('pointerdown', (e) => linkDrag(e, task, edge));
          wrapper.append(handle);
        }
      };

      items.forEach((item, idx) => {
        const line = el('div', 'cg-gantt-line-row');
        line.style.top = `${idx * rowH}px`;
        if (item.kind === 'phase') {
          if (item.dated) {
            const c = colour(item.colorIndex);
            const l = xOf(item.startMs);
            const pb = el('div', 'cg-gantt-phasebar');
            pb.style.cssText = `left:${l}px;width:${Math.max(20, xOf(item.endMs) - l)}px;background:${c.soft};border:1.5px solid ${c.solid}`;
            const fill = el('div', 'cg-gantt-phasefill');
            fill.style.cssText = `width:${item.progress}%;background:${c.solid}`;
            pb.append(fill);
            line.append(pb);
          }
          body.append(line);
          return;
        }
        const task = item.task;
        if (!task.dated) {
          line.classList.add('cg-gantt-nodates');
          line.textContent = t('ganttNoDates');
          body.append(line);
          return;
        }
        line.dataset.taskLine = task.id;
        const c = colour(task.colorIndex);
        const l = xOf(task.startMs);
        const width = Math.max(18, xOf(task.endMs) - l);
        const days = ganttDuration(task, hoursMode, calendar);
        const isCritical = critical && criticalIds.has(task.id);
        const variance = task.variance ? Math.max(task.variance.start, task.variance.finish) : 0;
        const varianceText = task.variance ? t('ganttVariance', { start: signed(task.variance.start), finish: signed(task.variance.finish) }) : '';
        const wrapper = el('div');
        if (criticalIds.has(task.id)) wrapper.dataset.critical = 'true';
        wrapper.dataset.taskItem = task.id;
        wrapper.style.cssText = 'position:absolute;inset:0';
        const title = t('ganttBarTitle', { title: task.title, days: t('ganttDays', { n: days }), pct: task.progress }) + (varianceText ? `. ${varianceText}` : '');
        if (task.isMilestone) {
          const m = el('div', 'cg-gantt-milestone');
          m.style.left = `${l - 8}px`;
          m.title = `${t('ganttMilestone')}: ${task.title}`;
          m.setAttribute('role', 'button');
          m.setAttribute('aria-label', `${t('ganttMilestone')}: ${task.title}`);
          m.dataset.taskBar = task.id;
          m.tabIndex = -1;
          m.addEventListener('keydown', (e) => keys(e, task, m));
          m.addEventListener('dblclick', () => openBox(task));
          bars.push(m);
          wrapper.append(m);
          handles(wrapper, task, l - 8, l + 8);
        } else {
          const b = el('div', 'cg-gantt-taskbar');
          if (movable) b.dataset.movable = '';
          if (task.conflict) b.dataset.conflict = 'true';
          b.style.cssText = `left:${l}px;width:${width}px;background:${c.soft};border:1.5px solid ${task.conflict ? 'var(--cg-danger,#f43f5e)' : isCritical ? '#f59e0b' : c.solid};box-shadow:${isCritical ? '0 0 14px rgba(245,158,11,.4)' : `0 4px 12px ${c.glow}`}`;
          b.title = title;
          b.setAttribute('role', 'button');
          b.setAttribute('aria-label', title);
          b.setAttribute('aria-keyshortcuts', `Enter L Alt+Shift+ArrowLeft Alt+Shift+ArrowRight${progressable ? ' Alt+ArrowUp Alt+ArrowDown' : ''}`);
          b.dataset.taskBar = task.id;
          b.tabIndex = -1;
          b.addEventListener('keydown', (e) => keys(e, task, b));
          b.addEventListener('pointerdown', (e) => drag(e, task, b));
          b.addEventListener('dblclick', (e) => {
            if (!(e.target as HTMLElement).closest('.cg-gantt-shift')) openBox(task);
          });
          if (resizable) {
            for (const edge of ['start', 'end'] as const) {
              const grip = el('span', 'cg-gantt-edge');
              grip.dataset.edge = edge;
              grip.title = t(edge === 'start' ? 'ganttResizeStart' : 'ganttResizeEnd');
              grip.setAttribute('aria-hidden', 'true');
              grip.addEventListener('pointerdown', (e) => resizeDrag(e, task, edge, b));
              b.append(grip);
            }
          }
          const fill = el('div', 'cg-gantt-fill');
          fill.style.cssText = `width:${task.progress}%;background:linear-gradient(90deg,${c.solid},${c.solid}cc)`;
          const text = el('div', 'cg-gantt-label');
          text.append(el('span', undefined, `${task.title} (${t('ganttDays', { n: days })})`));
          if (movable && width > 85) {
            // Pointer shortcuts only: the bar is the keyboard control (arrow keys move it), so these stay out of the tab order
            // and the accessibility tree, inside a role=button bar
            const shift = el('span', 'cg-gantt-shift');
            shift.setAttribute('aria-hidden', 'true');
            for (const [sign, key, glyph] of [[-1, 'ganttShiftEarlier', '‹'], [1, 'ganttShiftLater', '›']] as const) {
              const sb = el('span', undefined, glyph);
              sb.title = t(key);
              sb.setAttribute('aria-label', t(key));
              sb.addEventListener('click', () => shiftBy(task, sign, true));
              shift.append(sb);
            }
            text.append(shift);
          }
          b.append(fill, text);
          bars.push(b);
          wrapper.append(b);
          if (progressable) {
            const grip = el('span', 'cg-gantt-progress');
            grip.dataset.progressHandle = task.id;
            grip.title = t('ganttProgressHandle');
            grip.setAttribute('aria-hidden', 'true');
            grip.style.left = `${l + (width * task.progress) / 100 - 5}px`;
            grip.addEventListener('pointerdown', (e) => progressDrag(e, task, fill, grip, l, width));
            wrapper.append(grip);
          }
          handles(wrapper, task, l, l + width);
        }
        if (task.baseline) {
          const base = el('div', 'cg-gantt-base');
          base.dataset.baseline = task.id;
          base.title = `${t('ganttBaseline')}${varianceText ? `: ${varianceText}` : ''}`;
          const bl = xOf(task.baseline.startMs);
          base.style.cssText = `left:${bl}px;width:${Math.max(4, xOf(task.baseline.endMs) - bl)}px`;
          wrapper.append(base);
          if (variance !== 0) {
            const v = el('span', 'cg-gantt-var', t('ganttDays', { n: signed(variance) }));
            v.dataset.variance = task.id;
            v.style.cssText = `left:${l + width + 6}px;color:${variance > 0 ? 'var(--cg-danger,#f43f5e)' : 'var(--cg-success,#22c55e)'}`;
            wrapper.append(v);
          }
        }
        line.append(wrapper);
        body.append(line);
      });
      // One bar is in the tab order, the one that had the focus or else the first
      const keep = bars.find((b) => b.dataset.taskBar === focusId) ?? bars[0];
      for (const b of bars) b.tabIndex = b === keep ? 0 : -1;
      const keepLink = linkItems.find((g) => g.getAttribute('data-link-item') === selectedLink) ?? linkItems[0];
      for (const g of linkItems) g.setAttribute('tabindex', g === keepLink ? '0' : '-1');

      right.append(dayHead, body);
      inner.append(left, right);
      scrollBox.append(inner);
      chart.append(scrollBox);
      scrollBox.scrollLeft = scroll.left;
      scrollBox.scrollTop = scroll.top;

      if (o.showResourceLoad && o.resourceField) {
        const loads = resourceLoad(ganttAssignments(tasks, hoursMode), calendar);
        if (loads.length > 0) chart.append(resources(loads, calendar, minMs, totalDays, pxPerDay));
      }
      // The user moved a task by keyboard, and the chart was drawn again
      if (refocus) {
        bars.find((b) => b.dataset.taskBar === refocus)?.focus();
        refocus = null;
      } else if (focused) bars.find((b) => b.dataset.taskBar === focused)?.focus();
      else if (focusedLink) linkItems.find((g) => g.getAttribute('data-link-item') === focusedLink)?.focus();
    };

    /** The load of each resource, a day at a time. A day over the hours a working day holds is drawn in red. */
    const resources = (loads: ReturnType<typeof resourceLoad>, calendar: ElementGanttView['calendar'], minMs: number, totalDays: number, pxPerDay: number): HTMLElement => {
      const capacity = calendar?.hoursPerDay && calendar.hoursPerDay > 0 ? calendar.hoursPerDay : 8;
      const firstDay = Math.round(minMs / DAY_MS);
      const scale = Math.max(capacity, ...loads.map((l) => l.peak)) * 1.1;
      const wrap = el('div', 'cg-gantt-res');
      wrap.setAttribute('role', 'group');
      wrap.setAttribute('aria-label', t('ganttResources'));
      wrap.dataset.resourceLoad = '';
      const names = el('div', 'cg-gantt-res-names');
      // It scrolls, so the keyboard needs to reach it
      names.tabIndex = 0;
      names.append(el('div', 'cg-gantt-res-head', t('ganttResources')));
      const gridBox = el('div', 'cg-gantt-res-grid');
      const inner = el('div');
      inner.style.cssText = `width:${totalDays * pxPerDay}px;min-width:100%;position:relative;direction:ltr`;
      const gap = el('div');
      gap.style.height = '28px';
      inner.append(gap);
      for (const l of loads) {
        const over = l.overloaded.length > 0;
        const n = el('div', 'cg-gantt-res-name');
        n.dataset.resourceName = l.resource;
        const peak = el('span', over ? 'cg-gantt-note-bad' : 'cg-gantt-muted', `${over ? `${t('ganttOverloaded')} · ` : ''}${t('ganttPeakHours', { n: Math.round(l.peak * 10) / 10 })}`);
        n.append(el('span', undefined, l.resource), peak);
        names.append(n);
        const row = el('div', 'cg-gantt-res-row');
        row.dataset.resourceRow = l.resource;
        const cap = el('div', 'cg-gantt-cap');
        cap.style.bottom = `${3 + (capacity / scale) * BAR_AREA}px`;
        row.append(cap);
        const by = new Map(l.days.map((d) => [d.day, d.hours]));
        for (let i = 0; i < totalDays; i++) {
          const day = firstDay + i;
          const hours = by.get(day);
          if (!hours) continue;
          const high = hours > capacity + 1e-9;
          const b = el('div', 'cg-gantt-load');
          b.dataset.loadDay = String(day);
          b.dataset.hours = String(hours);
          if (high) b.dataset.over = 'true';
          b.title = t('ganttLoadTitle', { resource: l.resource, hours: Math.round(hours * 10) / 10 });
          b.style.cssText = `left:${i * pxPerDay + 1}px;width:${Math.max(2, pxPerDay - 2)}px;height:${Math.max(2, (hours / scale) * BAR_AREA)}px;background:${high ? 'var(--cg-danger,#f43f5e)' : isWorkingDay(day, calendar) ? 'var(--cg-accent)' : 'var(--cg-text-muted)'}`;
          row.append(b);
        }
        inner.append(row);
      }
      gridBox.append(inner);
      wrap.append(names, gridBox);
      return wrap;
    };

    const open = (): void => {
      chart = el('div', 'cg-gantt');
      chart.setAttribute('role', 'group');
      chart.setAttribute('aria-label', t('ganttTaskPhase'));
      // The table is hidden, not removed, so the grid keeps its place and its state
      grid.style.display = 'none';
      box.append(chart, live);
      dirty = true;
    };
    const close = (): void => {
      for (const off of [...drags]) off();
      dropBox();
      chart?.remove();
      sayLater.cancel();
      live.remove();
      chart = null;
      grid.style.display = '';
      lastRows = null;
    };

    const sync = (): void => {
      const o = options();
      if (o && !chart) open();
      else if (!o && chart) close();
      if (o && o !== lastOptions) {
        // A scale or highlight set again is taken, one the user changed with the buttons is kept until the option changes
        if (o.zoom !== lastOptions?.zoom && o.zoom) zoom = o.zoom;
        if (o.showCriticalPath !== lastOptions?.showCriticalPath && o.showCriticalPath !== undefined) critical = o.showCriticalPath;
        dirty = true;
      }
      lastOptions = o;
      draw();
    };
    sync();

    return {
      update: sync,
      render: () => draw(),
      dispose: close,
    };
  },
};
export default part;

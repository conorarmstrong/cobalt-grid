import '../locale-late.js';
import type { GridRow } from '@cobalt-grid/core';
import type { ElementPart } from './host.js';
import { BOARD_CSS, itemDialog, scopeDialog, type BoardEnv, type BoardHandle } from './board-ui.js';
import type { ElementCalendarView, ElementKanbanView } from './types.js';

// The Kanban and calendar views: the grid's rows shown as cards in lanes, or as events in a month, a week or a day. They take the place of the
// rows, and the toolbar stays, so the grid's search, filters and sort still decide which rows show. The board code loads on demand: this part
// is small, and the Kanban board and the calendar are each their own chunk. A change the user asks for is raised as an event, for the page to
// write, as in the React views.

type Rec = Record<string, unknown>;

const part: ElementPart = {
  install(cx) {
    cx.css(BOARD_CSS);
    const wrap = cx.root.querySelector<HTMLElement>('.wrap')!;
    const gridbox = cx.root.querySelector<HTMLElement>('.gridbox')!;
    const layer = cx.slot('popups');
    const t = cx.ctx.t;
    const live = document.createElement('div');
    live.className = 'cg-board-live';
    live.setAttribute('role', 'status');
    live.setAttribute('aria-live', 'polite');
    const host = document.createElement('div');
    host.className = 'cg-board';

    const kanban = () => cx.prop<ElementKanbanView>('kanbanView');
    const calendar = () => cx.prop<ElementCalendarView>('calendarView');
    const which = (): 'kanban' | 'calendar' | null => (kanban() ? 'kanban' : calendar() ? 'calendar' : null);

    let shown: 'kanban' | 'calendar' | null = null;
    let handle: BoardHandle | null = null;
    // A board that is still loading when the properties change again is dropped
    let ticket = 0;
    let rows: unknown;

    const allow = (what: 'move' | 'edit' | 'create' | 'delete'): boolean => {
      if (cx.el.hasAttribute('read-only')) return false;
      const a = (shown === 'kanban' ? kanban()?.allow : calendar()?.allow) as Partial<Record<typeof what, boolean>> | undefined;
      return a?.[what] !== false;
    };
    const env: BoardEnv = {
      t,
      host,
      // Every row the grid's filters leave, not one page of them: the pager is hidden in a board, so there is no way to the other pages
      rows: () => cx.engine.getState().processedRows.filter((r) => !r.kind || r.kind === 'data') as GridRow<Rec>[],
      can: allow,
      emit: (name, detail) => cx.emit(name, detail),
      announce(text) {
        // The text is set again after the region is emptied, so the same words are read twice
        live.textContent = '';
        setTimeout(() => (live.textContent = text));
      },
      openItem: (o) => itemDialog(layer, t, o),
      askScope: (o) => scopeDialog(layer, t, o),
    };

    const show = (on: boolean): void => {
      if (on === host.isConnected) return;
      // The side bar, when on, puts the rows in a row of its own: the board goes before that
      if (on) {
        wrap.insertBefore(host, gridbox.parentElement === wrap ? gridbox : gridbox.parentElement);
        wrap.append(live);
      } else {
        host.remove();
        live.remove();
      }
      wrap.classList.toggle('cg-board-mode', on);
    };

    const sync = (): void => {
      const next = which();
      if (next === shown) {
        handle?.update();
        return;
      }
      handle?.dispose();
      handle = null;
      shown = next;
      show(next !== null);
      if (next === null) return;
      const mine = ++ticket;
      const open = next === 'kanban' ? import('./board-kanban.js').then((m) => m.mountKanban(env, () => kanban()!)) : import('./board-calendar.js').then((m) => m.mountCalendar(env, () => calendar()!, () => calendar()?.locale ?? (cx.el.getAttribute('locale') || cx.el.lang || undefined)));
      void open.then((h) => {
        if (mine !== ticket) h.dispose();
        else handle = h;
      });
    };
    sync();

    return {
      update: sync,
      render(state) {
        // The board follows the rows the grid shows, which change with its filters, search and sort
        if (state.processedRows === rows) return;
        rows = state.processedRows;
        handle?.update();
      },
      dispose() {
        ticket++;
        handle?.dispose();
        handle = null;
        shown = null;
        show(false);
      },
    };
  },
};
export default part;

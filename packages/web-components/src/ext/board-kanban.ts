import { UNASSIGNED_LANE, heldLane, initials, itemChanges, itemFields, kanbanCards, kanbanLanes, laneAccent, type ItemFieldSpec } from '@cobalt-grid/core/internal/lazy';
import type { GridRow, RowId } from '@cobalt-grid/core';
import { arrowStep, findItem, type BoardEnv, type BoardHandle } from './board-ui.js';
import { h } from './h.js';
import type { ElementKanbanView } from './types.js';

// The Kanban board of the element: lanes from a column, cards that move between lanes by drag or by Alt and an arrow key, and a box to add,
// change and delete a card. The lanes, the colours and what the box writes are the React `KanbanView`'s, from `@cobalt-grid/core/internal/lazy`.

type Rec = Record<string, unknown>;
type Row = GridRow<Rec>;

export function mountKanban(env: BoardEnv, options: () => ElementKanbanView): BoardHandle {
  const { host, t } = env;
  let dragId: RowId | null = null;
  let open: (() => void) | null = null;
  const cleanups: Array<() => void> = [];
  let current: string | null = null;

  const laneName = (lane: string) => (lane === UNASSIGNED_LANE ? t('kanbanUnassigned') : lane);
  const model = () => {
    const o = options();
    const rows = env.rows();
    const lanes = kanbanLanes(rows, o.laneField, o.lanes);
    return { o, rows, lanes, cards: kanbanCards(rows, o.laneField, lanes) };
  };
  const canOpen = () => env.can('edit') || env.can('delete');

  const close = () => {
    open?.();
    open = null;
  };

  /** The box for a card, or for a new one that starts in a lane */
  const edit = (target: { row: Row } | { lane: string }) => {
    const { o, rows, lanes } = model();
    const row = 'row' in target ? target.row : undefined;
    const rec: Rec = 'row' in target ? target.row.data : target.lane === UNASSIGNED_LANE ? {} : { [o.laneField]: target.lane };
    const specs: ItemFieldSpec[] = [
      { field: o.titleField, type: 'text', required: true },
      { field: o.laneField, type: 'select', options: lanes.map((l) => ({ value: l === UNASSIGNED_LANE ? '' : l, label: laneName(l) })) },
      { field: o.subtitleField, type: 'text' },
      { field: o.badgeField, type: 'text' },
      { field: o.progressField, type: 'number' },
    ];
    const fields = itemFields(specs, rec, o.fieldLabels);
    const withLane = (values: Rec) => heldLane(rows, o.laneField, values);
    close();
    open = env.openItem({
      heading: t(row ? 'itemEdit' : 'itemAdd'),
      fields,
      onSave: row && !env.can('edit') ? undefined : (text) => {
        close();
        if (row) {
          const changes = itemChanges(fields, text, rec);
          if (Object.keys(changes).length > 0) env.emit('cobalt-item-edit', { rowId: row.id, changes: withLane(changes) });
          return;
        }
        const typed = itemChanges(fields.map((f) => ({ ...f, value: '' })), text, {});
        if (env.can('create')) env.emit('cobalt-item-create', { values: withLane(Object.fromEntries(Object.entries(typed).filter(([, v]) => v !== null))) });
      },
      onDelete: row && env.can('delete') ? () => {
        close();
        env.emit('cobalt-item-delete', { rowId: row.id });
      } : undefined,
      onClose: () => {
        close();
        (row ? findItem(host, String(row.id)) : host.querySelector<HTMLElement>('.cg-kb-add'))?.focus();
      },
    });
  };

  const moveCard = (row: Row, lane: string) => {
    env.emit('cobalt-card-move', { rowId: row.id, lane });
    const o = options();
    env.announce(t('kanbanMoved', { title: String(row.data[o.titleField] ?? row.id), lane: laneName(lane) }));
  };

  const focusCard = (id: string) => findItem(host, id)?.focus();

  const draw = () => {
    const { o, lanes, cards } = model();
    const active = (host.getRootNode() as ShadowRoot | Document).activeElement;
    const focused = active && host.contains(active) ? active.getAttribute('data-item-id') : null;
    const ids = cards.flat().map((r) => String(r.id));
    const entry = current !== null && ids.includes(current) ? current : ids[0];
    for (const c of cleanups.splice(0)) c();
    const board = h('div', { class: 'cg-kb', role: 'group', 'aria-label': t('kanbanBoard') });
    board.style.gridTemplateColumns = `repeat(${Math.max(1, lanes.length)}, minmax(240px, 1fr))`;
    lanes.forEach((lane, laneIdx) => {
      const accent = laneAccent(lane, laneIdx);
      const column = h('div', { class: 'cg-kb-lane', role: 'group', 'aria-label': t('kanbanLaneLabel', { lane: laneName(lane), n: cards[laneIdx].length }), 'data-lane': lane });
      column.style.setProperty('--cg-kb-accent', accent);
      column.addEventListener('dragover', (e) => {
        if (dragId === null || !env.can('move')) return;
        e.preventDefault();
        column.classList.add('cg-over');
      });
      column.addEventListener('dragleave', (e) => {
        if (!column.contains(e.relatedTarget as Node | null)) column.classList.remove('cg-over');
      });
      column.addEventListener('drop', (e) => {
        e.preventDefault();
        column.classList.remove('cg-over');
        const row = cards.flat().find((r) => r.id === dragId);
        dragId = null;
        if (row && lane !== laneOfRow(row, o.laneField)) moveCard(row, lane);
      });
      const head = h('div', { class: 'cg-kb-head' }, h('div', { class: 'cg-kb-name' }, h('span', { class: 'cg-kb-dot', 'aria-hidden': 'true' }), h('span', {}, laneName(lane))), h('span', { class: 'cg-kb-count' }, String(cards[laneIdx].length)));
      if (env.can('create')) {
        const add = h('button', { type: 'button', class: 'btn cg-kb-add', title: t('itemAdd'), 'aria-label': `${t('itemAdd')}: ${laneName(lane)}` }, '+');
        add.addEventListener('click', () => edit({ lane }));
        head.append(add);
      }
      const list = h('div', { class: 'cg-kb-cards', role: 'list', 'aria-label': laneName(lane) });
      for (const row of cards[laneIdx]) list.append(card(row, lane, laneIdx, String(row.id) === entry));
      column.append(head, list);
      board.append(column);
    });
    host.replaceChildren(board);
    if (focused !== null) focusCard(focused);
  };

  const laneOfRow = (row: Row, field: string) => String(row.data[field] ?? UNASSIGNED_LANE);

  const card = (row: Row, lane: string, laneIdx: number, entry: boolean): HTMLElement => {
    const { o, lanes, cards } = model();
    const rec = row.data;
    const id = String(row.id);
    const title = String(rec[o.titleField] ?? row.id);
    const node = h('div', { class: 'cg-kb-card', role: 'listitem', 'data-item-id': id, tabindex: entry ? 0 : -1, draggable: env.can('move') ? 'true' : undefined, 'data-open': canOpen() ? '' : undefined, 'aria-label': title });
    node.addEventListener('focus', () => (current = id));
    if (o.renderCard) {
      const out = o.renderCard({ row, lane, title }, node);
      if (typeof out === 'function') cleanups.push(out);
      else if (typeof out === 'string') node.textContent = out;
      else if (out) node.append(out);
    } else {
      node.append(h('div', { class: 'cg-kb-title' }, title));
      const pct = o.progressField ? Math.max(0, Math.min(100, Number(rec[o.progressField]) || 0)) : null;
      if (pct !== null) {
        const fill = h('div', { class: 'cg-kb-fill' });
        fill.style.width = `${pct}%`;
        node.append(h('div', { class: 'cg-kb-bar' }, h('div', { class: 'cg-kb-track' }, fill), h('span', {}, `${pct}%`)));
      }
      const owner = o.subtitleField ? String(rec[o.subtitleField] ?? '') : '';
      const foot = h('div', { class: 'cg-kb-foot' }, o.badgeField && rec[o.badgeField] != null ? h('span', { class: 'cg-kb-badge' }, String(rec[o.badgeField])) : h('span'));
      if (owner) foot.append(h('span', { class: 'cg-kb-owner', title: owner }, h('span', { class: 'cg-kb-avatar', 'aria-hidden': 'true' }, initials(owner)), owner));
      node.append(foot);
    }
    node.addEventListener('click', () => canOpen() && edit({ row }));
    node.addEventListener('dragstart', (e) => {
      dragId = row.id;
      node.classList.add('cg-drag');
      e.dataTransfer?.setData('text/plain', title);
    });
    node.addEventListener('dragend', () => {
      dragId = null;
      node.classList.remove('cg-drag');
      host.querySelectorAll('.cg-over').forEach((n) => n.classList.remove('cg-over'));
    });
    node.addEventListener('keydown', (e) => {
      if (e.target !== node) return;
      if ((e.key === 'Enter' || e.key === ' ') && canOpen()) {
        e.preventDefault();
        edit({ row });
        return;
      }
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        const step = arrowStep(e);
        if (e.altKey) {
          // Alt moves the card to the next lane. Focus follows it when the page has written the move.
          const next = lanes[laneIdx + step];
          if (next !== undefined && env.can('move')) {
            current = id;
            moveCard(row, next);
          }
          return;
        }
        // Without Alt the arrow goes to the card beside, at the same height in the next lane that has one
        for (let l = laneIdx + step; l >= 0 && l < lanes.length; l += step) {
          const there = cards[l];
          if (there.length > 0) return focusCard(String(there[Math.min(there.length - 1, cards[laneIdx].indexOf(row))].id));
        }
        return;
      }
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault();
        const here = cards[laneIdx];
        const next = here[here.indexOf(row) + (e.key === 'ArrowDown' ? 1 : -1)];
        if (next) focusCard(String(next.id));
      }
    });
    return node;
  };

  draw();
  return {
    update: draw,
    dispose() {
      close();
      for (const c of cleanups.splice(0)) c();
      host.replaceChildren();
    },
  };
}

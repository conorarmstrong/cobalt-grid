import { UNASSIGNED_LANE, heldLane, initials, itemChanges, itemFields, kanbanBoard, kanbanDropIndex, kanbanPlace, kanbanStep, kanbanWip, laneAccent, laneOf, swimlaneOf, type ItemFieldSpec } from '@cobalt-grid/core/internal/lazy';
import type { GridRow, RowId } from '@cobalt-grid/core';
import { arrowStep, findItem, type BoardEnv, type BoardHandle, type ItemPlace } from './board-ui.js';
import { h } from './h.js';
import type { ElementKanbanView } from './types.js';

// The Kanban board of the element: lanes from a column, swimlanes from a second one, work in progress limits, cards that move between lanes
// and swimlanes and change place in a lane by drag or by Alt and an arrow key, lanes that fold away, and a box to add, change and delete a card. The lanes, the colours and what the box writes are the React `KanbanView`'s, from `@cobalt-grid/core/internal/lazy`.

type Rec = Record<string, unknown>;
type Row = GridRow<Rec>;

export function mountKanban(env: BoardEnv, options: () => ElementKanbanView): BoardHandle {
  const { host, t } = env;
  let dragId: RowId | null = null;
  let open: (() => void) | null = null;
  const cleanups: Array<() => void> = [];
  let current: string | null = null;
  // What the open card box calls when the board is drawn again, so its place buttons follow the lane
  let syncPlace: (() => void) | null = null;

  const laneName = (lane: string) => (lane === UNASSIGNED_LANE ? t('kanbanUnassigned') : lane);
  const model = () => {
    const o = options();
    const rows = env.rows();
    const board = kanbanBoard(rows, o);
    const totals = board.lanes.map((_, l) => board.cells.reduce((n, sw) => n + sw[l].length, 0));
    return { o, rows, ...board, totals };
  };
  // Which lanes and swimlanes are folded away. A new list in the options starts them again from that list.
  const folded = { lane: new Set<string>(), swimlane: new Set<string>() };
  const seeds: Record<'lane' | 'swimlane', string | null> = { lane: null, swimlane: null };
  const reseed = (o: ElementKanbanView) => {
    for (const [kind, names] of [['lane', o.collapsedLanes], ['swimlane', o.collapsedSwimlanes]] as const) {
      const seed = [...(names ?? [])].sort().join('\u0000');
      if (seed === seeds[kind]) continue;
      seeds[kind] = seed;
      folded[kind] = new Set(names);
    }
  };
  let refused = '';
  const canOpen = () => env.can('edit') || env.can('delete');

  const close = () => {
    open?.();
    open = null;
    syncPlace = null;
  };

  /** The box for a card, or for a new one that starts in a lane */
  const edit = (target: { row: Row } | { lane: string; swimlane?: string }) => {
    const { o, rows, lanes, swimlanes } = model();
    const row = 'row' in target ? target.row : undefined;
    const rec: Rec = 'row' in target ? target.row.data : { ...(target.lane === UNASSIGNED_LANE ? {} : { [o.laneField]: target.lane }), ...(o.swimlaneField && target.swimlane !== undefined && target.swimlane !== UNASSIGNED_LANE ? { [o.swimlaneField]: target.swimlane } : {}) };
    const specs: ItemFieldSpec[] = [
      { field: o.titleField, type: 'text', required: true },
      { field: o.laneField, type: 'select', options: lanes.map((l) => ({ value: l === UNASSIGNED_LANE ? '' : l, label: laneName(l) })) },
      ...(o.swimlaneField && swimlanes ? [{ field: o.swimlaneField, type: 'select' as const, options: swimlanes.map((l) => ({ value: l === UNASSIGNED_LANE ? '' : l, label: laneName(l) })) }] : []),
      { field: o.subtitleField, type: 'text' },
      { field: o.badgeField, type: 'text' },
      { field: o.progressField, type: 'number' },
    ];
    const fields = itemFields(specs, rec, o.fieldLabels);
    const withLane = (values: Rec) => (o.swimlaneField ? heldLane(rows, o.swimlaneField, heldLane(rows, o.laneField, values)) : heldLane(rows, o.laneField, values));
    close();
    open = env.openItem({
      heading: t(row ? 'itemEdit' : 'itemAdd'),
      fields,
      place: row && env.can('move') ? place(row.id) : undefined,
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

  /** Where a card is in its lane, as the board holds it now */
  const placeOf = (id: RowId) => {
    const { lanes, cells } = model();
    for (let s = 0; s < cells.length; s++) {
      for (let l = 0; l < lanes.length; l++) {
        const at = cells[s][l].findIndex((r) => r.id === id);
        if (at >= 0) return { row: cells[s][l][at], lane: lanes[l], swim: s, at, count: cells[s][l].length };
      }
    }
    return null;
  };

  /** The buttons of a card's box that put it one place earlier or later in its lane. Nothing when it has no neighbour. */
  const place = (id: RowId): ItemPlace | undefined => {
    if ((placeOf(id)?.count ?? 0) < 2) return undefined;
    const can = (delta: -1 | 1) => {
      const at = placeOf(id);
      return at !== null && at.at + delta >= 0 && at.at + delta < at.count;
    };
    return {
      label: t('kanbanPosition'),
      can,
      move: (delta) => {
        const at = placeOf(id);
        if (at && can(delta)) moveTo(at.row, at.lane, at.swim, at.at + delta);
      },
      watch: (sync) => {
        syncPlace = sync;
      },
    };
  };

  const focusCard = (id: string) => findItem(host, id)?.focus();

  /** Puts a card in a lane and swimlane at `index`, or last, and tells the page. Returns whether it did. */
  const moveTo = (row: Row, lane: string, swim: number, index: number): boolean => {
    const { o, lanes, swimlanes, cells, totals } = model();
    const l = lanes.indexOf(lane);
    const cell = cells[swim][l];
    const title = String(row.data[o.titleField] ?? row.id);
    const sameLane = laneOf(row, o.laneField) === lane;
    const swimName = swimlanes ? swimlanes[swim] : undefined;
    const sameSwim = swimlanes === null || swimlaneOf(row, o.swimlaneField as string) === swimName;
    const limit = o.wipLimits?.[lane];
    if (!sameLane && o.wipBlock && limit !== undefined && kanbanWip(totals[l], limit)?.full) {
      refused = t('kanbanLaneFull', { lane: laneName(lane), limit });
      env.announce(refused);
      draw();
      return false;
    }
    const wasRefused = refused !== '';
    refused = '';
    const move = kanbanPlace(cell, row.id, index, o.orderField);
    if (swimName !== undefined) move.swimlane = swimName;
    if (sameLane && sameSwim && move.index === cell.indexOf(row)) {
      if (wasRefused) draw();
      return false;
    }
    env.emit('cobalt-card-move', { rowId: row.id, lane, ...move });
    // Without an order field the board cannot tell whether the page kept the new place in its lane, so it does not say it did
    if (!sameLane || !sameSwim || o.orderField) {
      env.announce(
        !sameLane
          ? t('kanbanMoved', { title, lane: laneName(lane) })
          : !sameSwim
            ? t('kanbanMovedSwimlane', { title, swimlane: laneName(swimName as string) })
            : t('kanbanReordered', { title, pos: move.index + 1, n: cell.length, lane: laneName(lane) })
      );
    }
    if (wasRefused) draw();
    return true;
  };

  const fold = (kind: 'lane' | 'swimlane', name: string) => {
    const set = folded[kind];
    const collapsed = !set.delete(name);
    if (collapsed) set.add(name);
    options().onCollapse?.(kind === 'lane' ? { lane: name, collapsed } : { swimlane: name, collapsed });
    draw();
  };

  const toggle = (kind: 'lane' | 'swimlane', name: string): HTMLElement => {
    const isFolded = folded[kind].has(name);
    const label = t(isFolded ? 'kanbanExpand' : 'kanbanCollapse', { name: laneName(name) });
    const btn = h('button', { type: 'button', class: 'btn cg-kb-fold', title: label, 'aria-label': label, 'aria-expanded': String(!isFolded), 'data-fold': `${kind}:${name}` }, isFolded ? '\u25B4' : '\u25BE');
    btn.addEventListener('click', () => fold(kind, name));
    return btn;
  };

  const draw = () => {
    const { o, lanes, swimlanes, cells, totals } = model();
    reseed(o);
    // A card that was being dragged is gone with the old draw, and takes its end event with it
    dragId = null;
    const collapse = Boolean(o.collapsible);
    const laneFolded = (l: number) => collapse && folded.lane.has(lanes[l]);
    const swimFolded = (s: number) => collapse && swimlanes !== null && folded.swimlane.has(swimlanes[s]);
    const active = (host.getRootNode() as ShadowRoot | Document).activeElement;
    const focused = active && host.contains(active) ? active.getAttribute('data-item-id') : null;
    const shown = cells.flatMap((sw, s) => sw.flatMap((c, l) => (swimFolded(s) || laneFolded(l) ? [] : c)));
    const ids = shown.map((r) => String(r.id));
    const entry = current !== null && ids.includes(current) ? current : ids[0];
    for (const c of cleanups.splice(0)) c();
    const template = `${lanes.map((_, l) => (laneFolded(l) ? '56px' : 'minmax(240px, 1fr)')).join(' ') || 'minmax(240px, 1fr)'}`;
    const board = h('div', { class: swimlanes ? 'cg-kb cg-kb-swim' : 'cg-kb', role: 'group', 'aria-label': t('kanbanBoard') });
    if (!swimlanes) board.style.gridTemplateColumns = template;

    const laneLabel = (lane: string, l: number) => {
      const wip = kanbanWip(totals[l], o.wipLimits?.[lane]);
      return wip ? t(wip.over ? 'kanbanLaneOver' : 'kanbanLaneLimit', { lane: laneName(lane), n: totals[l], limit: wip.limit }) : t('kanbanLaneLabel', { lane: laneName(lane), n: totals[l] });
    };
    const head = (lane: string, l: number, addTo: (() => void) | null) => {
      const wip = kanbanWip(totals[l], o.wipLimits?.[lane]);
      const count = h('span', { class: 'cg-kb-count', 'data-over-limit': wip?.over ? 'true' : undefined }, wip ? `${totals[l]}/${wip.limit}` : String(totals[l]));
      const top = h('div', { class: 'cg-kb-head' }, h('div', { class: 'cg-kb-name' }, h('span', { class: 'cg-kb-dot', 'aria-hidden': 'true' }), h('span', {}, laneName(lane))), count);
      if (collapse) top.append(toggle('lane', lane));
      if (addTo && !laneFolded(l) && env.can('create')) {
        const add = h('button', { type: 'button', class: 'btn cg-kb-add', title: t('itemAdd'), 'aria-label': `${t('itemAdd')}: ${laneName(lane)}` }, '+');
        add.addEventListener('click', addTo);
        top.append(add);
      }
      return top;
    };
    const dropOn = (node: HTMLElement, lane: string, l: number, swim: number) => {
      node.addEventListener('dragover', (e) => {
        if (dragId === null || !env.can('move') || laneFolded(l)) return;
        e.preventDefault();
        node.classList.add('cg-over');
      });
      node.addEventListener('dragleave', (e) => {
        if (!node.contains(e.relatedTarget as Node | null)) node.classList.remove('cg-over');
      });
      node.addEventListener('drop', (e) => {
        e.preventDefault();
        node.classList.remove('cg-over');
        const row = cells.flat(2).find((r) => r.id === dragId);
        dragId = null;
        if (!row || laneFolded(l)) return;
        const mids = Array.from(node.querySelectorAll<HTMLElement>('[data-item-id]'))
          .filter((n) => n.dataset.itemId !== String(row.id))
          .map((n) => {
            const r = n.getBoundingClientRect();
            return r.top + r.height / 2;
          });
        moveTo(row, lane, swim, kanbanDropIndex(mids, e.clientY));
      });
    };
    const list = (lane: string, l: number, swim: number) => {
      const ul = h('div', { class: 'cg-kb-cards', role: 'list', 'aria-label': swimlanes ? `${laneName(lane)}, ${laneName(swimlanes[swim])}` : laneName(lane) });
      for (const row of cells[swim][l]) ul.append(card(row, lane, l, swim, String(row.id) === entry, { laneFolded, swimFolded }));
      return ul;
    };

    if (!swimlanes) {
      lanes.forEach((lane, l) => {
        const wip = kanbanWip(totals[l], o.wipLimits?.[lane]);
        const column = h('div', { class: 'cg-kb-lane', role: 'group', 'aria-label': laneLabel(lane, l), 'data-lane': lane, 'data-over-limit': wip?.over ? 'true' : undefined, 'data-folded': laneFolded(l) ? '' : undefined });
        column.style.setProperty('--cg-kb-accent', laneAccent(lane, l));
        dropOn(column, lane, l, 0);
        column.append(head(lane, l, () => edit({ lane })));
        if (!laneFolded(l)) column.append(list(lane, l, 0));
        board.append(column);
      });
    } else {
      const heads = h('div', { class: 'cg-kb-row' });
      heads.style.gridTemplateColumns = template;
      lanes.forEach((lane, l) => {
        const wip = kanbanWip(totals[l], o.wipLimits?.[lane]);
        const column = h('div', { class: 'cg-kb-lanehead', role: 'group', 'aria-label': laneLabel(lane, l), 'data-lane': lane, 'data-over-limit': wip?.over ? 'true' : undefined, 'data-folded': laneFolded(l) ? '' : undefined });
        column.style.setProperty('--cg-kb-accent', laneAccent(lane, l));
        column.append(head(lane, l, null));
        heads.append(column);
      });
      board.append(heads);
      swimlanes.forEach((swim, s) => {
        const count = cells[s].reduce((n, c) => n + c.length, 0);
        const isFolded = swimFolded(s);
        const section = h('section', { class: 'cg-kb-swimlane', role: 'group', 'aria-label': t('kanbanSwimlaneLabel', { swimlane: laneName(swim), n: count }), 'data-swimlane': swim });
        const top = h('div', { class: 'cg-kb-swim-head' });
        if (collapse) top.append(toggle('swimlane', swim));
        top.append(h('span', { class: 'cg-kb-swim-name' }, laneName(swim)), h('span', { class: 'cg-kb-count' }, String(count)));
        section.append(top);
        if (!isFolded) {
          const row = h('div', { class: 'cg-kb-row' });
          row.style.gridTemplateColumns = template;
          lanes.forEach((lane, l) => {
            const column = h('div', { class: 'cg-kb-lane', role: 'group', 'aria-label': `${laneName(lane)}, ${laneName(swim)}`, 'data-lane': lane, 'data-swimlane': swim, 'data-folded': laneFolded(l) ? '' : undefined });
            column.style.setProperty('--cg-kb-accent', laneAccent(lane, l));
            dropOn(column, lane, l, s);
            if (!laneFolded(l)) {
              if (env.can('create')) {
                const add = h('button', { type: 'button', class: 'btn cg-kb-add', title: t('itemAdd'), 'aria-label': `${t('itemAdd')}: ${laneName(lane)}, ${laneName(swim)}` }, '+');
                add.addEventListener('click', () => edit({ lane, swimlane: swim }));
                column.append(add);
              }
              column.append(list(lane, l, s));
            }
            row.append(column);
          });
          section.append(row);
        }
        board.append(section);
      });
    }
    syncPlace?.();
    host.replaceChildren(...(refused !== '' ? [h('div', { class: 'cg-kb-refused', role: 'alert' }, refused)] : []), board);
    if (focused !== null) focusCard(focused);
  };

  const card = (row: Row, lane: string, laneIdx: number, swim: number, entry: boolean, fold: { laneFolded: (l: number) => boolean; swimFolded: (s: number) => boolean }): HTMLElement => {
    const { o, lanes, swimlanes, cells } = model();
    const rec = row.data;
    const id = String(row.id);
    const cell = cells[swim][laneIdx];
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
          // Alt moves the card to the next lane that is open. Focus follows it when the page has written the move.
          const next = kanbanStep(laneIdx, step, lanes.length, fold.laneFolded);
          if (next >= 0 && env.can('move')) {
            current = id;
            moveTo(row, lanes[next], swim, Infinity);
          }
          return;
        }
        // Without Alt the arrow goes to the card beside, at the same height in the next lane that has one, in the same swimlane
        for (let l = laneIdx + step; l >= 0 && l < lanes.length; l += step) {
          const there = fold.laneFolded(l) ? [] : cells[swim][l];
          if (there.length > 0) return focusCard(String(there[Math.min(there.length - 1, cell.indexOf(row))].id));
        }
        return;
      }
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault();
        const down = e.key === 'ArrowDown';
        if (e.altKey) {
          if (!env.can('move')) return;
          if (e.shiftKey && swimlanes) {
            // Alt and Shift move the card to the next swimlane that is open
            const next = kanbanStep(swim, down ? 1 : -1, swimlanes.length, fold.swimFolded);
            if (next < 0) return;
            current = id;
            moveTo(row, lane, next, Infinity);
            return;
          }
          const to = cell.indexOf(row) + (down ? 1 : -1);
          if (to < 0 || to >= cell.length) return;
          current = id;
          moveTo(row, lane, swim, to);
          return;
        }
        const next = cell[cell.indexOf(row) + (down ? 1 : -1)];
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

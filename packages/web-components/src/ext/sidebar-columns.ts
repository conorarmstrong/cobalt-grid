import type { AggregationFnName, ColumnDef, GridState } from '@cobalt-grid/core';
import { canGroupColumn, canHideColumn, canPinColumn } from '../column-rules.js';
import { SIDE_BAR_AGGS, columnAreas, moveColumnStep, orderedColumns, searchColumns } from '@cobalt-grid/core/internal/side-bar';
import '../locale-late.js';
import { h } from './h.js';
import type { PartCx } from './host.js';
import { ICONS, svg, type Tr } from './sidebar-ui.js';

// The columns panel and the groups panel of the side bar: the React grid's lists, with the same buttons and the same changes to the engine.
// Both are redrawn from the grid's state, and the focus goes back to the button it was on.

type Data = Record<string, unknown>;
/** What a header drag carries. The same as `COLUMN_DRAG_MIME` in `@cobalt-grid/dom`, which a test holds this to. */
export const COLUMN_DRAG_MIME = 'application/x-cg-column';

export interface Panel {
  render(state: GridState<Data>): void;
  dispose?(): void;
}

const iconBtn = (icon: string, label: string, onClick: () => void, o: { disabled?: boolean; pressed?: boolean; k: string }): HTMLButtonElement => {
  const b = h('button', { type: 'button', class: 'cg-sb-btn', title: label, 'aria-label': label, 'data-k': o.k, disabled: o.disabled, 'aria-pressed': o.pressed === undefined ? undefined : String(o.pressed) }, svg(icon, 12));
  b.addEventListener('click', onClick);
  return b;
};

/** A place columns are dropped into, as chips. Each chip has a button, so the mouse is not required. */
function area(t: Tr, title: string, keys: string[], titleOf: (k: string) => string, onRemove: (k: string) => void, onDrop: (k: string) => void, extra?: (k: string) => Node): HTMLElement {
  const box = h('div', { class: 'cg-sb-area', role: 'group', 'aria-label': title }, h('div', { class: 'cg-sb-area-title' }, title));
  box.addEventListener('dragover', (e) => {
    if (!e.dataTransfer?.types.includes(COLUMN_DRAG_MIME)) return;
    e.preventDefault();
    box.classList.add('cg-sb-over');
  });
  box.addEventListener('dragleave', () => box.classList.remove('cg-sb-over'));
  box.addEventListener('drop', (e) => {
    e.preventDefault();
    box.classList.remove('cg-sb-over');
    const key = e.dataTransfer?.getData(COLUMN_DRAG_MIME);
    if (key) onDrop(key);
  });
  if (keys.length === 0) box.append(h('span', { class: 'cg-sb-muted' }, t('panelDropHere')));
  else {
    const ul = h('ul', { class: 'cg-sb-chips' });
    for (const key of keys) {
      const chip = h('li', { class: 'cg-sb-chip' }, titleOf(key));
      if (extra) chip.append(extra(key));
      const x = h('button', { type: 'button', class: 'cg-sb-x', 'aria-label': `${t('panelRemove')}: ${titleOf(key)}`, 'data-k': `rm:${box.getAttribute('aria-label')}:${key}` }, svg(ICONS.close, 10));
      x.addEventListener('click', () => onRemove(key));
      chip.append(x);
      ul.append(chip);
    }
    box.append(ul);
  }
  return box;
}

/** Keeps the focus on the same button when a panel is drawn again */
export function keepFocus(root: ShadowRoot, body: HTMLElement, draw: () => void): void {
  const k = (root.activeElement as HTMLElement | null)?.dataset?.k;
  const inside = k !== undefined && body.contains(root.activeElement);
  draw();
  if (!inside) return;
  const find = (want: string): HTMLElement | undefined => [...body.querySelectorAll<HTMLElement>('[data-k]')].find((e) => e.dataset.k === want && !(e as HTMLButtonElement).disabled);
  // A button that went disabled, as Move up does at the first place, hands the focus to the one beside it, or to the column's checkbox
  const [kind, ...rest] = k.split(':');
  const col = rest.join(':');
  const beside = kind === 'up' ? 'down' : kind === 'down' ? 'up' : '';
  (find(k) ?? (beside ? find(`${beside}:${col}`) : undefined) ?? (col ? find(`show:${col}`) : undefined))?.focus({ preventScroll: true });
}

export function mountColumns(cx: PartCx, body: HTMLElement): Panel {
  const t = cx.ctx.t as Tr;
  let search = '';
  let dragging: string | null = null;
  const input = h('input', { type: 'search', class: 'cg-sb-input', placeholder: t('searchColumns'), 'aria-label': t('searchColumns') });
  const content = h('div', { class: 'cg-sb-stack' });
  // Says where a moved column went, which the buttons alone do not
  const live = h('span', { class: 'sr-only', 'aria-live': 'polite' });
  body.append(h('div', { class: 'cg-sb-tool' }, input, content, live));
  input.addEventListener('input', () => {
    search = input.value;
    draw(cx.engine.getState() as GridState<Data>);
  });

  const draw = (state: GridState<Data>): void =>
    keepFocus(cx.root, body, () => {
      // A drag that began on a row this draw replaces never sends its end
      dragging = null;
      const engine = cx.engine;
      const titles = new Map(state.columns.map((c) => [c.key, c.title] as const));
      const titleOf = (k: string): string => titles.get(k) ?? k;
      const shown = searchColumns(orderedColumns(state.columns as ColumnDef<Data>[], state.columnOrder), search);
      // The moves go by the whole order, so a search that hides columns does not make one jump over them
      const keys = orderedColumns(state.columns as ColumnDef<Data>[], state.columnOrder).map((c) => c.key);
      const move = (col: ColumnDef<Data>, step: -1 | 1): void => {
        moveColumnStep(engine, keys, col.key, step);
        const n = orderedColumns(engine.getState().columns as ColumnDef<Data>[], engine.getState().columnOrder).findIndex((c) => c.key === col.key) + 1;
        live.textContent = t('announceColumnMoved', { col: col.title, n });
      };
      const a = columnAreas(engine, state);
      const toggle = (on: boolean, add: (k: string) => void, remove: (k: string) => void, key: string): void => (on ? remove(key) : add(key));
      const nodes: Node[] = [];

      const mode = h('input', { type: 'checkbox', checked: a.pivotOn, 'data-k': 'pivot-mode' });
      mode.addEventListener('change', () => engine.setPivot({ enabled: mode.checked }));
      nodes.push(h('label', { class: 'cg-sb-check' }, mode, h('span', {}, t('panelPivotMode'))));

      const showAll = h('button', { type: 'button', class: 'cg-sb-text', 'data-k': 'show-all' }, t('showAll'));
      showAll.addEventListener('click', () => engine.setColumnsHidden(shown.filter(canHideColumn).map((c) => c.key), false));
      const hideAll = h('button', { type: 'button', class: 'cg-sb-text', 'data-k': 'hide-all' }, t('hideAll'));
      hideAll.addEventListener('click', () => engine.setColumnsHidden(shown.slice(1).filter(canHideColumn).map((c) => c.key), true));
      nodes.push(h('div', { class: 'cg-sb-row' }, showAll, hideAll));

      const list = h('ul', { class: 'cg-sb-list', 'aria-label': t('columns') });
      shown.forEach((col) => {
        const i = keys.indexOf(col.key);
        const pin = state.pinnedColumns[col.key] !== undefined ? state.pinnedColumns[col.key] : col.pinned ?? null;
        const isGroup = a.groupKeys.includes(col.key);
        const isValue = a.values.some((v) => v.colKey === col.key);
        const isLabel = a.labelKeys.includes(col.key);
        const box = h('input', { type: 'checkbox', 'aria-label': col.title, checked: !state.hiddenColumns.has(col.key), disabled: !canHideColumn(col), 'data-k': `show:${col.key}` });
        box.addEventListener('change', () => engine.setColumnHidden(col.key, !box.checked));
        const actions = h('span', { class: 'cg-sb-actions' },
          iconBtn(ICONS.chevronDown, `${t('panelMoveUp')}: ${col.title}`, () => move(col, -1), { k: `up:${col.key}`, disabled: i === 0 || !engine.canMoveColumn(col.key, keys[i - 1], 'before') }),
          iconBtn(ICONS.chevronDown, `${t('panelMoveDown')}: ${col.title}`, () => move(col, 1), { k: `down:${col.key}`, disabled: i === keys.length - 1 || !engine.canMoveColumn(col.key, keys[i + 1], 'after') }),
          iconBtn(ICONS.pin, `${pin ? t('unpin') : t('pinLeft')}: ${col.title}`, () => engine.setColumnPinned(col.key, pin ? null : 'left'), { k: `pin:${col.key}`, pressed: pin !== null, disabled: !canPinColumn(col) }),
          iconBtn(ICONS.group, `${t('groupBy')}: ${col.title}`, () => toggle(isGroup, a.addGroup, a.removeGroup, col.key), { k: `group:${col.key}`, pressed: isGroup, disabled: !isGroup && !canGroupColumn(col) })
        );
        // The first button points up and the second down: the same arrow, turned over
        (actions.firstElementChild!.firstElementChild as SVGElement).style.transform = 'scaleY(-1)';
        if (a.pivotOn) {
          actions.append(
            iconBtn(ICONS.sigma, `${t('panelAsValue')}: ${col.title}`, () => toggle(isValue, a.addValue, a.removeValue, col.key), { k: `value:${col.key}`, pressed: isValue }),
            iconBtn(ICONS.pivot, `${t('panelAsLabel')}: ${col.title}`, () => toggle(isLabel, a.addLabel, a.removeLabel, col.key), { k: `label:${col.key}`, pressed: isLabel })
          );
        }
        const li = h('li', { class: 'cg-sb-item', 'data-col': col.key }, h('span', { class: 'cg-sb-grip', 'aria-hidden': 'true' }, svg(ICONS.grip, 12)), box, h('span', { class: 'cg-sb-label' }, col.title), actions);
        li.draggable = true;
        li.addEventListener('dragstart', (e) => {
          dragging = col.key;
          e.dataTransfer!.effectAllowed = 'copyMove';
          e.dataTransfer!.setData(COLUMN_DRAG_MIME, col.key);
          e.dataTransfer!.setData('text/plain', col.title);
        });
        const clear = (): void => {
          for (const el of list.querySelectorAll('.cg-sb-before,.cg-sb-after')) el.classList.remove('cg-sb-before', 'cg-sb-after');
        };
        li.addEventListener('dragend', () => {
          dragging = null;
          clear();
        });
        const side = (e: DragEvent): 'before' | 'after' => {
          const r = li.getBoundingClientRect();
          return e.clientY < r.top + r.height / 2 ? 'before' : 'after';
        };
        li.addEventListener('dragover', (e) => {
          if (!e.dataTransfer?.types.includes(COLUMN_DRAG_MIME) || dragging === col.key) return;
          e.preventDefault();
          clear();
          li.classList.add(`cg-sb-${side(e)}`);
        });
        li.addEventListener('dragleave', () => li.classList.remove('cg-sb-before', 'cg-sb-after'));
        li.addEventListener('drop', (e) => {
          // The row a drag began on may be gone, so the column comes from what the drag carries
          const from = e.dataTransfer?.getData(COLUMN_DRAG_MIME);
          if (!from || from === col.key) return;
          e.preventDefault();
          e.stopPropagation();
          const to = side(e);
          dragging = null;
          clear();
          if (engine.canMoveColumn(from, col.key, to)) engine.moveColumn(from, col.key, to);
        });
        list.append(li);
      });
      nodes.push(list);

      nodes.push(area(t, t('panelRowGroups'), a.groupKeys, titleOf, a.removeGroup, a.addGroup));
      if (a.pivotOn) {
        const agg = (key: string): Node => {
          const sel = h('select', { class: 'cg-sb-input cg-sb-agg', 'aria-label': `${t('panelAggregation')}: ${titleOf(key)}`, 'data-k': `agg:${key}` });
          for (const [name, label] of SIDE_BAR_AGGS) sel.append(h('option', { value: name }, t(label)));
          sel.value = a.values.find((v) => v.colKey === key)?.aggFunc ?? 'sum';
          sel.addEventListener('change', () => a.setAgg(key, sel.value as AggregationFnName));
          return sel;
        };
        nodes.push(area(t, t('panelValues'), a.values.map((v) => v.colKey), titleOf, a.removeValue, a.addValue, agg));
        nodes.push(area(t, t('panelColumnLabels'), a.labelKeys, titleOf, a.removeLabel, a.addLabel));
      }
      content.replaceChildren(...nodes);
    });

  draw(cx.engine.getState() as GridState<Data>);
  return { render: draw };
}

/** The Row groups panel: the grouped columns in order, each with a way to remove it, and a list to add one. */
export function mountGroups(cx: PartCx, body: HTMLElement): Panel {
  const t = cx.ctx.t as Tr;
  const root = h('div', { class: 'cg-sb-tool' });
  body.append(root);
  const draw = (state: GridState<Data>): void =>
    keepFocus(cx.root, body, () => {
      const engine = cx.engine;
      const grouped = state.grouping.columns;
      const cols = grouped.map((k) => state.columns.find((c) => c.key === k)).filter((c): c is NonNullable<typeof c> => c !== undefined);
      const nodes: Node[] = [];
      if (cols.length === 0) nodes.push(h('span', { class: 'cg-sb-muted' }, t('groupPanelHint')));
      else {
        const ol = h('ol', { class: 'cg-sb-chips' });
        for (const col of cols) {
          const x = h('button', { type: 'button', class: 'cg-sb-x', 'aria-label': `${t('ungroup')}: ${col.title}`, 'data-k': `ungroup:${col.key}` }, svg(ICONS.close, 10));
          x.addEventListener('click', () => engine.setGrouping({ columns: grouped.filter((k) => k !== col.key) }));
          ol.append(h('li', { class: 'cg-sb-chip' }, col.title, x));
        }
        nodes.push(ol);
      }
      const addable = state.columns.filter((c) => !grouped.includes(c.key) && canGroupColumn(c));
      if (addable.length > 0) {
        const sel = h('select', { class: 'cg-sb-input', 'aria-label': t('groupsAddColumn'), 'data-k': 'add-group' }, h('option', { value: '' }, t('groupsAddColumn')));
        for (const c of addable) sel.append(h('option', { value: c.key }, c.title));
        sel.addEventListener('change', () => sel.value && engine.setGrouping({ columns: [...grouped, sel.value] }));
        nodes.push(sel);
      }
      root.replaceChildren(...nodes);
    });
  draw(cx.engine.getState() as GridState<Data>);
  return { render: draw };
}

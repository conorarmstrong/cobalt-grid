import { itemProblem, type ItemField, type OccurrenceScope } from '@cobalt-grid/core/internal/lazy';
import type { GridRow } from '@cobalt-grid/core';
import type { LocaleKey, Translate } from '../locale.js';
import { btn, h } from './h.js';

// What the Kanban and calendar boards share: their style sheet, the box that adds or changes an item, the box that asks which occurrences
// of a repeating event a change reaches, and the state of one board. The checks and what the text means are the React views', from core.

/** The style of the box that adds or changes an item, which the Gantt shares with the boards */
export const DIALOG_CSS = `
.cg-dlg-back{position:absolute;inset:0;z-index:20;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(2,6,23,.5);pointer-events:auto}
.cg-dlg{width:min(360px,100%);max-height:100%;overflow-y:auto;display:flex;flex-direction:column;gap:12px;padding:16px;border-radius:10px;color:var(--cg-text);background:var(--cg-surface-elevated);border:1px solid var(--cg-border-strong);box-shadow:var(--cg-shadow);font-size:12.5px}
.cg-dlg-form{display:flex;flex-direction:column;gap:12px}
.cg-dlg-h{font-size:15px;font-weight:700}
.cg-dlg label{display:flex;flex-direction:column;gap:4px;font-size:12px}
.cg-dlg input,.cg-dlg select{height:32px;padding:0 8px;font:inherit;font-size:13px;color:inherit;background:var(--cg-bg);border:1px solid var(--cg-border-strong);border-radius:6px;min-width:0;box-sizing:border-box;width:100%}
.cg-dlg-err{font-size:12px;color:var(--cg-danger)}
.cg-dlg-btns{display:flex;gap:8px;margin-top:4px}
.cg-dlg-place{display:flex;align-items:center;gap:8px;font-size:12px}
.cg-dlg-place [aria-disabled=true]{opacity:.5}
.cg-dlg-del{margin-inline-start:auto;color:var(--cg-danger)}
`;

export const BOARD_CSS = `
.wrap.cg-board-mode>.gridbox,.wrap.cg-board-mode>.cg-side-row,.wrap.cg-board-mode>.pager{display:none!important}
.cg-board{flex:1;min-height:0;overflow:auto;background:var(--cg-bg);color:var(--cg-text);font-size:12.5px}
.cg-board :focus-visible{outline:2px solid var(--cg-accent);outline-offset:1px}
.cg-board-live{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
.cg-kb{display:grid;gap:14px;padding:14px;overflow-x:auto;align-items:start}
.cg-kb-lane{display:flex;flex-direction:column;gap:10px;min-height:320px;padding:12px;background:var(--cg-surface);border:1px solid var(--cg-border);border-top:3px solid var(--cg-kb-accent);border-radius:12px}
.cg-kb-lane.cg-over{background:var(--cg-accent-soft);border-color:var(--cg-kb-accent)}
.cg-kb-cards{display:flex;flex-direction:column;gap:10px;flex:1;min-height:60px}
.cg-kb-head{display:flex;justify-content:space-between;align-items:center;gap:8px}
.cg-kb-name{display:flex;align-items:center;gap:8px;font-size:13px;font-weight:700;min-width:0}
.cg-kb-dot{flex:none;width:8px;height:8px;border-radius:50%;background:var(--cg-kb-accent)}
.cg-kb-count{border-radius:999px;padding:1px 8px;font-weight:700;background:color-mix(in srgb,var(--cg-kb-accent) 15%,transparent);color:var(--cg-kb-accent)}
.cg-kb-add{margin-inline-start:auto}
.cg-kb-lane[data-over-limit],.cg-kb-lanehead[data-over-limit]{border-color:var(--cg-danger);border-top-color:var(--cg-danger)}
.cg-kb-count[data-over-limit]{background:color-mix(in srgb,var(--cg-danger) 15%,transparent);color:var(--cg-danger);outline:1px solid var(--cg-danger)}
.cg-kb-fold{padding:0 6px}
.cg-kb-refused{padding:6px 14px;font-size:12px;color:var(--cg-warning)}
.cg-kb-swim{display:flex;flex-direction:column;gap:14px}
.cg-kb-row{display:grid;gap:14px;align-items:start}
.cg-kb-lanehead{padding:12px;background:var(--cg-surface);border:1px solid var(--cg-border);border-top:3px solid var(--cg-kb-accent);border-radius:12px}
.cg-kb-swimlane{display:flex;flex-direction:column;gap:10px}
.cg-kb-swim-head{display:flex;align-items:center;gap:8px;font-size:13px;font-weight:700}
.cg-kb-swimlane .cg-kb-lane{min-height:80px}
.cg-kb-lane[data-folded]{min-height:0}
.cg-kb-lane[data-folded] .cg-kb-head,.cg-kb-lanehead[data-folded] .cg-kb-head{flex-direction:column}
.cg-kb-lane[data-folded] .cg-kb-name span:last-child,.cg-kb-lanehead[data-folded] .cg-kb-name span:last-child{writing-mode:vertical-rl}
.cg-kb-card{flex:none;padding:11px 12px;border:1px solid var(--cg-border);border-inline-start:3px solid var(--cg-kb-accent);border-radius:9px;background:var(--cg-surface-elevated);cursor:grab;box-shadow:0 4px 14px rgba(0,0,0,.24)}
.cg-kb-card[data-open]{cursor:pointer}
.cg-kb-card.cg-drag{opacity:.5}
.cg-kb-title{font-weight:600;font-size:13px;line-height:1.35}
.cg-kb-bar{display:flex;align-items:center;gap:8px;margin-top:8px;font-size:11px;color:var(--cg-text-muted)}
.cg-kb-track{flex:1;height:6px;border-radius:999px;background:rgba(148,163,184,.18);overflow:hidden}
.cg-kb-fill{height:100%;border-radius:999px;background:var(--cg-kb-accent)}
.cg-kb-foot{display:flex;justify-content:space-between;align-items:center;margin-top:9px;font-size:11px;color:var(--cg-text-muted)}
.cg-kb-badge{font-size:10.5px;padding:1px 7px;border-radius:999px;border:1px solid var(--cg-border)}
.cg-kb-owner{display:inline-flex;align-items:center;gap:5px}
.cg-kb-avatar{width:22px;height:22px;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;font-size:10px;font-weight:700;background:color-mix(in srgb,var(--cg-kb-accent) 20%,transparent);color:var(--cg-kb-accent)}
.cg-cal{padding:12px}
.cg-cal-head{display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:6px;margin-bottom:10px}
.cg-cal-title{font-size:15px;font-weight:700}
.cg-cal-tools{display:flex;gap:6px;flex-wrap:wrap}
.cg-cal-modes{display:inline-flex;gap:2px}
.cg-cal-modes .btn[aria-pressed=true]{background:var(--cg-accent-soft);border-color:var(--cg-accent);font-weight:700}
.cg-cal-days,.cg-cal-grid{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:6px}
.cg-cal-days{margin-bottom:6px;font-size:11.5px;font-weight:600;color:var(--cg-text-muted);text-align:center}
.cg-cal-day{min-height:82px;padding:7px;border-radius:8px;background:var(--cg-surface);border:1px solid var(--cg-border)}
.cg-cal-day[data-add]{cursor:pointer}
.cg-cal-day.cg-over{background:var(--cg-accent-soft)}
.cg-cal-num{display:flex;justify-content:space-between;font-size:11.5px;font-weight:700;margin-bottom:5px}
.cg-cal-plus{background:none;border:0;color:var(--cg-text-muted);cursor:pointer;padding:0 4px;line-height:1;font:inherit}
.cg-cal-lines{display:flex;flex-direction:column;gap:4px}
.cg-cal-gap{height:20px}
.cg-cal-ev{height:20px;box-sizing:border-box;padding:3px 6px;font-size:10.5px;line-height:14px;font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;background:color-mix(in srgb,var(--cg-ev) 17%,transparent)}
.cg-cal-ev[data-open],.cg-cal-ev[draggable=true]{cursor:pointer}
.cg-cal-ev.cg-begin{border-inline-start:3px solid var(--cg-ev);border-start-start-radius:5px;border-end-start-radius:5px}
.cg-cal-ev.cg-last{border-start-end-radius:5px;border-end-end-radius:5px}
.cg-cal-ev.cg-drag{opacity:.5}
.cg-cal-undated{margin-top:12px;font-size:11.5px}
.cg-cal-undated-h{font-weight:600;color:var(--cg-text-muted);margin-bottom:4px}
.cg-cal-undated ul{margin:0;padding-inline-start:18px}
.cg-tg{border:1px solid var(--cg-border);border-radius:8px;overflow:hidden}
.cg-tg-scroll{max-height:560px;overflow:auto;position:relative}
.cg-tg-row{display:grid}
.cg-tg-heads{position:sticky;top:0;z-index:5;background:var(--cg-header-bg);border-bottom:1px solid var(--cg-border-strong)}
.cg-tg-head{display:flex;align-items:center;justify-content:center;font-size:11.5px;font-weight:600;border-inline-start:1px solid var(--cg-border);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;height:34px}
.cg-tg-allday{border-bottom:1px solid var(--cg-border-strong)}
.cg-tg-allday-label{font-size:10px;color:var(--cg-text-muted);padding:4px}
.cg-tg-allday-col{min-height:22px;padding:2px;display:flex;flex-direction:column;gap:2px;border-inline-start:1px solid var(--cg-border)}
.cg-tg-allday-ev{font-size:10.5px;padding:1px 6px;border-radius:4px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;background:color-mix(in srgb,var(--cg-ev) 17%,transparent);border-inline-start:3px solid var(--cg-ev)}
.cg-tg-gutter{position:relative}
.cg-tg-hour{position:absolute;inset-inline-end:6px;font-size:10px;color:var(--cg-text-muted)}
.cg-tg-col{position:relative;border-inline-start:1px solid var(--cg-border);background-image:repeating-linear-gradient(to bottom,transparent 0,transparent 21px,var(--cg-border) 21px,var(--cg-border) 22px)}
.cg-tg-col[data-add]{cursor:cell}
.cg-tg-ev{position:absolute;box-sizing:border-box;padding:2px 5px;border-radius:5px;overflow:hidden;font-size:10.5px;line-height:13px;background:color-mix(in srgb,var(--cg-ev) 23%,transparent);border-inline-start:3px solid var(--cg-ev);z-index:2}
.cg-tg-ev[data-edit]{cursor:grab;touch-action:none}
.cg-tg-ev[data-open]:not([data-edit]){cursor:pointer}
.cg-tg-ev.cg-drag{z-index:4;background:color-mix(in srgb,var(--cg-ev) 33%,transparent)}
.cg-tg-ev-title{font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.cg-tg-ev-time{opacity:.8}
.cg-tg-resize{position:absolute;inset-inline:0;bottom:0;height:6px;cursor:ns-resize;touch-action:none}
.cg-tg-ghost{position:absolute;inset-inline:1px;border-radius:5px;padding:2px 5px;font-size:10.5px;pointer-events:none;z-index:4;background:color-mix(in srgb,var(--cg-ev) 33%,transparent);border-inline-start:3px solid var(--cg-ev)}
${DIALOG_CSS}
`;

/** The small pieces of the board a part is given: its words, what it may write, and where it raises events */
export interface BoardEnv {
  t: Translate;
  /** The data rows the grid shows, which are the grid's own: its filters, its search and its sort apply */
  rows(): GridRow<Record<string, unknown>>[];
  /** Whether the user may do this. Off for each when the grid is read-only, and for what the options turn off. */
  can(what: 'move' | 'edit' | 'create' | 'delete'): boolean;
  emit(name: string, detail: Record<string, unknown>): void;
  /** Says something to a screen reader */
  announce(text: string): void;
  /** The box the board draws in */
  host: HTMLElement;
  /** Opens the box that adds or changes an item. Returns what closes it. */
  openItem(options: ItemDialogOptions): () => void;
  /** Opens the box that asks which occurrences a change reaches. Returns what closes it. */
  askScope(options: ScopeDialogOptions): () => void;
}

export interface BoardHandle {
  /** The options or the rows changed */
  update(): void;
  dispose(): void;
}

export interface ItemDialogOptions {
  heading: string;
  fields: ItemField[];
  range?: [string, string];
  /** Without it the fields are shown and cannot be changed. Return a message to keep the box open and show it. */
  onSave?: (text: Record<string, string>) => void | string;
  onDelete?: () => void;
  onClose: () => void;
  /** Buttons that put the item one place earlier or later in its list, shown under the fields */
  place?: ItemPlace;
}

/** The buttons of the item box that set a card's place in its lane */
export interface ItemPlace {
  label: string;
  /** Whether the item can go one place earlier (-1) or later (1) now */
  can(delta: -1 | 1): boolean;
  move(delta: -1 | 1): void;
  /** Hands over what the box calls when the list changes, so the buttons show what can still move */
  watch(sync: () => void): void;
}

export interface ScopeDialogOptions {
  kind: 'edit' | 'delete';
  canOne: boolean;
  canFollow: boolean;
  onPick: (scope: OccurrenceScope) => void;
  onClose: () => void;
}

/** The box that adds, changes or deletes an item, as a modal over the grid that keeps focus inside and gives it back */
export function itemDialog(layer: HTMLElement, t: Translate, o: ItemDialogOptions): () => void {
  const before = invoker(layer);
  const text: Record<string, string> = Object.fromEntries(o.fields.map((f) => [f.key, f.value]));
  const headId = `cg-dlg-${Math.random().toString(36).slice(2)}`;
  const error = h('div', { class: 'cg-dlg-err', role: 'alert' });
  error.hidden = true;
  // A form cannot take the role of a dialog, so the dialog holds the form
  const form = h('form', { class: 'cg-dlg-form', novalidate: true });
  const box = h('div', { class: 'cg-dlg', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': headId }, form);
  form.append(h('div', { class: 'cg-dlg-h', id: headId }, o.heading));
  for (const f of o.fields) {
    const common = { name: f.key, 'aria-required': f.required ? 'true' : undefined } as Record<string, string | undefined>;
    let input: HTMLInputElement | HTMLSelectElement;
    if (f.type === 'select') {
      input = h('select', common);
      for (const opt of f.options ?? []) input.append(h('option', { value: opt.value }, opt.label));
    } else {
      input = h('input', { ...common, type: f.type });
      if (f.type === 'number') {
        if (f.min !== null) input.min = String(f.min ?? 0);
        if (f.max !== null) input.max = String(f.max ?? 100);
        if (f.min === null || f.max === null) input.step = 'any';
      }
      if (f.options) {
        const list = h('datalist', { id: `${headId}-${f.key}` });
        for (const opt of f.options) list.append(h('option', { value: opt.value }));
        input.setAttribute('list', list.id);
        form.append(list);
      }
    }
    input.value = f.value;
    input.disabled = !o.onSave || Boolean(f.readOnly);
    input.addEventListener('input', () => {
      text[f.key] = input.value;
      error.hidden = true;
    });
    form.append(h('label', {}, f.label, input));
  }
  if (o.place) {
    const p = o.place;
    const group = h('div', { class: 'cg-dlg-place', role: 'group', 'aria-label': p.label }, h('span', { 'aria-hidden': 'true' }, p.label));
    const steps: Array<[-1 | 1, HTMLButtonElement]> = [
      [-1, btn(t('panelMoveUp'), () => p.can(-1) && p.move(-1), { 'data-place': 'up' })],
      [1, btn(t('panelMoveDown'), () => p.can(1) && p.move(1), { 'data-place': 'down' })],
    ];
    const sync = () => {
      for (const [delta, b] of steps) {
        if (p.can(delta)) b.removeAttribute('aria-disabled');
        else b.setAttribute('aria-disabled', 'true');
      }
    };
    group.append(...steps.map(([, b]) => b));
    form.append(group);
    p.watch(sync);
    sync();
  }
  form.append(error);
  const buttons = h('div', { class: 'cg-dlg-btns' });
  if (o.onSave) buttons.append(h('button', { type: 'submit', class: 'btn' }, t('itemSave')));
  buttons.append(btn(t('itemCancel'), () => o.onClose()));
  if (o.onDelete) {
    let sure = false;
    const del = btn(t('itemDelete'), () => {
      if (sure) o.onDelete!();
      else {
        sure = true;
        del.textContent = t('itemDeleteConfirm');
      }
    }, { class: 'btn cg-dlg-del' });
    buttons.append(del);
  }
  form.append(buttons);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!o.onSave) return;
    const problem = itemProblem(o.fields, text, o.range);
    if (problem) {
      error.textContent = problem.key === 'itemRequired' ? t('itemRequired', { field: problem.field }) : t('itemEndBeforeStart');
      error.hidden = false;
      return;
    }
    const message = o.onSave(text);
    if (typeof message === 'string') {
      error.textContent = message;
      error.hidden = false;
    }
  });
  trap(box, () => o.onClose());
  const back = h('div', { class: 'cg-dlg-back' }, box);
  back.addEventListener('mousedown', (e) => {
    if (e.target === back) o.onClose();
  });
  layer.append(back);
  box.querySelector<HTMLElement>('input:enabled, select:enabled, button')?.focus();
  return () => {
    box.dataset.closed = '';
    back.remove();
    giveBack(layer, before);
  };
}

/** The small box that asks which occurrences of a repeating event a change reaches */
export function scopeDialog(layer: HTMLElement, t: Translate, o: ScopeDialogOptions): () => void {
  const before = invoker(layer);
  const label = t(o.kind === 'edit' ? 'calScopeEdit' : 'calScopeDelete');
  const box = h('div', { class: 'cg-dlg', role: 'dialog', 'aria-modal': 'true', 'aria-label': label, 'data-scope-dialog': true }, h('div', { class: 'cg-dlg-h' }, label));
  const choices: Array<[OccurrenceScope, LocaleKey]> = [];
  if (o.canOne) choices.push(['one', 'calScopeOne']);
  if (o.canFollow) choices.push(['following', 'calScopeFollowing']);
  choices.push(['all', 'calScopeAll']);
  for (const [scope, key] of choices) box.append(btn(t(key), () => o.onPick(scope), { 'data-scope': scope }));
  box.append(btn(t('itemCancel'), () => o.onClose()));
  trap(box, () => o.onClose());
  const back = h('div', { class: 'cg-dlg-back' }, box);
  back.addEventListener('mousedown', (e) => {
    if (e.target === back) o.onClose();
  });
  layer.append(back);
  box.querySelector<HTMLElement>('button')?.focus();
  return () => {
    box.dataset.closed = '';
    back.remove();
    giveBack(layer, before);
  };
}

/** The element that has focus in the root of the layer. Inside a shadow root `document.activeElement` is only the host. */
function invoker(layer: HTMLElement): HTMLElement | null {
  return (layer.getRootNode() as Document | ShadowRoot).activeElement as HTMLElement | null;
}

/** Gives focus back to the element that opened a box. A redraw may have replaced it, so one with the same data attributes stands in. */
function giveBack(layer: HTMLElement, before: HTMLElement | null): void {
  if (!before) return;
  if (before.isConnected) return before.focus();
  const sel = [...before.attributes].filter((a) => a.name.startsWith('data-')).map((a) => `[${a.name}="${CSS.escape(a.value)}"]`).join('');
  if (sel) (layer.getRootNode() as Document | ShadowRoot).querySelector<HTMLElement>(sel)?.focus();
}

/** Keeps Tab inside a box, and closes it on Escape. The grid does not see these keys. */
function trap(box: HTMLElement, close: () => void): void {
  // A click on text that cannot take focus must not let Tab leave the modal
  box.tabIndex = -1;
  box.addEventListener('focusout', (e) => {
    const to = e.relatedTarget as Node | null;
    if (box.isConnected && !('closed' in box.dataset) && !(to && box.contains(to))) box.focus();
  });
  box.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Escape') {
      // Escape ends an input method composition. It must not close the box and lose what was typed.
      if (e.isComposing) return;
      close();
      return;
    }
    if (e.key !== 'Tab') return;
    const stops = box.querySelectorAll<HTMLElement>('input:enabled, select:enabled, button');
    if (stops.length === 0) return;
    const root = box.getRootNode() as Document | ShadowRoot;
    const first = stops[0];
    const last = stops[stops.length - 1];
    if (e.shiftKey && root.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && root.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  });
}

/** The step an arrow key takes along a row, which is turned round in right-to-left text */
export function arrowStep(e: KeyboardEvent): number {
  return (e.key === 'ArrowRight' ? 1 : -1) * (isRtl(e.currentTarget) ? -1 : 1);
}

/** Whether the text of a node runs right to left: by its style, or by the `dir` of the grid where a style cannot say */
export function isRtl(node: EventTarget | null): boolean {
  if (!(node instanceof HTMLElement)) return false;
  return getComputedStyle(node).direction === 'rtl' || node.closest('[dir]')?.getAttribute('dir') === 'rtl';
}

/** The first item of a board with this row id, or the first of them that a key reaches */
export function findItem(host: ParentNode, id: string, reach = false): HTMLElement | undefined {
  return Array.from(host.querySelectorAll<HTMLElement>('[data-item-id]')).find((n) => n.dataset.itemId === id && (!reach || n.tabIndex === 0));
}

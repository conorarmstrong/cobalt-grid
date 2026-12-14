import { SELECTION_MARKS_CSS } from '@cobalt-grid/dom/feature-css';
import { selectionMarks } from '@cobalt-grid/dom/selection-marks';
import { createStore, type PasteMode, type PendingPreview, type RangeHighlight } from '@cobalt-grid/dom/selection-tools';
import { jsonToMatrix, rangeToJson } from '@cobalt-grid/core/internal';
import { parseClipboardMatrix, type GridRow, type GridState } from '@cobalt-grid/core';
import type { ElementPart, PartCx } from './host.js';
import type { ElementBulkAction, ElementBulkActionName } from './types.js';
import { tx } from './strings.js';

// The selection tools of the element: the range handle, range highlights, the outline of the last copy, paste modes, the preview that holds
// a paste or fill for the user to confirm, the bulk bar for selected rows, and the JSON form of the clipboard. The logic is in
// `@cobalt-grid/dom/selection-tools`, which the React grid uses too. This part keeps the data, draws the preview and the bar, and hooks the
// copy, paste and fill of the element.

const CSS = `${SELECTION_MARKS_CSS}
.cg-preview,.cg-bulk-bar{position:absolute;z-index:30;inset-inline-start:50%;translate:-50% 0;bottom:12px;color:var(--cg-text);background:var(--cg-surface-elevated);border:1px solid var(--cg-border-strong);border-radius:var(--cg-radius-sm);box-shadow:var(--cg-shadow);font-size:12.5px}
.cg-bulk-bar{display:flex;flex-wrap:wrap;align-items:center;gap:8px;max-width:calc(100% - 24px);padding:8px 12px}
.cg-bulk-count{font-weight:600}
.cg-bulk-bar .btn-danger{color:var(--cg-danger)}
.cg-preview{display:grid;gap:8px;width:min(480px,calc(100% - 24px));padding:10px 12px}
.cg-preview:focus-visible{outline:2px solid var(--cg-accent);outline-offset:2px}
.cg-preview-head{display:flex;flex-wrap:wrap;align-items:baseline;justify-content:space-between;gap:8px}
.cg-preview-hint,.cg-preview-more{font-size:12px;color:var(--cg-text-muted)}
.cg-preview-table{width:100%;border-collapse:collapse;font-size:12px}
.cg-preview-table th,.cg-preview-table td{max-width:160px;padding:2px 6px;overflow:hidden;text-align:start;text-overflow:ellipsis;white-space:nowrap;border-bottom:1px solid var(--cg-border)}
.cg-preview-actions{display:flex;gap:8px;justify-content:flex-end}
`;
const PROPERTY = '@property --cg-ants-offset{syntax:"<length>";inherits:false;initial-value:0px}';
const SHOWN_CHANGES = 8;
const MAX_FILL = 50_000;

type Data = Record<string, unknown>;

/** The features are kept for as long as the element lives, so a part that installs again must not add them twice */
const featured = new WeakSet<object>();

function show(v: unknown): string {
  const text = v === undefined || v === null ? '' : v instanceof Date ? v.toISOString() : typeof v === 'object' ? JSON.stringify(v) : String(v);
  return text.length > 40 ? `${text.slice(0, 39)}...` : text;
}

const part: ElementPart<Data> = {
  install(cx) {
    const t = (key: Parameters<typeof tx>[1], vars?: Record<string, string | number>) => tx(cx as unknown as PartCx, key, vars);
    const el = cx.el as HTMLElement & Record<string, unknown>;
    const wrap = cx.root.querySelector<HTMLElement>('.wrap')!;
    cx.css(CSS);
    // A registered property lets the outline slide, which a shadow root cannot register
    if (!document.getElementById('cg-ants-property')) {
      const style = document.createElement('style');
      style.id = 'cg-ants-property';
      style.textContent = PROPERTY;
      document.head.append(style);
    }
    if (!featured.has(cx.el)) {
      featured.add(cx.el);
      cx.features(selectionMarks<Data>());
    }

    const flag = (prop: string, attr: string): boolean => Boolean(cx.prop(prop)) || cx.el.hasAttribute(attr);
    const rangeHandleOn = () => flag('rangeHandle', 'range-handle');
    const outlineOn = () => flag('copyOutline', 'copy-outline');
    const previewOn = () => flag('previewChanges', 'preview-changes');
    const jsonOn = () => flag('clipboardJson', 'clipboard-json');
    const skipBlanks = () => flag('pasteSkipBlanks', 'paste-skip-blanks');
    const pasteMode = (): PasteMode | undefined => (cx.prop<PasteMode>('pasteMode') ?? (cx.el.getAttribute('paste-mode') as PasteMode | null) ?? undefined) || undefined;
    const bulk = (): true | readonly (ElementBulkActionName | ElementBulkAction)[] | undefined => {
      const v = cx.prop<boolean | readonly (ElementBulkActionName | ElementBulkAction)[]>('bulkActions');
      return Array.isArray(v) ? v : v === true || cx.el.hasAttribute('bulk-actions') ? true : undefined;
    };

    // A change of the store draws the view again, and the preview and the bar, which a repaint alone does not reach
    let sync = (): void => undefined;
    const store = createStore<Data>(
      () => {
        cx.redraw();
        sync();
      },
      (text) => cx.notify(text),
      () => (key) => t(key)
    );

    // ---- what the view draws
    cx.options((_o, state) => ({
      marks: store.marks(state as GridState<Data>, cx.prop<RangeHighlight[]>('rangeHighlights')) as never,
      ...(rangeHandleOn() ? { fillHandle: 'range' as const } : {}),
    }));

    // ---- copy
    cx.ctx.clip = {
      copy(range, text) {
        const s = cx.engine.getState();
        const out = jsonOn() ? rangeToJson(range, s.visibleRows as GridRow<Data>[], s.visibleColumns, (r, c) => cx.ctx.evaluateCell(r, c)) : text;
        if (outlineOn()) store.copy(range);
        return out;
      },
    };
    cx.key((e) => {
      if (e.key === 'Escape') store.clearCopy();
      return false;
    });

    // ---- paste and fill, through the editing code once it is there
    let hooked: ReturnType<PartCx['edit']> = null;
    const hook = () => {
      const edit = cx.edit();
      if (!edit || edit === hooked) return;
      hooked = edit;
      edit.hooks.paste = (text, rect) => {
        const s = cx.engine.getState();
        const mode = pasteMode();
        const preview = previewOn();
        const blanks = skipBlanks();
        const json = jsonOn() ? jsonToMatrix(text, s.visibleColumns, rect.c0) : null;
        if (!json && !(mode && mode !== 'overwrite') && !blanks && !preview) return false;
        let matrix = json ?? parseClipboardMatrix(text);
        if (matrix.length === 1 && matrix[0].length === 1 && (rect.r1 > rect.r0 || rect.c1 > rect.c0)) {
          // One copied value fills the whole target range
          const line = new Array(rect.c1 - rect.c0 + 1).fill(matrix[0][0]);
          matrix = new Array(Math.min(rect.r1 - rect.r0 + 1, MAX_FILL)).fill(line);
        }
        store.paste(
          { pasteMatrixAt: (r, c, m, o) => edit.pasteMatrix(r, c, m, o), state: () => cx.engine.getState(), pasteKey: cx.prop<string>('pasteKey'), preview, report: (result) => edit.report(result) },
          rect,
          matrix,
          { mode, skipBlanks: blanks }
        );
        return true;
      };
      edit.hooks.fill = (changes, apply) => {
        if (!previewOn()) return false;
        store.ask(changes, apply);
        return true;
      };
    };
    hook();

    // ---- the preview of a paste or fill
    let dialog: HTMLElement | null = null;
    let shown: PendingPreview | null = null;
    const finish = (apply: boolean) => {
      cx.ctx.focusGrid();
      store.done(apply);
    };
    const drawPreview = (pending: PendingPreview | null) => {
      if (pending === shown) return;
      shown = pending;
      dialog?.remove();
      dialog = null;
      if (!pending) return;
      const s = cx.engine.getState();
      const titles = new Map(s.visibleColumns.map((c) => [c.key, c.title]));
      const { changes } = pending;
      const box = document.createElement('div');
      box.className = 'cg-preview';
      box.setAttribute('role', 'dialog');
      box.setAttribute('aria-label', t('previewTitle', { count: changes.length }));
      box.tabIndex = -1;
      const head = document.createElement('div');
      head.className = 'cg-preview-head';
      const title = document.createElement('strong');
      title.textContent = t('previewTitle', { count: changes.length });
      const hint = document.createElement('span');
      hint.className = 'cg-preview-hint';
      hint.textContent = t('previewHint');
      head.append(title, hint);
      const table = document.createElement('table');
      table.className = 'cg-preview-table';
      const thead = table.createTHead().insertRow();
      for (const key of ['previewRow', 'previewColumn', 'previewFrom', 'previewTo'] as const) {
        const th = document.createElement('th');
        th.scope = 'col';
        th.textContent = t(key);
        thead.append(th);
      }
      const body = table.createTBody();
      for (const c of changes.slice(0, SHOWN_CHANGES)) {
        const tr = body.insertRow();
        for (const text of [c.rowIndex >= s.visibleRows.length ? '+' : String(c.rowIndex + 1), titles.get(c.colKey) ?? c.colKey, show(c.before), show(c.after)]) tr.insertCell().textContent = text;
      }
      box.append(head, table);
      if (changes.length > SHOWN_CHANGES) {
        const more = document.createElement('div');
        more.className = 'cg-preview-more';
        more.textContent = t('previewMore', { count: changes.length - SHOWN_CHANGES });
        box.append(more);
      }
      const actions = document.createElement('div');
      actions.className = 'cg-preview-actions';
      for (const [label, apply] of [[t('previewApply'), true], [t('previewCancel'), false]] as const) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'btn';
        b.textContent = label;
        b.addEventListener('click', () => finish(apply));
        actions.append(b);
      }
      box.append(actions);
      box.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          finish(false);
        } else if (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement)) {
          e.preventDefault();
          e.stopPropagation();
          finish(true);
        } else if (e.key === 'Tab') {
          // Focus stays in the panel until the user has chosen
          const stops: HTMLElement[] = [box, ...Array.from(box.querySelectorAll('button'))];
          const at = stops.indexOf(e.target as HTMLElement);
          e.preventDefault();
          stops[(at + (e.shiftKey ? -1 : 1) + stops.length) % stops.length].focus();
        }
      });
      wrap.append(box);
      dialog = box;
      box.focus({ preventScroll: true });
    };

    // ---- the bulk bar
    let bar: HTMLElement | null = null;
    let barKey = '';
    const drawBar = (state: GridState<Data>) => {
      const actions = bulk();
      const ids = actions ? Array.from(state.selectedRowIds) : [];
      const key = ids.length === 0 ? '' : `${ids.length}|${state.readOnly}|${actions === true ? 'true' : (actions as readonly unknown[]).map((a) => (typeof a === 'string' ? a : (a as ElementBulkAction).key)).join(',')}`;
      if (key === barKey) return;
      barKey = key;
      bar?.remove();
      bar = null;
      if (!actions || ids.length === 0) return;
      const list = actions === true ? (['export', 'delete'] as const) : actions;
      const rows = (): GridRow<Data>[] => ids.map((id) => cx.engine.getRowById(id)).filter((r): r is GridRow<Data> => r !== undefined);
      const box = document.createElement('div');
      box.className = 'cg-bulk-bar';
      box.setAttribute('role', 'toolbar');
      box.setAttribute('aria-label', t('bulkLabel'));
      const count = document.createElement('span');
      count.className = 'cg-bulk-count';
      count.setAttribute('role', 'status');
      count.textContent = t('bulkSelected', { count: ids.length });
      box.append(count);
      const button = (label: string, run: () => void, danger = false) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = danger ? 'btn btn-danger' : 'btn';
        b.textContent = label;
        b.addEventListener('click', run);
        box.append(b);
      };
      for (const a of list) {
        if (a === 'export') button(t('bulkExport'), () => void (el as unknown as { exportAs(f: string, o: object): Promise<void> }).exportAs('csv', { rows: 'selected' }));
        else if (a === 'delete') {
          if (!state.readOnly) button(t('bulkDelete'), () => cx.edit()?.deleteRows(ids), true);
        } else button(a.label, () => a.onSelect({ rows: rows(), rowIds: ids, api: el as never }), a.danger);
      }
      button(t('bulkClear'), () => cx.engine.setSelectedRowIds([]));
      box.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' || e.key === 'F6') {
          e.preventDefault();
          e.stopPropagation();
          cx.ctx.focusGrid();
          return;
        }
        const way = e.key === 'ArrowRight' ? (cx.ctx.isRtl() ? -1 : 1) : e.key === 'ArrowLeft' ? (cx.ctx.isRtl() ? 1 : -1) : 0;
        const stops = Array.from(box.querySelectorAll('button'));
        const at = stops.indexOf(e.target as HTMLButtonElement);
        if (at < 0 || (way === 0 && e.key !== 'Home' && e.key !== 'End')) return;
        e.preventDefault();
        e.stopPropagation();
        stops[e.key === 'Home' ? 0 : e.key === 'End' ? stops.length - 1 : (at + way + stops.length) % stops.length].focus();
      });
      wrap.append(box);
      bar = box;
    };

    // ---- the outline goes when the rows change, which a paste, an edit, a sort and a filter all do
    let rowsSeen: unknown;
    let versionSeen: unknown;
    const settle = (state: GridState<Data>) => {
      if (rowsSeen !== undefined && (rowsSeen !== state.visibleRows || versionSeen !== state.dataVersion)) store.clearCopy();
      rowsSeen = state.visibleRows;
      versionSeen = state.dataVersion;
    };

    sync = () => {
      hook();
      drawPreview(store.preview);
      drawBar(cx.engine.getState());
    };

    const methods = {
      addRangeHighlight: (h: RangeHighlight) => store.highlight('add', h),
      removeRangeHighlight: (id: string) => store.highlight('remove', id),
      clearRangeHighlights: () => store.highlight('clear'),
    };

    return {
      update() {
        cx.redraw();
        sync();
      },
      render(state) {
        settle(state);
        sync();
      },
      methods: methods as never,
      dispose() {
        dialog?.remove();
        bar?.remove();
        delete cx.ctx.clip;
        if (hooked) {
          delete hooked.hooks.paste;
          delete hooked.hooks.fill;
        }
      },
    };
  },
};

export default part;

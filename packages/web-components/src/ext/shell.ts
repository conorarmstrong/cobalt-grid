import type { ColumnDef, GridRow } from '@cobalt-grid/core';
import type { MenuEntry } from '../extras-types.js';
import type { ElementPart } from './host.js';
import { tx } from './strings.js';
import { menuList, openPop, type Pop } from './ui.js';

// The title bar above the toolbar, the pop-ups on cells, rows and headers, `showPopup` and `hidePopup`, and the menu on the empty space of
// the grid. All of it is DOM that this part makes, so the grid itself has none of it until an app asks.

type Data = Record<string, unknown>;
type Api = HTMLElement & { gridEngine: import('@cobalt-grid/core').GridEngine<Data>; autosizeColumns(): void; exportAs(f: string): Promise<void> };
type Content = string | Node | null | undefined;

/** What `titleBar` is given. */
interface TitleBar {
  title?: string;
  subtitle?: string;
  /** Your own content between the title and the buttons: a node, text, or a function of the element */
  content?: Content | ((api: Api) => Content);
  actions?: Array<{ key: string; label: string; iconOnly?: boolean; onClick(api: Api): void; disabled?: boolean | ((api: Api) => boolean) }>;
}

interface Popups {
  trigger?: 'hover' | 'click';
  delay?: number;
  cell?(p: { row: GridRow<Data>; column: ColumnDef<Data>; rowIndex: number; colIndex: number; value: unknown; api: Api }): Content;
  row?(p: { row: GridRow<Data>; rowIndex: number; api: Api }): Content;
  header?(p: { column: ColumnDef<Data>; colIndex: number; api: Api }): Content;
}

type EmptyMenu = boolean | ((p: { api: Api; x: number; y: number }, defaults: MenuEntry[]) => MenuEntry[]);

const SHELL_CSS = `
.cg-titlebar{display:flex;align-items:center;gap:12px;min-height:40px;padding:6px 12px;background:var(--cg-surface);border-bottom:1px solid var(--cg-border);flex:none}
.cg-titlebar-text{display:flex;flex-direction:column;flex:1;min-width:0}
.cg-titlebar-title{overflow:hidden;font-size:14px;font-weight:600;color:var(--cg-text);text-overflow:ellipsis;white-space:nowrap}
.cg-titlebar-subtitle{overflow:hidden;font-size:12px;color:var(--cg-text-muted);text-overflow:ellipsis;white-space:nowrap}
.cg-titlebar-actions{display:flex;gap:6px;flex:none}
.cg-pop.cg-popup{min-width:0;max-width:min(420px,calc(100vw - 16px));padding:8px 10px;font-size:12px}
`;

const HOVER_GRACE = 150;
const asNode = (c: Content): Node | null => (c === null || c === undefined || c === '' ? null : typeof c === 'string' ? document.createTextNode(c) : c);

const part: ElementPart = {
  install(cx) {
    cx.css(SHELL_CSS);
    const api = cx.el as Api;
    const t = (k: Parameters<typeof tx>[1]) => tx(cx, k);
    const prop = <V>(n: string) => cx.prop<V>(n);
    const viewport = cx.root.querySelector<HTMLElement>('.cg-viewport')!;

    // ---- title bar
    let bar: HTMLElement | null = null;
    let barFor: unknown;
    const buttons = new Map<string, HTMLButtonElement>();
    const drawBar = () => {
      const spec = prop<TitleBar>('titleBar');
      if (!spec) {
        bar?.remove();
        bar = null;
        barFor = undefined;
        return;
      }
      bar ??= cx.slot('title');
      bar.className = 'cg-titlebar';
      // Only the buttons' disabled state can change with the grid, so the rest is drawn once for a spec
      if (barFor !== spec) {
        barFor = spec;
        const text = document.createElement('div');
        text.className = 'cg-titlebar-text';
        for (const [k, cls] of [['title', 'cg-titlebar-title'], ['subtitle', 'cg-titlebar-subtitle']] as const) {
          if (spec[k] === undefined) continue;
          const line = document.createElement('div');
          line.className = cls;
          line.textContent = spec[k] as string;
          text.append(line);
        }
        bar.replaceChildren(text);
        buttons.clear();
        const extra = asNode(typeof spec.content === 'function' ? spec.content(api) : spec.content);
        if (extra) {
          const box = document.createElement('div');
          box.className = 'cg-titlebar-content';
          box.append(extra);
          bar.append(box);
        }
        if (spec.actions?.length) {
          const actions = document.createElement('div');
          actions.className = 'cg-titlebar-actions';
          for (const a of spec.actions) {
            const b = document.createElement('button');
            b.type = 'button';
            b.className = 'btn';
            buttons.set(a.key, b);
            b.textContent = a.label;
            if (a.iconOnly) {
              b.title = a.label;
              b.setAttribute('aria-label', a.label);
            }
            b.addEventListener('click', () => a.onClick(api));
            actions.append(b);
          }
          bar.append(actions);
        }
      }
      for (const a of spec.actions ?? []) {
        const b = buttons.get(a.key);
        if (b) b.disabled = typeof a.disabled === 'function' ? a.disabled(api) : Boolean(a.disabled);
      }
    };

    // ---- pop-ups
    let layer: HTMLElement | null = null;
    let shown: { pop: Pop; hover: boolean } | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let goneTimer: ReturnType<typeof setTimeout> | undefined;
    const hide = () => {
      clearTimeout(timer);
      shown?.pop.close();
      shown = null;
    };
    const show = (at: { x: number; y: number } | Element, content: Content, label: string, hover: boolean) => {
      const node = asNode(content);
      hide();
      if (!node) return;
      layer ??= cx.slot('popups');
      const box = document.createElement('div');
      box.append(node);
      const pop = openPop(cx, layer, { at, label, content: box, role: hover ? 'tooltip' : 'dialog', focus: !hover, outside: !hover, onClose: () => void (shown?.pop === pop && (shown = null)) });
      pop.el.classList.add('cg-popup');
      // A hover pop-up has the pointer events its links and buttons need
      if (hover) {
        pop.el.classList.remove('cg-pop-tip');
        pop.el.addEventListener('pointerenter', () => clearTimeout(goneTimer));
        pop.el.addEventListener('pointerleave', () => hide());
      }
      shown = { pop, hover };
    };
    const contentAt = (target: EventTarget | null): { content: Content; label: string; el: Element } | null => {
      const o = prop<Popups>('popups');
      if (!o || !(target instanceof Element)) return null;
      const s = cx.engine.getState();
      const head = target.closest<HTMLElement>('[data-col-key]');
      if (head && o.header) {
        const ci = s.visibleColumns.findIndex((c) => c.key === head.dataset.colKey);
        const column = s.visibleColumns[ci];
        return column ? { content: o.header({ column, colIndex: ci, api }), label: column.title, el: head } : null;
      }
      const cell = target.closest<HTMLElement>('[data-ci]');
      const rowEl = target.closest<HTMLElement>('.cg-row[data-ri]');
      if (!rowEl) return null;
      const ri = Number(rowEl.dataset.ri);
      const row = s.visibleRows[ri];
      if (!row) return null;
      const ci = cell ? Number(cell.dataset.ci) : -1;
      const column = s.visibleColumns[ci];
      const value = column ? cx.ctx.evaluateCell(ri, ci) : undefined;
      const content = (column && o.cell?.({ row, column, rowIndex: ri, colIndex: ci, value, api })) || o.row?.({ row, rowIndex: ri, api });
      return { content, label: column?.title ?? t('popupLabel'), el: cell ?? rowEl };
    };
    const onOver = (e: PointerEvent) => {
      const o = prop<Popups>('popups');
      if (!o || (o.trigger ?? 'hover') !== 'hover' || e.pointerType === 'touch') return;
      clearTimeout(timer);
      clearTimeout(goneTimer);
      const target = e.target;
      timer = setTimeout(() => {
        const hit = contentAt(target);
        if (hit && asNode(hit.content)) show(hit.el, hit.content, hit.label, true);
        else if (shown?.hover) hide();
      }, o.delay ?? 400);
    };
    const onLeave = () => {
      clearTimeout(timer);
      clearTimeout(goneTimer);
      goneTimer = setTimeout(() => shown?.hover && hide(), HOVER_GRACE);
    };
    const onClick = (e: MouseEvent) => {
      if (prop<Popups>('popups')?.trigger !== 'click') return;
      const hit = contentAt(e.target);
      if (hit && asNode(hit.content)) show(hit.el, hit.content, hit.label, false);
    };
    const onScroll = () => shown?.hover && hide();
    viewport.addEventListener('pointerover', onOver);
    viewport.addEventListener('pointerleave', onLeave);
    viewport.addEventListener('click', onClick);
    viewport.addEventListener('scroll', onScroll, { passive: true });

    // ---- the menu on empty space
    let menu: Pop | null = null;
    const isEmpty = (target: EventTarget | null): boolean => {
      if (!(target instanceof Element)) return false;
      if (target === viewport) return true;
      if (target.closest('[data-ri], .cg-header, .cg-pinned-rows, .cg-footer')) return false;
      return target.closest('.cg-body') !== null;
    };
    const onContext = (e: MouseEvent) => {
      const option = prop<EmptyMenu>('emptyAreaMenu');
      if (!option || !isEmpty(e.target)) return;
      e.preventDefault();
      const s = cx.engine.getState();
      const defaults: MenuEntry[] = [
        ...(s.filters.length > 0 || s.quickSearch ? [{ label: t('clearFilters'), onSelect: () => cx.engine.clearFilters() }] : []),
        ...(s.sortModel.length > 0 ? [{ label: t('clearSort'), onSelect: () => cx.engine.setSortModel([]) }] : []),
        { label: t('autosizeAll'), onSelect: () => api.autosizeColumns() },
        { kind: 'separator' as const },
        { label: `${cx.ctx.t('export')} ${t('exportXlsx')}`, onSelect: () => void api.exportAs('xlsx') },
        { label: `${cx.ctx.t('export')} ${t('exportCsv')}`, onSelect: () => void api.exportAs('csv') },
      ];
      const items = typeof option === 'function' ? option({ api, x: e.clientX, y: e.clientY }, defaults) : defaults;
      if (items.length === 0) return;
      hide();
      menu?.close();
      layer ??= cx.slot('popups');
      const list = items.map((i) => ({ label: i.kind === 'separator' ? '' : i.label, separator: i.kind === 'separator', disabled: i.kind !== 'separator' && i.disabled, onSelect: () => (i.kind !== 'separator' ? i.onSelect?.() : undefined) }));
      // A separator is a line before the entry that follows it
      const entries: Array<{ label: string; separator?: boolean; disabled?: boolean; onSelect(): void }> = [];
      let line = false;
      for (const i of list) {
        if (i.separator) line = true;
        else entries.push({ ...i, separator: line && entries.length > 0 }), (line = false);
      }
      const done = () => menu?.close();
      menu = openPop(cx, layer, { at: { x: e.clientX, y: e.clientY }, label: t('popupLabel'), role: 'menu', content: menuList(entries, done), onClose: () => (menu = null) });
    };
    viewport.addEventListener('contextmenu', onContext);

    cx.key((e) => {
      if (e.key === 'Escape' && shown) return hide(), true;
      return false;
    });

    drawBar();
    return {
      update: drawBar,
      render: drawBar,
      methods: {
        showPopup(target: Element | { x: number; y: number }, content: Content, options?: { label?: string }) {
          show(target, content, options?.label ?? t('popupLabel'), false);
        },
        hidePopup: hide,
      } as never,
      dispose() {
        hide();
        menu?.close();
        clearTimeout(goneTimer);
        viewport.removeEventListener('pointerover', onOver);
        viewport.removeEventListener('pointerleave', onLeave);
        viewport.removeEventListener('click', onClick);
        viewport.removeEventListener('scroll', onScroll);
        viewport.removeEventListener('contextmenu', onContext);
      },
    };
  },
};
export default part;

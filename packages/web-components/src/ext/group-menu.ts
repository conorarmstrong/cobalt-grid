import { columnsInGroup, groupBands, type ColumnDef } from '@cobalt-grid/core';
import type { MenuEntry } from '../extras-types.js';
import type { ElementPart } from './host.js';
import type { ElementGroupHeaderParams, ElementGroupHeaders } from './types.js';
import { tx } from './strings.js';
import { menuList, openPop, type Pop } from './ui.js';

// The menu of a right click on a group header: Collapse or Expand group, Autosize group columns and Hide group columns. `groupHeaders.menu`
// is `true` for these entries, or a function that gets them and returns the whole list. `groupHeaders.onContextMenu` runs first.

type Data = Record<string, unknown>;

const part: ElementPart<Data> = {
  install(cx) {
    const t = (key: Parameters<typeof tx>[1]) => tx(cx, key);
    const api = cx.el as HTMLElement & { autosizeColumns(keys?: string[]): void };
    let layer: HTMLElement | null = null;
    let menu: Pop | null = null;

    const onContext = (e: Event) => {
      const options = cx.prop<ElementGroupHeaders>('groupHeaders');
      const ev = e as MouseEvent;
      const cell = ev.target instanceof Element ? ev.target.closest<HTMLElement>('[data-band]') : null;
      if (!options || !cell || !cx.root.contains(cell) || cell.classList.contains('cg-header-band-empty')) return;
      const [level, start] = (cell.dataset.band ?? '').split(':').map(Number);
      const s = cx.engine.getState();
      const pin = (i: number) => (s.pinnedColumns[s.visibleColumns[i]?.key] === 'left' ? 0 : s.pinnedColumns[s.visibleColumns[i]?.key] === 'right' ? 2 : 1);
      const band = groupBands(s.visibleColumns as ColumnDef<Data>[], level, pin).find((b) => start >= b.start && start < b.start + b.span);
      if (!band || !band.name) return;
      const keys = columnsInGroup(s.columns, band.key, level);
      const collapsible = keys.length > 1;
      const collapsed = cell.getAttribute('aria-expanded') === 'false';
      // A click on the band opens or closes the group
      const toggle = () => collapsible && cell.click();
      const params: ElementGroupHeaderParams = { name: band.name, key: band.key, level, collapsible, collapsed, toggle };
      e.preventDefault();
      options.onContextMenu?.(params, ev);
      if (!options.menu) return;
      const defaults: MenuEntry[] = [
        ...(collapsible ? [{ label: t(collapsed ? 'expandGroup' : 'collapseGroup'), onSelect: toggle }] : []),
        { label: t('autosizeGroupColumns'), onSelect: () => api.autosizeColumns(keys) },
        { label: t('hideGroupColumns'), onSelect: () => cx.engine.setColumnsHidden(keys, true) },
      ];
      const items = typeof options.menu === 'function' ? options.menu(params, defaults) : defaults;
      if (items.length === 0) return;
      menu?.close();
      layer ??= cx.slot('popups');
      // A separator is a line before the entry that follows it
      const entries: Array<{ label: string; separator?: boolean; disabled?: boolean; onSelect(): void }> = [];
      let line = false;
      for (const i of items) {
        if (i.kind === 'separator') line = true;
        else {
          entries.push({ label: i.label, disabled: i.disabled, separator: line && entries.length > 0, onSelect: () => i.onSelect?.() });
          line = false;
        }
      }
      menu = openPop(cx, layer, { at: { x: ev.clientX, y: ev.clientY }, label: t('popupLabel'), role: 'menu', content: menuList(entries, () => menu?.close()), onClose: () => (menu = null) });
    };
    cx.root.addEventListener('contextmenu', onContext);

    return {
      dispose() {
        cx.root.removeEventListener('contextmenu', onContext);
        menu?.close();
      },
    };
  },
};

export default part;

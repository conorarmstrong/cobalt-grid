import type { ColumnDef } from '@cobalt-grid/core';
import type { GridContext } from './context.js';
import { el, setAttr, setClass, setStyle, syncChildren } from './dom.js';
import { bandName, bandsOf, makeRow, type HeaderInput, type HeaderHooks, type Zones } from './header.js';

export { HeaderNav, type HeaderNavHooks } from './header-nav.js';
export { GroupPanel } from './group-panel.js';

/** Styles for the group bands, the header focus ring and the group panel. The element adds them when this module loads. */
export const CHROME_CSS = `
.hrow.brow{border-bottom:1px solid var(--cg-border)}
.hc.band{justify-content:center;font-size:11.5px}
.hc.band.tap{cursor:pointer}
.hc.band.none{cursor:default}
.hc.focused{outline:2px solid var(--cg-accent);outline-offset:-2px;z-index:1}
.gpanel{display:flex;align-items:center;gap:8px;flex-wrap:wrap;min-height:36px;padding:5px 10px;font-size:12px;color:var(--cg-text-muted);background:var(--cg-surface);border-bottom:1px solid var(--cg-border)}
.gpanel[hidden]{display:none}
.gpanel.over{background:var(--cg-accent-soft);box-shadow:inset 0 0 0 1px var(--cg-accent)}
.chip{display:inline-flex;align-items:center;gap:4px;height:24px;padding-block:0;padding-inline:10px 4px;font-size:12px;font-weight:500;color:var(--cg-text);background:var(--cg-surface-elevated);border:1px solid var(--cg-border-strong);border-radius:999px}
.chipx{background:none;border:0;padding:0 4px;cursor:pointer;line-height:1;border-radius:999px}
.chipx:hover,.chipx:focus-visible{background:var(--cg-accent-soft)}
`;

/** The row of group bands above the header row. */
export class BandRow<T extends Record<string, unknown>> {
  #row: Zones = makeRow('hrow brow', 'row');
  #bands = new Map<string, HTMLElement>();

  #ctx: GridContext<T>;
  #hooks: HeaderHooks<T>;

  constructor(ctx: GridContext<T>, hooks: HeaderHooks<T>) {
    this.#ctx = ctx;
    this.#hooks = hooks;
  }

  public update(input: HeaderInput<T>, parent: HTMLElement, before: HTMLElement): void {
    const { layout, state } = input;
    const all = bandsOf(layout);
    const row = this.#row;
    if (!all.some((b) => b.name)) {
      if (row.row.isConnected) {
        row.row.remove();
        this.#bands.clear();
        for (const z of [row.l, row.c, row.r]) z.replaceChildren();
      }
      return;
    }
    if (!row.row.isConnected) parent.insertBefore(row.row, before);
    setStyle(row.row, 'width', `${input.rowWidth}px`);
    setStyle(row.l, 'width', `${layout.leftWidth}px`);
    setStyle(row.c, 'width', `${layout.centerWidth}px`);
    setStyle(row.r, 'width', `${layout.rightWidth}px`);
    setClass(row.l, layout.left.length ? 'pl edge' : 'pl');
    setClass(row.r, layout.right.length ? 'pr edge' : 'pr');
    const keysOf = new Map<string, string[]>();
    for (const col of state.columns as ColumnDef<T>[]) {
      const name = bandName(col);
      if (name) keysOf.set(name, [...(keysOf.get(name) ?? []), col.key]);
    }
    const shown = input.centerVisible;
    const from = shown.length ? shown[0].offset : 0;
    const to = shown.length ? shown[shown.length - 1].offset + shown[shown.length - 1].width : -1;
    const live = new Set<string>();
    const zones = { left: [] as HTMLElement[], center: [] as HTMLElement[], right: [] as HTMLElement[] };
    for (const band of all) {
      const first = layout.cols[band.start];
      const last = layout.cols[band.end];
      if (band.zone === 'center' && (first.offset > to || last.offset + last.width < from)) continue;
      let width = 0;
      for (let ci = band.start; ci <= band.end; ci++) width += layout.cols[ci].width;
      const id = `${band.name}|${band.start}`;
      live.add(id);
      let node = this.#bands.get(id);
      if (!node) {
        node = el('div', 'hc band', { role: 'columnheader' });
        node.addEventListener('click', () => {
          const keys = this.#ctx.engine.getState().columns.filter((c) => bandName(c) === band.name).map((c) => c.key);
          if (band.name && keys.length > 1) this.#hooks.toggleBand?.(band.name, keys);
        });
        this.#bands.set(id, node);
      }
      const keys = keysOf.get(band.name) ?? [];
      const collapsible = band.name !== '' && keys.length > 1;
      const collapsed = input.collapsed?.[band.name] === true;
      const focused = input.focus?.level === 'band' && input.focus.ci === band.start;
      setClass(node, `hc band${band.name ? '' : ' none'}${collapsible ? ' tap' : ''}${focused ? ' focused' : ''}`);
      node.id = `${this.#ctx.uid}-hb-${band.start}`;
      setAttr(node, 'aria-colindex', band.start + 1);
      setAttr(node, 'aria-expanded', collapsible ? String(!collapsed) : null);
      const text = collapsible ? `${band.name} ${collapsed ? '\u25b8' : '\u25be'}` : band.name;
      if (node.textContent !== text) node.textContent = text;
      setStyle(node, 'width', `${width}px`);
      if (band.zone === 'center') setStyle(node, 'inset-inline-start', `${first.offset}px`);
      zones[band.zone].push(node);
    }
    for (const id of Array.from(this.#bands.keys())) if (!live.has(id)) this.#bands.delete(id);
    syncChildren(row.l, zones.left);
    syncChildren(row.c, zones.center);
    syncChildren(row.r, zones.right);
  }
}

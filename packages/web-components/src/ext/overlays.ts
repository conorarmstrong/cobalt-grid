import { drawnScale } from '@cobalt-grid/core/internal';
import type { ElementPart } from './host.js';
import type { ElementOverlay } from './types.js';

// `overlays`: your own content fixed to a cell, a range of cells or a column header. It reads where the cells are on screen after each
// draw and on scroll, so it needs no help from sorting, filtering or resizing.

type Data = Record<string, unknown>;

const part: ElementPart<Data> = {
  install(cx) {
    cx.css('.cg-overlay-anchors{position:absolute;top:0;left:0;width:0;height:0;overflow:visible;pointer-events:none;z-index:19}.cg-overlay-anchor{position:absolute;box-sizing:border-box;pointer-events:auto}');
    const grid = cx.root.querySelector<HTMLElement>('.grid')!;
    const viewport = cx.root.querySelector<HTMLElement>('.cg-viewport')!;
    const host = document.createElement('div');
    host.className = 'cg-overlay-anchors';
    grid.append(host);
    const nodes = new Map<string, { el: HTMLElement; size: string; spec: ElementOverlay }>();

    const measure = () => {
      const list = cx.prop<ElementOverlay[]>('overlays') ?? [];
      const s = cx.engine.getState();
      const scale = drawnScale(host);
      const frame = host.getBoundingClientRect();
      const rowAt = new Map(s.visibleRows.map((r, i) => [String(r.id), i]));
      const colAt = new Map(s.visibleColumns.map((c, i) => [c.key, i]));
      const rowEls = new Map<number, HTMLElement>();
      for (const r of viewport.querySelectorAll<HTMLElement>('.cg-body .cg-row[data-ri]')) rowEls.set(Number(r.dataset.ri), r);
      const seen = new Set<string>();
      for (const o of list) {
        let box: { left: number; top: number; right: number; bottom: number; header: boolean } | null = null;
        const a = o.anchor;
        if (a.type === 'header') {
          const cell = [...viewport.querySelectorAll<HTMLElement>('.cg-header-cell[data-col-key]')].find((h) => h.dataset.colKey === a.colKey);
          const r = cell?.getBoundingClientRect();
          if (r) box = { left: r.left, top: r.top, right: r.right, bottom: r.bottom, header: true };
        } else {
          const from = a.type === 'cell' ? a : a.from;
          const to = a.type === 'cell' ? a : a.to;
          const r0 = rowAt.get(String(from.rowId));
          const r1 = rowAt.get(String(to.rowId));
          const c0 = colAt.get(from.colKey);
          const c1 = colAt.get(to.colKey);
          if (r0 !== undefined && r1 !== undefined && c0 !== undefined && c1 !== undefined) {
            const [ra, rb, ca, cb] = [Math.min(r0, r1), Math.max(r0, r1), Math.min(c0, c1), Math.max(c0, c1)];
            const drawn = [...rowEls.keys()].filter((n) => n >= ra && n <= rb);
            if (drawn.length > 0) {
              const top = rowEls.get(Math.min(...drawn))!;
              const bottom = rowEls.get(Math.max(...drawn))!;
              const cells = [...top.querySelectorAll<HTMLElement>('[data-ci]')].filter((c) => Number(c.dataset.ci) >= ca && Number(c.dataset.ci) <= cb);
              if (cells.length > 0) {
                const f = cells[0].getBoundingClientRect();
                const l = cells[cells.length - 1].getBoundingClientRect();
                box = { left: Math.min(f.left, l.left), top: top.getBoundingClientRect().top, right: Math.max(f.right, l.right), bottom: bottom.getBoundingClientRect().bottom, header: false };
              }
            }
          }
        }
        let held = nodes.get(o.id);
        if (!box) continue;
        seen.add(o.id);
        const [left, top, width, height] = [(box.left - frame.left) / scale, (box.top - frame.top) / scale, (box.right - box.left) / scale, (box.bottom - box.top) / scale];
        if (!held || held.spec !== o) {
          held?.el.remove();
          const el = document.createElement('div');
          el.dataset.overlayId = o.id;
          // Keys, copy and paste in an overlay are its own, not the grid's
          for (const name of ['keydown', 'keyup', 'copy', 'cut', 'paste']) el.addEventListener(name, (e) => e.stopPropagation());
          held = { el, size: '', spec: o };
          nodes.set(o.id, held);
          host.append(el);
        }
        const { el } = held;
        el.className = o.className ? `cg-overlay-anchor ${o.className}` : 'cg-overlay-anchor';
        const size = `${width}x${height}`;
        if (held.size !== size) {
          held.size = size;
          const content = typeof o.content === 'function' ? o.content({ width, height }) : o.content;
          el.replaceChildren(...(content === null || content === undefined ? [] : [content instanceof Node ? content : document.createTextNode(String(content))]));
        }
        // Under the header for cells, so a cell scrolled beneath it is covered; over it for the header's own
        Object.assign(el.style, { zIndex: box.header ? '21' : '19' }, o.style);
        const placement = o.placement ?? 'cover';
        el.style.left = `${left}px`;
        el.style.width = placement === 'cover' ? `${width}px` : '';
        el.style.minWidth = placement === 'cover' ? '' : `${width}px`;
        el.style.height = placement === 'cover' ? `${height}px` : '';
        el.style.top = `${placement === 'above' ? top : top + (placement === 'below' ? height : 0)}px`;
        el.style.transform = placement === 'above' ? 'translateY(-100%)' : '';
      }
      for (const [id, n] of nodes) {
        if (seen.has(id)) continue;
        n.el.remove();
        nodes.delete(id);
      }
    };
    let frame = 0;
    const soon = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };
    viewport.addEventListener('scroll', soon, { passive: true });
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(soon);
    observer?.observe(viewport);
    window.addEventListener('resize', soon);
    measure();
    return {
      update: measure,
      render: soon,
      dispose() {
        cancelAnimationFrame(frame);
        viewport.removeEventListener('scroll', soon);
        observer?.disconnect();
        window.removeEventListener('resize', soon);
        host.remove();
      },
    };
  },
};

export default part;

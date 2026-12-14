import type { PivotTreeMapLeaf } from '../pivot-extras.js';

// The layout of a tree map: squarified rectangles, so cells stay close to square. Plain functions of
// numbers, so a test can check them without drawing anything.

export interface TreeMapRect {
  x: number;
  y: number;
  w: number;
  h: number;
  /** The labels from the outermost row group down to this cell */
  path: string[];
  value: number;
  /** 0 for the outermost groups */
  depth: number;
  /** Whether the cell is a leaf. A group's rectangle holds its children. */
  leaf: boolean;
  /** The index of the outermost group the cell is in, for its colour */
  top: number;
}

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

function worst(areas: number[], side: number): number {
  const sum = areas.reduce((a, b) => a + b, 0);
  const max = Math.max(...areas);
  const min = Math.min(...areas);
  return Math.max((side * side * max) / (sum * sum), (sum * sum) / (side * side * min));
}

/** Rectangles for these sizes inside a box, in the order of `sizes`. A size of zero or less gets no area. */
export function squarify(sizes: number[], box: Box): Box[] {
  const out: Box[] = sizes.map(() => ({ x: box.x, y: box.y, w: 0, h: 0 }));
  const order = sizes.map((_, i) => i).filter((i) => sizes[i] > 0);
  order.sort((a, b) => sizes[b] - sizes[a]);
  const total = order.reduce((s, i) => s + sizes[i], 0);
  if (total <= 0 || box.w <= 0 || box.h <= 0) return out;
  const scale = (box.w * box.h) / total;
  const areas = sizes.map((s) => Math.max(0, s) * scale);
  let { x, y, w, h } = box;
  let i = 0;
  while (i < order.length) {
    const side = Math.min(w, h);
    const row = [order[i]];
    let j = i + 1;
    while (j < order.length && worst([...row, order[j]].map((k) => areas[k]), side) <= worst(row.map((k) => areas[k]), side)) {
      row.push(order[j]);
      j++;
    }
    const rowArea = row.reduce((s, k) => s + areas[k], 0);
    if (w >= h) {
      const cw = rowArea / h;
      let cy = y;
      for (const k of row) {
        const ch = areas[k] / cw;
        out[k] = { x, y: cy, w: cw, h: ch };
        cy += ch;
      }
      x += cw;
      w -= cw;
    } else {
      const rh = rowArea / w;
      let cx = x;
      for (const k of row) {
        const cw = areas[k] / rh;
        out[k] = { x: cx, y, w: cw, h: rh };
        cx += cw;
      }
      y += rh;
      h -= rh;
    }
    i = j;
  }
  return out;
}

interface Node {
  label: string;
  value: number;
  children: Map<string, Node>;
}

/**
 * Cells for the leaves of a pivot, nested by their row groups. Groups and leaves both get a
 * rectangle, groups first, so a group can be drawn as an outline under its children. Leaves of no size are left out.
 */
export function layoutTreeMap(leaves: PivotTreeMapLeaf[], width: number, height: number, pad = 2, header = 14): TreeMapRect[] {
  const root: Node = { label: '', value: 0, children: new Map() };
  for (const leaf of leaves) {
    if (!(leaf.value > 0)) continue;
    let node = root;
    node.value += leaf.value;
    for (const label of leaf.path) {
      let next = node.children.get(label);
      if (!next) node.children.set(label, (next = { label, value: 0, children: new Map() }));
      next.value += leaf.value;
      node = next;
    }
  }
  const out: TreeMapRect[] = [];
  const place = (node: Node, box: Box, path: string[], depth: number, top: number): void => {
    const kids = Array.from(node.children.values());
    const boxes = squarify(kids.map((k) => k.value), box);
    kids.forEach((kid, i) => {
      const b = boxes[i];
      if (b.w <= 0 || b.h <= 0) return;
      const mine = [...path, kid.label];
      const t = depth === 0 ? i : top;
      const leaf = kid.children.size === 0;
      out.push({ ...b, path: mine, value: kid.value, depth, leaf, top: t });
      if (!leaf) {
        const head = b.h > header * 2 ? header : 0;
        place(kid, { x: b.x + pad, y: b.y + pad + head, w: Math.max(0, b.w - pad * 2), h: Math.max(0, b.h - pad * 2 - head) }, mine, depth + 1, t);
      }
    });
  };
  place(root, { x: 0, y: 0, w: width, h: height }, [], 0, 0);
  return out;
}
